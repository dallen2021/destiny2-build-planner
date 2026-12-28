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
  const session = await freshSession(stored, config).catch(() => null);
  if (!session) return fail("Please reconnect Bungie.", 401);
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
      const db = await currentWorld(auth.apiKey, manifestVersion);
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
      if (error instanceof BungieApiError) {
        if (error.retryAfter || error.status === 429) {
          headers.set("Retry-After", String(error.retryAfter || 30));
          return fail("Bungie is busy. Please try again shortly.", 429);
        }
        if (error.status === 403)
          return fail("Bungie did not grant access to Collections.", 403);
      }
      return fail(
        "Could not check Collections. Retry or search owned armor.",
        502,
      );
    }
  }
  const response = await read();
  if (session !== stored)
    setSessionCookie(response, await sealSession(session), session.expiresAt);
  return response;
}
