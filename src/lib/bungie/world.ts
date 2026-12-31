import type { DatabaseSync } from "node:sqlite";
import { openManifestDatabase } from "./manifest-database";
import type {
  DestinyDefinitionBundle,
  DestinyItemDefinition,
} from "../destiny/inventory";
import { toSignedHash } from "./hash";
import { getDestinyManifest } from "./manifest";

type AdditionalHashes = (
  installed: Readonly<Record<string, DestinyItemDefinition>>,
) => number[];

// The published database is indexed by signed hash. Opening the index once per
// warm process avoids materializing the entire item JSON for every profile.
type Index = {
  version: string;
  db: DatabaseSync;
  read: ReturnType<typeof createBundleReader>;
};
let current: Index | undefined;
let loading: Promise<Index> | undefined;

// The owner of a shared load records its phases. Other requests only
// measure how long they waited. Never attach account data or manifest URLs.
type Timing = (
  phase:
    | "manifest_hit"
    | "manifest_version"
    | "manifest_headers"
    | "manifest_open"
    | "manifest_prepare"
    | "manifest_wait"
    | "manifest_stale"
    | "definitions",
  elapsed: number,
) => void;

async function openIndex(apiKey: string, record?: Timing): Promise<Index> {
  const start = performance.now();
  const { mobileWorldContentPaths, version } = await getDestinyManifest({
    apiKey,
  });
  const checked = performance.now();
  if (current && version === current.version) {
    record?.("manifest_hit", checked - start);
    return current;
  }
  record?.("manifest_version", checked - start);
  const file = mobileWorldContentPaths?.en;
  if (!version || !file?.startsWith("/common/destiny2_content/sqlite/en/")) {
    throw new Error("Missing English manifest");
  }
  const response = await fetch("https://www.bungie.net" + file, {
    cache: "no-store",
    redirect: "error",
  });
  const headers = performance.now();
  record?.("manifest_headers", headers - checked);
  if (!response.ok) throw new Error("Manifest download failed");
  // Reading the response body overlaps inflation and disk I/O.
  const db = await openManifestDatabase(response);
  const opened = performance.now();
  try {
    for (const table of [
      "InventoryItem",
      "EquipableItemSet",
      "SandboxPerk",
      "Stat",
      "InventoryBucket",
      "DamageType",
    ]) {
      if (
        !db
          .prepare("SELECT id,json FROM Destiny" + table + "Definition LIMIT 1")
          .get()
      ) {
        throw new Error("Incomplete manifest");
      }
    }
    record?.("manifest_open", opened - headers);
    const read = createBundleReader(db);
    record?.("manifest_prepare", performance.now() - opened);
    current?.db.close();
    return (current = { version, db, read });
  } catch (error) {
    db.close();
    throw error;
  }
}

// Reuse only public definitions from this exact, read-only manifest. A new
// database starts empty, even if it contains the same hashes. Bound both
// the source JSON size and the number of entries retained by a warm worker.
const maxBytes = 32 * 1024 * 1024;
const maxEntries = 8192;
export function createBundleReader(db: DatabaseSync) {
  const lookup = db.prepare(
    "SELECT json FROM DestinyInventoryItemDefinition WHERE id = ?",
  );
  const cache = new Map<
    number,
    { value: DestinyItemDefinition; bytes: number }
  >();
  let used = 0;
  const assemble = createAssembler(db);
  function load(
    hashes: number[],
    items: Record<string, DestinyItemDefinition>,
  ) {
    for (const hash of hashes) {
      const id = toSignedHash(hash);
      let entry = cache.get(id);
      if (entry) {
        cache.delete(id);
      } else {
        const row = lookup.get(id);
        if (!row) continue;
        const json = String(row.json);
        const bytes = Buffer.byteLength(json);
        const value: DestinyItemDefinition = JSON.parse(json);
        if (bytes > maxBytes) {
          items[id >>> 0] = value;
          continue;
        }
        while (used + bytes > maxBytes || cache.size >= maxEntries) {
          const oldest = cache.keys().next().value!;
          used -= cache.get(oldest)!.bytes;
          cache.delete(oldest);
        }
        entry = { value, bytes };
        used += bytes;
      }
      cache.set(id, entry);
      items[id >>> 0] = entry.value;
    }
  }
  return (hashes: number[], additional?: AdditionalHashes) => {
    const items: Record<string, DestinyItemDefinition> = {};
    load(hashes, items);
    // Resolve dependent plugs against this same open index, then assemble
    // the related stat groups just once for the combined request.
    if (additional) load(additional(items), items);
    return assemble(items);
  };
}

export function lookupBundle(db: DatabaseSync, hashes: number[]) {
  return createBundleReader(db)(hashes);
}

// These small public tables and referenced set perks are constant for
// this database. Only item and stat-group membership varies by request.
function createAssembler(db: DatabaseSync) {
  function rows<T>(table: string, keys?: number[]) {
    const query = db.prepare(
      "SELECT id,json FROM Destiny" +
        table +
        "Definition" +
        (keys ? " WHERE id = ?" : ""),
    );
    const defs: Record<string, T> = {};
    const data = keys
      ? keys.map((k) => query.get(toSignedHash(k)))
      : query.all();
    for (const row of data)
      if (row) defs[Number(row.id) >>> 0] = JSON.parse(String(row.json));
    return defs;
  }
  const definitions: DestinyDefinitionBundle = {
    inventoryItems: {},
    equipableItemSets: rows("EquipableItemSet"),
    stats: rows("Stat"),
    buckets: rows("InventoryBucket"),
    damageTypes: rows("DamageType"),
  };
  // Older or reduced manifests may omit either loadout table.
  const has = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
  );
  if (has.get("DestinyLoadoutNameDefinition"))
    definitions.loadoutNames = rows("LoadoutName");
  if (has.get("DestinyLoadoutIconDefinition"))
    definitions.loadoutIcons = rows("LoadoutIcon");
  const perks = Object.values(definitions.equipableItemSets ?? {}).flatMap(
    (set) =>
      set.setPerks?.flatMap((perk) =>
        perk.sandboxPerkHash ? [perk.sandboxPerkHash] : [],
      ) ?? [],
  );
  const sandboxPerks: DestinyDefinitionBundle["sandboxPerks"] = rows(
    "SandboxPerk",
    [...new Set(perks)],
  );
  return (inventoryItems: DestinyDefinitionBundle["inventoryItems"]) => {
    const result = { ...definitions, inventoryItems };
    const groups = new Set<number>();
    for (const item of Object.values(inventoryItems)) {
      const group = item.stats?.statGroupHash;
      if (group) groups.add(group);
    }
    if (groups.size) result.statGroups = rows("StatGroup", [...groups]);
    result.sandboxPerks = sandboxPerks;
    return result;
  };
}

async function worldIndex(apiKey: string, record?: Timing) {
  if (loading) {
    const start = performance.now();
    try {
      return await loading;
    } finally {
      record?.("manifest_wait", performance.now() - start);
    }
  }
  loading = openIndex(apiKey, record).finally(() => {
    loading = undefined;
  });
  return loading;
}

// Account-specific Collections checks require a current manifest. They
// cannot safely fall back to the last known item-to-collectible mapping.
export async function currentWorld(apiKey: string, version: string) {
  const index = await worldIndex(apiKey);
  return index.version === version ? index.db : null;
}

export async function readWorld(
  apiKey: string,
  hashes: number[],
  additional?: AdditionalHashes,
  record?: Timing,
) {
  let stale = false;
  const start = performance.now();
  const index = await worldIndex(apiKey, record).catch((error) => {
    if (!current) throw error;
    stale = true;
    record?.("manifest_stale", performance.now() - start);
    return current;
  });
  const lookup = performance.now();
  const definitions = index.read(hashes, additional);
  record?.("definitions", performance.now() - lookup);
  return {
    definitions,
    version: index.version,
    stale,
  };
}
