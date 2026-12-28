import {
  isGearBucketHash,
  type DestinyDefinitionBundle,
  type DestinyInventoryItem,
  type DestinyProfileResponse,
} from "./inventory";
import { characterIds, enabledData } from "./profile-coverage";

// Free slots, including intermediate stops. Missing means we cannot verify
// space. The manifest supplies capacity, even when the player's bucket is empty.
export type ItemSpace = {
  vault: number | null;
  carried: Record<string, Partial<Record<number, number>>>;
};

function occupied(items?: DestinyInventoryItem[]) {
  if (!Array.isArray(items)) return null;
  const counts = new Map<number, number>();
  for (const item of items) {
    const hash = item?.bucketHash;
    if (hash == null || !Number.isInteger(hash)) return null;
    counts.set(hash, (counts.get(hash) ?? 0) + 1);
  }
  return counts;
}

export function itemSpace(
  profile: DestinyProfileResponse,
  buckets: DestinyDefinitionBundle["buckets"],
): ItemSpace {
  const free: ItemSpace = { vault: null, carried: {} };
  // ItemLocation.Vault, BucketScope.Account. Never infer space by counting
  // normalized weapons and armor. Other items also occupy vault slots.
  const definitions = Object.values(buckets ?? {});
  const vaults = definitions.filter((b) => b.location === 2 && b.scope === 1);
  const stored = occupied(enabledData(profile.profileInventory)?.items);
  if (vaults.length === 1 && stored) {
    const { hash, itemCount } = vaults[0];
    if (hash && itemCount && Number.isSafeInteger(itemCount) && itemCount > 0)
      free.vault = Math.max(0, itemCount - (stored.get(hash) ?? 0));
  }

  const inventories = enabledData(profile.characterInventories);
  const equipment = enabledData(profile.characterEquipment);
  for (const id of characterIds(profile) ?? []) {
    const carried = occupied(inventories?.[id]?.items);
    const worn = occupied(equipment?.[id]?.items);
    if (!carried || !worn) continue;
    const slots: ItemSpace["carried"][string] = {};
    for (const { hash, itemCount, scope } of definitions) {
      if (
        scope !== 0 ||
        !hash ||
        !isGearBucketHash(hash) ||
        !itemCount ||
        !Number.isSafeInteger(itemCount) ||
        itemCount < 1
      )
        continue;
      slots[hash] = Math.max(
        0,
        itemCount - (carried.get(hash) ?? 0) - (worn.get(hash) ?? 0),
      );
    }
    free.carried[id] = slots;
  }
  return free;
}
