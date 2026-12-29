import type { DestinyProfileResponse } from "../../destiny/inventory";
import { enabledData } from "../../destiny/profile-coverage";
import { abilityCatalog } from "./catalog";
import data from "./socket-artifacts.json";
import type { Artifact, ArtifactProgress } from "./types";

export type SlottedArtifact = Artifact & {
  slots: { index: number; group: number }[];
};
export const slotted: SlottedArtifact[] =
  data.version === abilityCatalog.version ? data.artifacts : [];
const byHash = new Map(slotted.map((a) => [a.hash, a]));
export const artifactByHash = (hash: number): Artifact | undefined =>
  byHash.get(hash) ?? abilityCatalog.artifacts[hash];
export const socketLayout = (hash: number) => byHash.get(hash);
export const socketBucket = 1506418338;
const empty = 1235188590;

// Each successive group requires a superset of the previous group's
// capabilities. The extractor proves the sets are nested. Check every
// suffix, including overlapping limits, independent of pick order.
export function fitsSockets(
  def: SlottedArtifact,
  picks: Set<number>,
  enabled?: number[],
) {
  let needed = 0;
  for (let g = def.tiers.length - 1; g >= 0; g--) {
    needed += def.tiers[g].perks.filter((p) => picks.has(p.hash)).length;
    const room = def.slots.filter(
      (s) => s.group >= g && (!enabled || enabled.includes(s.index)),
    ).length;
    if (needed > room) return false;
  }
  return true;
}

// undefined = no equipped artifact. null = artifact present but unreadable.
// Do not replace unreadable current gear with the legacy progression component.
export function equippedArtifact(
  profile: DestinyProfileResponse,
  id: string,
): ArtifactProgress | null | undefined {
  const equipment = enabledData(profile.characterEquipment)?.[id]?.items;
  if (!Array.isArray(equipment)) return null;
  const worn = equipment.filter(
    (i) => i.bucketHash === socketBucket || byHash.has(i.itemHash),
  );
  if (!worn.length) return;
  const [{ itemInstanceId: key, itemHash }] = worn;
  const def = byHash.get(itemHash);
  if (worn.length !== 1 || !key || key === "0" || !def) return null;
  const records = enabledData(profile.itemComponents?.sockets)?.[key]?.sockets;
  if (!Array.isArray(records)) return null;
  const selected = new Set<number>(),
    enabled: number[] = [];
  for (const slot of def.slots) {
    const reported = records[slot.index];
    if (
      !reported ||
      typeof reported.isEnabled !== "boolean" ||
      typeof reported.isVisible !== "boolean"
    )
      return null;
    const hash = reported.plugHash;
    if (!reported.isEnabled || !reported.isVisible) {
      if (hash != null && hash !== empty) return null;
      continue;
    }
    enabled.push(slot.index);
    if (hash === empty) continue;
    if (
      !hash ||
      selected.has(hash) ||
      !def.tiers.some(
        (t, g) => g <= slot.group && t.perks.some((p) => p.hash === hash),
      )
    )
      return null;
    selected.add(hash);
  }
  if (!enabled.length) return null;
  const visible = def.tiers.flatMap((t, g) =>
    def.slots.some((s) => s.group >= g && enabled.includes(s.index))
      ? t.perks.map((p) => p.hash)
      : [],
  );
  return {
    active: { artifactHash: itemHash, perkHashes: [...selected] },
    artifactPoints: enabled.length,
    visible,
    enabled,
  };
}
