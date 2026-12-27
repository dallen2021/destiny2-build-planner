import type {
  DestinyProfileResponse,
  NormalizedDestinyItem,
} from "./inventory";

// Bungie can disable a component even when its data key is still present.
// Keep these transport-only fields out of the planner's inventory contract.
type Component<T> = { data?: T; disabled?: boolean };

export function enabledData<T extends object>(component?: Component<T>) {
  const data = component?.data;
  if (
    component?.disabled ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  )
    return undefined;
  return data;
}

export function characterIds(profile: DestinyProfileResponse) {
  const characters = enabledData(profile.characters);
  if (!characters) return null;
  const ids = Object.keys(characters);
  if (!ids.length) return null;
  for (const id of ids) {
    const character = characters[id];
    if (
      !character ||
      (character.characterId != null && character.characterId !== id)
    )
      return null;
  }
  return ids;
}

// Explicit empty inventories are valid. A missing character or item list is
// different: we cannot tell which copies are carried or equipped there.
export function hasInventoryCoverage(
  profile: DestinyProfileResponse & {
    profile?: Component<{ characterIds?: string[] }>;
  },
  items: readonly NormalizedDestinyItem[],
) {
  const ids = characterIds(profile);
  if (!ids) return false;
  // Profiles is requested independently. The per-character maps can agree
  // with each other while silently omitting the same Guardian.
  const roster = enabledData(profile.profile)?.characterIds;
  if (
    !Array.isArray(roster) ||
    roster.length !== ids.length ||
    !ids.every((id) => roster.includes(id))
  )
    return false;
  if (!Array.isArray(enabledData(profile.profileInventory)?.items))
    return false;
  for (const component of [
    profile.characterEquipment,
    profile.characterInventories,
  ]) {
    const data = enabledData(component);
    if (
      !data ||
      Object.keys(data).length !== ids.length ||
      !ids.every((id) => Array.isArray(data[id]?.items))
    )
      return false;
  }

  // Gear tier and power feed the duplicate score. An absent component must
  // not silently give one weapon or armor copy a lower score than its peers.
  const instances = enabledData(profile.itemComponents?.instances);
  if (!instances || !enabledData(profile.itemComponents?.stats)) return false;
  for (const { kind, location, itemInstanceId } of items) {
    if (kind !== "weapon" && kind !== "armor") continue;
    if (location === "postmaster" || !itemInstanceId) continue;
    const instance = instances[itemInstanceId];
    if (!instance || typeof instance !== "object" || Array.isArray(instance))
      return false;
  }
  return true;
}
