import { NextRequest, NextResponse } from "next/server";
import {
  getOAuthRedirectUri,
  getOptionalBungieConfig,
} from "@/lib/bungie/config";
import {
  buildBungieAuthorizationUrl,
  createOAuthState,
} from "@/lib/bungie/oauth";
import { setOAuthStateCookie } from "@/lib/session/cookies";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const headers = { "Cache-Control": "private, no-store" };
  if (url.host === "www.d2buildplanner.com") {
    return NextResponse.redirect("https://d2buildplanner.com/api/auth/login", {
      headers,
    });
  }
  const config = getOptionalBungieConfig();
  const redirectUri = getOAuthRedirectUri(
    url,
    config?.redirectUri,
    process.env.APP_URL,
  );
  if (
    !config ||
    !redirectUri ||
    (process.env.SESSION_SECRET?.length ?? 0) < 32
  ) {
    return NextResponse.redirect(new URL("/?auth=config", url), { headers });
  }
  const state = createOAuthState();
  const response = NextResponse.redirect(
    buildBungieAuthorizationUrl({
      clientId: config.clientId,
      redirectUri,
      state,
    }),
    { headers },
  );
  setOAuthStateCookie(response, state);
  return response;
}
