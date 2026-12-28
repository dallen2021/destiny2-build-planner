import crypto from "node:crypto";
import { BungieApiError, bungieRetryDelay } from "./client";

export const BUNGIE_AUTHORIZATION_URL =
  "https://www.bungie.net/en/OAuth/Authorize";
export const BUNGIE_TOKEN_URL =
  "https://www.bungie.net/Platform/App/OAuth/token/";

export const DEFAULT_BUNGIE_SCOPES = [
  "ReadBasicUserProfile",
  "ReadDestinyInventoryAndVault",
] as const;

export type BungieOAuthScope = (typeof DEFAULT_BUNGIE_SCOPES)[number] | string;

export type BuildBungieAuthorizationUrlOptions = {
  clientId: string;
  redirectUri: string;
  state: string;
};

export type BungieTokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in?: number;
  membership_id?: string;
  // Optional metadata only. A normal token response can omit this.
  scope?: string;
};

export function createOAuthState(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function buildBungieAuthorizationUrl({
  clientId,
  redirectUri,
  state,
}: BuildBungieAuthorizationUrlOptions): URL {
  const url = new URL(BUNGIE_AUTHORIZATION_URL);

  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);

  return url;
}

export function normalizeOAuthScopes(
  scopes: string | readonly string[] | undefined,
): string[] {
  if (!scopes) {
    return [];
  }

  return (typeof scopes === "string" ? scopes.split(/\s+/) : scopes)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export async function exchangeAuthorizationCode({
  apiKey,
  clientId,
  clientSecret,
  code,
  redirectUri,
}: {
  apiKey: string;
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<BungieTokenResponse> {
  return requestToken(apiKey, {
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  });
}

export async function requestToken(
  apiKey: string,
  form: Record<string, string>,
): Promise<BungieTokenResponse> {
  const response = await fetch(BUNGIE_TOKEN_URL, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-API-Key": apiKey,
    },
    body: new URLSearchParams(form),
  });
  if (!response.ok)
    throw new BungieApiError(
      "Token exchange failed",
      response.status,
      undefined,
      bungieRetryDelay(response),
    );
  const token = (await response.json()) as BungieTokenResponse;
  if (
    typeof token.access_token !== "string" ||
    !token.access_token ||
    !Number.isFinite(token.expires_in) ||
    !(token.expires_in > 0)
  )
    throw new Error("Incomplete token");
  return token;
}
