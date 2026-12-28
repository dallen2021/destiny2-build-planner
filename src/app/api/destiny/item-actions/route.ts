import { NextRequest, NextResponse } from "next/server";

import { BungieApiError, executeDestinyItemAction } from "@/lib/bungie/client";
import {
  gameActionsEnabled,
  getOptionalBungieConfig,
} from "@/lib/bungie/config";
import {
  actionError,
  actionHttpStatus,
  actionOutcome,
  parseAction,
} from "@/lib/bungie/item-actions";
import {
  failure,
  type ItemActionResponse,
} from "@/lib/destiny/action-contract";
import { buildDestinyItemActionCommand } from "@/lib/destiny/item-actions";
import { readSessionCookie, setSessionCookie } from "@/lib/session/cookies";
import { freshSession } from "@/lib/session/refresh";
import {
  sealSession,
  unsealSession,
  type StoredSession,
} from "@/lib/session/session";

export const dynamic = "force-dynamic";

function respond(reply: ItemActionResponse) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (reply.retryAfter) headers.set("Retry-After", String(reply.retryAfter));
  return NextResponse.json(reply, {
    status: reply.ok ? 200 : actionHttpStatus[reply.code],
    headers,
  });
}

export async function POST(request: NextRequest) {
  if (!gameActionsEnabled()) return respond(failure("off"));
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return respond(failure("refused"));

  const cookie = readSessionCookie(request);
  const stored = cookie ? await unsealSession(cookie) : null;
  if (!stored) return respond(failure("reauth"));

  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return respond(failure("invalid"));
  const step = parseAction(await request.json().catch(() => null));
  if (!step) return respond(failure("invalid"));

  // Reject a stale tab even if its account is still linked. Only the inventory
  // route can select an account. Never accept a platform type from the client.
  const { membershipId, ...fields } = step;
  const membership = stored.destinyMembership;
  if (!membership || membershipId !== membership.membershipId)
    return respond(failure("account"));
  if (stored.itemActionsReauth) return respond(failure("reauth"));
  const config = getOptionalBungieConfig();
  if (!config) return respond(failure("off"));
  let session: StoredSession;
  try {
    session = await freshSession(stored, config);
  } catch (error) {
    // No item request was sent. A temporary token service outage does not
    // mean the user lost their authorization.
    if (
      error instanceof BungieApiError &&
      (error.status === 429 || error.status >= 500)
    )
      return respond(failure("busy", error.retryAfter));
    if (
      error instanceof TypeError ||
      (error instanceof Error && error.name === "TimeoutError")
    )
      return respond(failure("busy"));
    return respond(failure("reauth"));
  }

  let reply: ItemActionResponse;
  let scopeDenied: boolean;
  try {
    const { response, retryAfter } = await executeDestinyItemAction({
      accessToken: session.accessToken,
      apiKey: config.apiKey,
      command: buildDestinyItemActionCommand({
        ...fields,
        membershipType: membership.membershipType,
      }),
    });
    ({ reply, scopeDenied } = actionOutcome(step, response, retryAfter));
  } catch (error) {
    reply = actionError(error);
    scopeDenied = error instanceof BungieApiError && error.errorCode === 2108;
  }

  // A refresh token can rotate even if the action fails or times out. Never
  // replay the write. Only an explicit application-scope rejection sticks.
  const result = respond(reply);
  if (session !== stored || scopeDenied) {
    const next = scopeDenied
      ? { ...session, itemActionsReauth: true }
      : session;
    setSessionCookie(result, await sealSession(next), next.expiresAt);
  }
  return result;
}
