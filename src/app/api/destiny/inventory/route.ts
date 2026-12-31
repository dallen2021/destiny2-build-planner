import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { itemActionsState } from "@/lib/bungie/item-actions";
import { itemSpace } from "@/lib/destiny/item-space";
import { inventoryPages } from "@/lib/destiny/inventory-pages";
import {
  independentPageAccept,
  pageAccept,
  pageHeader,
} from "@/lib/destiny/reconcile-inventory";
import { encodeInventory, inventoryAccept } from "@/lib/destiny/inventory-wire";
import { getDestinyProfile } from "@/lib/bungie/client";
import { readFailure, type ReadSource } from "@/lib/bungie/read-errors";
import { getOptionalBungieConfig } from "@/lib/bungie/config";
import { readWorld } from "@/lib/bungie/world";
import {
  plannerDefinitionRequest,
  normalizeDestinyInventory,
  protectedLoadoutItems,
  type DestinyProfileResponse,
} from "@/lib/destiny/inventory";
import {
  enabledData,
  hasInventoryCoverage,
} from "@/lib/destiny/profile-coverage";
import { equippedArtifact } from "@/lib/planner/abilities/socket-artifacts";
import { readArtifactProgress } from "@/lib/planner/abilities/artifact";
import { abilityCatalog } from "@/lib/planner/abilities/catalog";
import { readSessionCookie, setSessionCookie } from "@/lib/session/cookies";
import { freshSession } from "@/lib/session/refresh";
import { sealSession, unsealSession } from "@/lib/session/session";

export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  // Same-origin diagnostics only. Use fixed names and durations, never
  // request fields, identifiers, API error text or credentials.
  const record = (name: string, ms: number) =>
    headers.append("Server-Timing", name + ";dur=" + ms.toFixed(1));
  let start = performance.now();
  const finish = (name: string) => {
    const now = performance.now();
    record(name, now - start);
    start = now;
  };
  const fail = (error: string, status: number) =>
    NextResponse.json({ error }, { status, headers });
  const token = readSessionCookie(request);
  const stored = token ? await unsealSession(token) : null;
  if (!stored) return fail("Please reconnect Bungie.", 401);
  const config = getOptionalBungieConfig();
  if (!config) return fail("Bungie is unavailable.", 503);
  // Reject a stale selection before a refresh could rotate credentials.
  const account = request.nextUrl.searchParams.get("membership");
  const membership =
    !account || stored.destinyMembership?.membershipId === account
      ? stored.destinyMembership
      : stored.memberships?.find((m) => m.membershipId === account);
  if (!membership) return fail("Select a linked Destiny account.", 409);
  function upstream(error: unknown, source: ReadSource) {
    const failure = readFailure(error, source);
    if (failure.status === 429) {
      headers.set("Retry-After", String(failure.retryAfter));
      return fail("Bungie is busy. Please try again shortly.", 429);
    }
    if (failure.status === 401)
      return fail("Reconnect Bungie to refresh your inventory.", 401);
    if (failure.status === 403)
      return fail("Bungie did not grant access to your inventory.", 403);
    return fail(
      "Could not load your Bungie inventory. Retry or use the sample.",
      502,
    );
  }
  let session;
  try {
    session = await freshSession(stored, config);
  } catch (error) {
    return upstream(error, "refresh");
  }

  finish("session");
  const inventory = async () => {
    try {
      const profile = await getDestinyProfile<DestinyProfileResponse>({
        accessToken: session.accessToken,
        apiKey: config.apiKey,
        ...membership,
      });
      finish("profile");
      const roster = enabledData(profile.characters);
      if (!roster || !enabledData(profile.characterEquipment)) {
        return fail(
          "Bungie did not return equipped gear. Check inventory permissions.",
          403,
        );
      }
      const ids = Object.keys(roster);
      if (!ids.length) return fail("No Guardians found on this account.", 409);
      if (ids.some((id) => !id || roster[id]?.characterId !== id))
        return fail(
          "Could not verify the Guardian roster. Retry the inventory refresh.",
          502,
        );
      const { base, additional, hashes } = plannerDefinitionRequest(profile);
      finish("definition_request");
      let world;
      try {
        world = await readWorld(config.apiKey, base, additional, record);
      } catch (error) {
        finish("manifest_error");
        return upstream(error, "manifest");
      }
      finish("world");
      const { definitions, version, stale } = world;
      const data = normalizeDestinyInventory(profile, definitions, "planner");
      // Progress is optional, private and scoped to this response. Never
      // attach a sibling Guardian's choices or forward either component.
      if (!stale && version === abilityCatalog.version) {
        const account = enabledData(
          profile.profileProgression,
        )?.seasonalArtifact;
        const byId = enabledData(profile.characterProgressions);
        for (const character of data.characters) {
          const { id } = character;
          if (!id || roster[id]?.characterId !== id) continue;
          const equipped = equippedArtifact(profile, id);
          // A socketed artifact takes precedence even when the legacy API
          // also supplies unrelated unlocks or a different point balance.
          const progress =
            equipped !== undefined
              ? equipped
              : readArtifactProgress(account, byId?.[id]?.seasonalArtifact);
          if (progress) character.artifactProgress = progress;
        }
      }
      const accept = request.headers.get("accept");
      const compact = accept === inventoryAccept;
      const independent = accept === independentPageAccept;
      const paged = independent || accept === pageAccept;
      headers.set(
        "Content-Type",
        paged ? accept : compact ? inventoryAccept : "application/json",
      );
      headers.append("Vary", "Accept");
      const snapshot = {
        ...data,
        loadoutItems: protectedLoadoutItems(profile),
        armor: undefined,
        weapons: undefined,
        postmasterItems: undefined,
        definitionSource: "manifest" as const,
        fetchedAt: new Date().toISOString(),
        manifestVersion: version,
        manifestLanguage: "en",
        manifestDefinitionCount: Object.keys(definitions.inventoryItems).length,
        manifestMissingDefinitionCount: [...hashes].filter(
          (h) => !definitions.inventoryItems[h],
        ).length,
        partial:
          stale ||
          data.partial ||
          !hasInventoryCoverage(profile, data.items, definitions),
        membershipId: membership.membershipId,
        membershipType: membership.membershipType,
        membershipDisplayName: membership.displayName,
        itemActions: itemActionsState(session),
        mintedAt:
          z.iso
            .datetime({ offset: true })
            .safeParse(profile.responseMintedTimestamp).data ?? null,
        itemSpace: itemSpace(profile, definitions.buckets),
      };
      finish("normalize");
      if (paged) {
        headers.append("Vary", pageHeader);
        const body = inventoryPages(
          snapshot,
          request.headers.get(pageHeader),
          independent,
        );
        finish("serialize");
        return new NextResponse(body.stream(), { headers });
      }
      const payload = JSON.stringify(
        compact ? encodeInventory(snapshot) : snapshot,
      );
      finish("serialize");
      return new NextResponse(new Blob([payload]).stream(), { headers });
    } catch (error) {
      return upstream(error, "profile");
    }
  };
  const response = await inventory();
  // A failed load leaves the previous inventory on screen. Preserve its
  // membership for subsequent requests, but keep any rotated credentials.
  const selected =
    response.ok && membership !== session.destinyMembership
      ? { ...session, destinyMembership: membership }
      : session;
  if (selected !== stored)
    setSessionCookie(response, await sealSession(selected), selected.expiresAt);
  return response;
}
