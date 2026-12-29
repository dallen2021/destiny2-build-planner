import { BungieApiError } from "./client";

// Exceptions.PlatformErrorCodes in docs/bungie-openapi-2.json. The Platform
// can report either condition in an HTTP 200 response.
const throttled = new Set([31, 35, 36, 37, 51, 54, 55, 56, 57, 1672]);
const reconnect = new Set([99, 2111, 2115, 2119, 2120, 2123, 2124]);

export type ReadSource = "refresh" | "profile" | "manifest";
type Failure =
  { status: 401 | 403 | 502 } | { status: 429; retryAfter: number };

// Only a player-scoped request can establish that a player must reconnect.
// Return safe recovery information without forwarding upstream messages.
export function readFailure(error: unknown, source: ReadSource): Failure {
  if (error instanceof BungieApiError) {
    const { status, errorCode = 0, retryAfter } = error;
    const limited = status === 429 || throttled.has(errorCode);
    // An authorization error may also specify a delay. Waiting alone cannot
    // restore authorization, so use the most specific failure first.
    if (source === "profile" && !limited) {
      if (errorCode === 2101 || errorCode === 2102) return { status: 502 };
      if (reconnect.has(errorCode)) return { status: 401 };
      if (status === 403 || errorCode === 2108) return { status: 403 };
      if (status === 401) return { status: 401 };
    }
    if (limited || retryAfter)
      return { status: 429, retryAfter: retryAfter || 30 };
  }
  if (source === "refresh") {
    const temporary =
      error instanceof TypeError ||
      (error instanceof Error && error.name === "TimeoutError") ||
      (error instanceof BungieApiError && error.status >= 500);
    if (!temporary) return { status: 401 };
  }
  return { status: 502 };
}
