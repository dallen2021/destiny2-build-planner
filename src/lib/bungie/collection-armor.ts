import type { DatabaseSync } from "node:sqlite";
import { ARMOR_SLOT_BY_BUCKET_HASH } from "../destiny/inventory";
import { enabledData } from "../destiny/profile-coverage";
import type {
  CollectionDefinition,
  CollectionRoll,
} from "../planner/armor-pool";
import { armorHashes } from "../planner/gear";
import { toSignedHash } from "./hash";

type Group = { nodeHash: number; name: string; pieces: CollectionDefinition[] };
type NodeDefinition = {
  hash: number;
  parentNodeHashes?: number[];
  children?: { collectibles?: { collectibleHash: number }[] };
  displayProperties?: { name?: string };
  redacted?: boolean;
  blacklisted?: boolean;
};

// Cache only the public English manifest index. A new world handle cannot
// reuse an old mapping and no account state is shared between requests.
const cache = new WeakMap<DatabaseSync, Group[]>();
function index(db: DatabaseSync) {
  const nodes = new Map<number, NodeDefinition>();
  for (const row of db
    .prepare("SELECT json FROM DestinyPresentationNodeDefinition")
    .iterate()) {
    const node: NodeDefinition = JSON.parse(String(row.json));
    if (!node.redacted && !node.blacklisted) nodes.set(node.hash, node);
  }
  const lookup = db.prepare(
    "SELECT json FROM DestinyInventoryItemDefinition WHERE id = ?",
  );
  const pieces = new Map<number, CollectionDefinition>();
  for (const row of db
    .prepare("SELECT json FROM DestinyCollectibleDefinition")
    .iterate()) {
    const c = JSON.parse(String(row.json));
    if (
      c.redacted ||
      c.blacklisted ||
      !c.hash ||
      !c.itemHash ||
      c.scope !== 1 ||
      !c.acquisitionInfo?.acquireMaterialRequirementHash ||
      c.acquisitionInfo.runOnlyAcquisitionRewardSite !== false
    )
      continue;
    const raw = lookup.get(toSignedHash(c.itemHash));
    if (!raw) continue;
    const item = JSON.parse(String(raw.json));
    const bucket = item.inventory?.bucketTypeHash;
    const slotName = ARMOR_SLOT_BY_BUCKET_HASH[bucket];
    if (
      !slotName ||
      item.equippingBlock?.equipmentSlotTypeHash !== bucket ||
      item.itemType !== 2 ||
      !item.equippable ||
      item.redacted ||
      item.blacklisted ||
      item.collectibleHash !== c.hash ||
      item.hash !== c.itemHash ||
      !item.displayProperties?.name ||
      !item.inventory?.tierTypeName
    )
      continue;
    pieces.set(c.hash, {
      itemHash: c.itemHash,
      collectibleHash: c.hash,
      classType: item.classType,
      slotName,
      name: item.displayProperties.name,
      icon: item.displayProperties.icon ?? null,
      rarity: item.inventory.tierTypeName,
    });
  }
  const groups: Group[] = [];
  for (const node of nodes.values()) {
    const name = node.displayProperties?.name;
    const entries = node.children?.collectibles;
    if (!name || !entries?.length) continue;
    const selected = new Set<CollectionDefinition>();
    for (const { collectibleHash } of entries) {
      const piece = pieces.get(collectibleHash);
      if (piece) selected.add(piece);
    }
    if (!selected.size) continue;
    const parent = nodes.get(node.parentNodeHashes?.[0] ?? 0)?.displayProperties
      ?.name;
    groups.push({
      nodeHash: node.hash,
      name: parent ? parent + " / " + name : name,
      pieces: [...selected],
    });
  }
  return groups;
}

export function armorGroups(db: DatabaseSync, cls: number) {
  const groups = cache.get(db) ?? index(db);
  cache.set(db, groups);
  return groups
    .flatMap(({ nodeHash, name, pieces }) => {
      const items = pieces.filter(
        (p) => p.classType === cls || p.classType === 3,
      );
      const exotics = items.filter((p) => p.rarity === "Exotic").length;
      return items.length ? [{ nodeHash, name, exotics, items }] : [];
    })
    .sort((a, b) => b.exotics - a.exotics || a.name.localeCompare(b.name));
}

type Component<T> = { disabled?: boolean; data?: T };
export type NodeDetail = {
  collectibles?: Component<{
    collectibles?: Record<string, { state?: number }>;
  }>;
  collectibleItemComponents?: {
    stats?: Component<
      Record<
        string,
        { stats?: Record<string, { statHash?: number; value?: number }> }
      >
    >;
  };
};

// GetCollectibleNodeDetails keys state by collectible hash, but ItemStats
// by inventory item hash. None (0) is the only state without restrictions.
export function readCollectionRolls(
  items: CollectionDefinition[],
  detail: NodeDetail,
) {
  const state = enabledData(detail?.collectibles)?.collectibles;
  const stats = enabledData(detail?.collectibleItemComponents?.stats);
  const rolls: CollectionRoll[] = [];
  const skipped = { restricted: 0, unknown: 0, missingStats: 0 };
  for (const item of items) {
    const flags = state?.[item.collectibleHash]?.state;
    if (flags !== 0) {
      if (Number.isInteger(flags)) skipped.restricted++;
      else skipped.unknown++;
      continue;
    }
    const values = stats?.[item.itemHash]?.stats;
    const readings: number[] = [];
    for (const hash of armorHashes) {
      const row = values?.[hash];
      if (
        row?.value == null ||
        !Number.isInteger(row.value) ||
        row.value < 0 ||
        row.value > 200 ||
        (row.statHash !== undefined && row.statHash !== hash)
      )
        break;
      readings.push(row.value);
    }
    if (readings.length !== armorHashes.length) {
      skipped.missingStats++;
      continue;
    }
    rolls.push({ ...item, stats: readings });
  }
  return { rolls, skipped };
}
