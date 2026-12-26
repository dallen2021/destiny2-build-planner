import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserMemberships } from "@/lib/bungie/client";
import {
  getOAuthRedirectUri,
  getOptionalBungieConfig,
} from "@/lib/bungie/config";
import {
  exchangeAuthorizationCode,
  normalizeOAuthScopes,
} from "@/lib/bungie/oauth";
import {
  clearOAuthStateCookie,
  readOAuthStateCookie,
  setSessionCookie,
} from "@/lib/session/cookies";
import {
  createSessionId,
  sealSession,
  type StoredSession,
} from "@/lib/session/session";
import { tokenTimes } from "@/lib/session/refresh";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const valid =
    /^[A-Za-z0-9_-]{43}$/.test(state) &&
    state === readOAuthStateCookie(request, state);

  function finish(reason?: string) {
    const response = NextResponse.redirect(
      new URL(reason ? "/?auth=" + reason : "/", url),
      {
        status: 303,
        headers: {
          "Cache-Control": "private, no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
    if (valid) clearOAuthStateCookie(response, state);
    return response;
  }

  if (url.searchParams.has("error")) return finish("denied");
  if (!valid || !code) return finish("state");
  const config = getOptionalBungieConfig();
  const redirectUri = getOAuthRedirectUri(
    url,
    config?.redirectUri,
    process.env.APP_URL,
  );
  if (!config || !redirectUri) return finish("config");

  try {
    const token = await exchangeAuthorizationCode({
      ...config,
      code,
      redirectUri,
    });
    const accounts = await getCurrentUserMemberships({
      apiKey: config.apiKey,
      accessToken: token.access_token,
    });
    const list =
      accounts.destinyMemberships?.map(
        ({ membershipId, membershipType, displayName }) => ({
          membershipId,
          membershipType,
          displayName,
        }),
      ) ?? [];
    if (!list.length) return finish("membership");
    const primary = list.find(
      (m) => m.membershipId === accounts.primaryMembershipId,
    );
    const now = new Date().toISOString();
    const session: StoredSession = {
      id: createSessionId(),
      createdAt: now,
      updatedAt: now,
      ...tokenTimes(token),
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? "",
      membershipId:
        token.membership_id ??
        accounts.bungieNetUser?.membershipId ??
        list[0].membershipId,
      bungieUser: { displayName: accounts.bungieNetUser?.displayName },
      scopes: normalizeOAuthScopes(token.scope),
      destinyMembership: primary ?? (list.length === 1 ? list[0] : undefined),
      memberships: primary ? [primary] : list,
    };
    const response = finish();
    setSessionCookie(response, await sealSession(session), session.expiresAt);
    return response;
  } catch {
    return finish("exchange");
  }
}
