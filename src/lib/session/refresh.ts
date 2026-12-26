import { requestToken, type BungieTokenResponse } from "../bungie/oauth";
import type { BungieConfig } from "../bungie/config";
import type { StoredSession } from "./session";

export function tokenTimes(token: BungieTokenResponse) {
  const now = Date.now();
  const lifetime =
    token.refresh_token && token.refresh_expires_in
      ? Math.min(token.refresh_expires_in, 30 * 86400)
      : token.expires_in;
  return {
    expiresAt: new Date(now + lifetime * 1000).toISOString(),
    accessExpiresAt: now + token.expires_in * 1000,
  };
}

const pending = new Map<string, Promise<StoredSession>>();

export async function freshSession(
  session: StoredSession,
  config: BungieConfig,
) {
  if (!session.accessExpiresAt || session.accessExpiresAt > Date.now() + 60000)
    return session;
  if (!session.refreshToken) throw new Error("Please reconnect Bungie.");
  let promise = pending.get(session.id);
  if (!promise) {
    promise = requestToken(config.apiKey, {
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    })
      .then((token) => ({
        ...session,
        ...tokenTimes(token),
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? session.refreshToken,
        updatedAt: new Date().toISOString(),
      }))
      .finally(() => pending.delete(session.id));
    pending.set(session.id, promise);
  }
  return promise;
}
