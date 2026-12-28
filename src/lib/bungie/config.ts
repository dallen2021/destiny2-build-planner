import { z } from "zod";

const bungieConfigSchema = z.object({
  apiKey: z.string().min(1),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  redirectUri: z.string().url().optional(),
});

export type BungieConfig = z.infer<typeof bungieConfigSchema>;

// Server-only. An absent flag, a typo or a truthy string must stay off.
export function gameActionsEnabled() {
  return process.env.ENABLE_GAME_ACTIONS === "true";
}

export function getBungieConfig(): BungieConfig {
  return bungieConfigSchema.parse({
    apiKey: process.env.BUNGIE_API_KEY,
    clientId: process.env.BUNGIE_CLIENT_ID,
    clientSecret: process.env.BUNGIE_CLIENT_SECRET,
    redirectUri: process.env.OAUTH_REDIRECT_URI,
  });
}

export function getOptionalBungieConfig(): BungieConfig | null {
  const parsed = bungieConfigSchema.safeParse({
    apiKey: process.env.BUNGIE_API_KEY,
    clientId: process.env.BUNGIE_CLIENT_ID,
    clientSecret: process.env.BUNGIE_CLIENT_SECRET,
    redirectUri: process.env.OAUTH_REDIRECT_URI,
  });

  return parsed.success ? parsed.data : null;
}

export function getOAuthRedirectUri(
  requestUrl: string | URL,
  configuredRedirectUri?: string | null,
  appUrl?: string,
): string | null {
  const { origin } = new URL(requestUrl);
  const expected = origin + "/api/auth/callback";
  // No inferred callback for arbitrary preview URLs, or a mismatched client.
  const stable = [
    "https://dev.d2buildplanner.com",
    "https://d2buildplanner.com",
  ].includes(origin);
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!local && !stable) return null;
  if (appUrl && appUrl.replace(/\/$/, "") !== origin) return null;
  if (configuredRedirectUri && configuredRedirectUri !== expected) return null;
  if (!local && !configuredRedirectUri && !appUrl) return null;
  return expected;
}
