import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { itemActionsState } from "@/lib/bungie/item-actions";
import { itemSpace } from "@/lib/destiny/item-space";
import { BungieApiError, getDestinyProfile } from "@/lib/bungie/client";
import { getOptionalBungieConfig } from "@/lib/bungie/config";
import { readWorld } from "@/lib/bungie/world";
import {
  collectInventoryDefinitionHashes,
  normalizeDestinyInventory,
  protectedLoadoutItems,
  type DestinyProfileResponse,
} from "@/lib/destiny/inventory";
import {
  enabledData,
  hasInventoryCoverage,
} from "@/lib/destiny/profile-coverage";
import { readArtifactProgress } from "@/lib/planner/abilities/artifact";
import { abilityCatalog } from "@/lib/planner/abilities/catalog";
import { readSessionCookie, setSessionCookie } from "@/lib/session/cookies";
import { freshSession } from "@/lib/session/refresh";
import { sealSession, unsealSession } from "@/lib/session/session";

export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const fail = (error: string, status: number) =>
    NextResponse.json({ error }, { status, headers });
  const token = readSessionCookie(request);
  const stored = token ? await unsealSession(token) : null;
  if (!stored) return fail("Please reconnect Bungie.", 401);
  const config = getOptionalBungieConfig();
  if (!config) return fail("Bungie is unavailable.", 503);
  const session = await freshSession(stored, config).catch(() => null);
  if (!session)
    return fail(
      "Your session expired. Reconnect Bungie to refresh your inventory.",
      401,
    );
  const account = request.nextUrl.searchParams.get("membership");
  const membership =
    !account || session.destinyMembership?.membershipId === account
      ? session.destinyMembership
      : session.memberships?.find((m) => m.membershipId === account);
  if (!membership) return fail("Select a linked Destiny account.", 409);
  const renewed =
    session !== stored || membership !== session.destinyMembership
      ? await sealSession({ ...session, destinyMembership: membership })
      : null;

  async function inventory() {
    if (!membership || !session || !config)
      return fail("No membership selected.", 409);
    try {
      const profile = await getDestinyProfile<DestinyProfileResponse>({
        accessToken: session.accessToken,
        apiKey: config.apiKey,
        ...membership,
      });
      if (!profile.characters?.data || !profile.characterEquipment?.data) {
        return fail(
          "Bungie did not return equipped gear. Check inventory permissions.",
          403,
        );
      }
      const hashes = collectInventoryDefinitionHashes(profile);
      const { definitions, version, stale } = await readWorld(
        config.apiKey,
        hashes,
      );
      const data = normalizeDestinyInventory(profile, definitions);
      // Progress is optional, private and scoped to this response. Never
      // attach a sibling Guardian's choices or forward either component.
      if (!stale && version === abilityCatalog.version) {
        const account = enabledData(
          profile.profileProgression,
        )?.seasonalArtifact;
        const byId = enabledData(profile.characterProgressions);
        const roster = enabledData(profile.characters);
        for (const character of data.characters) {
          const { id } = character;
          if (!id || roster?.[id]?.characterId !== id) continue;
          const progress = readArtifactProgress(
            account,
            byId?.[id]?.seasonalArtifact,
          );
          if (progress) character.artifactProgress = progress;
        }
      }
      // Only ship the alternatives used by the planner. Cosmetic libraries
      // can repeat thousands of irrelevant choices on every copy.
      for (const item of data.items) {
        for (const socket of item.sockets) {
          if (
            !socket.isVisible ||
            /shader|ornament|skin|tracker|memento/i.test(
              socket.category ?? "",
            ) ||
            (item.kind === "armor" &&
              !socket.category?.match(/tuning.mods|v2_general/))
          ) {
            socket.reusablePlugs = [];
            socket.reusablePlugHashes = [];
          }
        }
      }
      headers.set("Content-Type", "application/json");
      const payload = JSON.stringify({
        ...data,
        loadoutItems: protectedLoadoutItems(profile),
        armor: undefined,
        weapons: undefined,
        postmasterItems: undefined,
        definitionSource: "manifest",
        fetchedAt: new Date().toISOString(),
        manifestVersion: version,
        manifestLanguage: "en",
        manifestDefinitionCount: Object.keys(definitions.inventoryItems).length,
        manifestMissingDefinitionCount: hashes.filter(
          (h) => !definitions.inventoryItems[h],
        ).length,
        partial: stale || !hasInventoryCoverage(profile, data.items),
        membershipId: membership.membershipId,
        membershipType: membership.membershipType,
        membershipDisplayName: membership.displayName,
        itemActions: itemActionsState(session),
        mintedAt: z.iso.datetime({ offset: true }).safeParse(
          profile.responseMintedTimestamp,
        ).data ?? null,
        itemSpace: itemSpace(profile, definitions.buckets),
      });
      return new NextResponse(new Blob([payload]).stream(), { headers });
    } catch (error) {
      if (
        error instanceof BungieApiError &&
        (error.retryAfter || error.status === 429)
      ) {
        headers.set("Retry-After", String(error.retryAfter || 30));
        return fail("Bungie is busy. Please try again shortly.", 429);
      }
      return fail(
        "Could not load your Bungie inventory. Retry or use the sample.",
        502,
      );
    }
  }
  const response = await inventory();
  if (renewed) setSessionCookie(response, renewed, session.expiresAt);
  return response;
}
