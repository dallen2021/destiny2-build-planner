import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BungieApiError, bungieFetch } from "@/lib/bungie/client";
import { getOptionalBungieConfig } from "@/lib/bungie/config";
import {
  armorGroups,
  readCollectionRolls,
  type NodeDetail,
} from "@/lib/bungie/collection-armor";
import { currentWorld } from "@/lib/bungie/world";
import { enabledData } from "@/lib/destiny/profile-coverage";
import { readSessionCookie, setSessionCookie } from "@/lib/session/cookies";
import { freshSession } from "@/lib/session/refresh";
import { sealSession, unsealSession } from "@/lib/session/session";

export const maxDuration = 60;
// Exceptions.PlatformErrorCodes in docs/bungie-openapi-2.json. The Platform
// can report either condition in an HTTP 200 response.
const throttled = new Set([31, 35, 36, 37, 51, 54, 55, 56, 57, 1672]);
const reconnect = new Set([99, 2111, 2115, 2119, 2120, 2123, 2124]);

const query = z.strictObject({
  characterId: z.string().regex(/^[1-9][0-9]{0,18}$/),
  manifestVersion: z.string().min(1).max(160),
  nodeHash: z.uint32().positive().optional(),
});
type Roster = {
  characters?: {
    disabled?: boolean;
    data?: Record<string, { characterId?: string; classType?: number }>;
  };
};

// Keep the Guardian ID out of client URLs. Read only the selected membership
// and one player-requested node. No purchase or item action is available.
export async function POST(request: NextRequest) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const fail = (error: string, status: number) =>
    NextResponse.json({ error }, { status, headers });
  const cookie = readSessionCookie(request);
  const stored = cookie ? await unsealSession(cookie) : null;
  if (!stored) return fail("Please reconnect Bungie.", 401);
  const config = getOptionalBungieConfig();
  if (!config) return fail("Bungie is unavailable.", 503);
  if (!stored.destinyMembership)
    return fail("Select a linked Destiny account.", 409);
  if (!request.headers.get("Content-Type")?.match(/^application\/json(?:;|$)/i))
    return fail("Expected JSON.", 415);
  const body = query.safeParse(await request.json().catch(() => null));
  if (!body.success)
    return fail("Check the Guardian, manifest and Collections group.", 400);
  const { characterId, manifestVersion, nodeHash } = body.data;
  const unavailable = () =>
    fail("Could not check Collections. Retry or search owned armor.", 502);
  function upstream(
    error: unknown,
    source: "refresh" | "profile" | "manifest",
  ) {
    if (error instanceof BungieApiError) {
      const { status, errorCode = 0, retryAfter } = error;
      // A requested delay can accompany an authorization error. Retrying
      // the same expired session after that delay will not fix it.
      const limited = status === 429 || throttled.has(errorCode);
      if (source === "profile" && !limited) {
        // An invalid key belongs to the application, not the player.
        if (errorCode === 2101 || errorCode === 2102) return unavailable();
        if (reconnect.has(errorCode))
          return fail("Please reconnect Bungie.", 401);
        if (status === 403 || errorCode === 2108)
          return fail("Bungie did not grant access to Collections.", 403);
        if (status === 401) return fail("Please reconnect Bungie.", 401);
      }
      if (limited || retryAfter) {
        headers.set("Retry-After", String(retryAfter || 30));
        return fail("Bungie is busy. Please try again shortly.", 429);
      }
    }
    if (source === "refresh") {
      const temporary =
        error instanceof TypeError ||
        (error instanceof Error && error.name === "TimeoutError") ||
        (error instanceof BungieApiError && error.status >= 500);
      if (!temporary) return fail("Please reconnect Bungie.", 401);
    }
    return unavailable();
  }
  let session;
  try {
    session = await freshSession(stored, config);
  } catch (error) {
    return upstream(error, "refresh");
  }
  const { membershipType, membershipId } = stored.destinyMembership;
  const profile =
    "/Destiny2/" + membershipType + "/Profile/" + membershipId + "/";
  const auth = { apiKey: config.apiKey, accessToken: session.accessToken };
  async function read() {
    try {
      const roster = await bungieFetch<Roster>({
        ...auth,
        path: profile,
        searchParams: { components: ["Characters"] },
      });
      const guardian = enabledData(roster?.characters)?.[characterId];
      const classType = guardian?.classType;
      if (
        guardian?.characterId !== characterId ||
        (classType !== 0 && classType !== 1 && classType !== 2)
      )
        return fail("Refresh inventory to verify the selected Guardian.", 409);
      // This public definition lookup does not use the player's token.
      let db;
      try {
        db = await currentWorld(auth.apiKey, manifestVersion);
      } catch (error) {
        return upstream(error, "manifest");
      }
      if (!db)
        return fail(
          "Refresh inventory to update the Collections definitions.",
          409,
        );
      const groups = armorGroups(db, classType);
      const scope = { characterId, classType, manifestVersion };
      if (nodeHash === undefined)
        return NextResponse.json(
          {
            ...scope,
            groups: groups.map(({ nodeHash, name, exotics, items }) => ({
              nodeHash,
              name,
              exotics,
              count: items.length,
            })),
          },
          { headers },
        );
      const group = groups.find((g) => g.nodeHash === nodeHash);
      if (!group) return fail("Choose an armor group for this Guardian.", 400);
      const detail = await bungieFetch<NodeDetail>({
        ...auth,
        path:
          profile +
          "Character/" +
          characterId +
          "/Collectibles/" +
          nodeHash +
          "/",
        searchParams: { components: ["Collectibles", "ItemStats"] },
      });
      const { rolls, skipped } = readCollectionRolls(group.items, detail);
      return NextResponse.json(
        { nodeHash, collections: { ...scope, rolls }, skipped },
        { headers },
      );
    } catch (error) {
      return upstream(error, "profile");
    }
  }
  const response = await read();
  if (session !== stored)
    setSessionCookie(response, await sealSession(session), session.expiresAt);
  return response;
}
