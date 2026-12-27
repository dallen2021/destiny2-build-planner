import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import type { DestinyDefinitionBundle } from "../destiny/inventory";
import { toSignedHash } from "./hash";
import { getDestinyManifest } from "./manifest";

// The published database is indexed by signed hash. Opening the index once per
// warm process avoids materializing the entire item JSON for every profile.
type Index = { version: string; db: DatabaseSync };
let current: Index | undefined;
let loading: Promise<Index> | undefined;

async function openIndex(apiKey: string): Promise<Index> {
  const { mobileWorldContentPaths, version } = await getDestinyManifest({
    apiKey,
  });
  if (current && version === current.version) return current;
  const file = mobileWorldContentPaths?.en;
  if (!version || !file?.startsWith("/common/destiny2_content/sqlite/en/")) {
    throw new Error("Missing English manifest");
  }
  const response = await fetch("https://www.bungie.net" + file, {
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Manifest download failed");
  const [bytes] = Object.values(
    unzipSync(new Uint8Array(await response.arrayBuffer())),
  );
  if (!bytes) throw new Error("Empty manifest");
  const dir = await mkdtemp(path.join(tmpdir(), "planner-"));
  const filename = path.join(dir, "world.sqlite");
  let db: DatabaseSync | undefined;
  try {
    await writeFile(filename, bytes);
    db = new DatabaseSync(filename, { readOnly: true });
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
    current?.db.close();
    return (current = { version, db });
  } catch (error) {
    db?.close();
    throw error;
  } finally {
    // Vercel runs on Linux. An open SQLite handle survives unlinking and is
    // reclaimed on close, including when a new version replaces this one.
    await unlink(filename)
      .then(() => rmdir(dir))
      .catch(() => {});
  }
}

export function lookupBundle(db: DatabaseSync, hashes: number[]) {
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
    inventoryItems: rows("InventoryItem", hashes),
    equipableItemSets: rows("EquipableItemSet"),
    stats: rows("Stat"),
    buckets: rows("InventoryBucket"),
    damageTypes: rows("DamageType"),
  };
  const groups = [
    ...new Set(
      Object.values(definitions.inventoryItems).flatMap((i) =>
        i.stats?.statGroupHash ? [i.stats.statGroupHash] : [],
      ),
    ),
  ];
  if (groups.length) definitions.statGroups = rows("StatGroup", groups);
  const perks = Object.values(definitions.equipableItemSets ?? {}).flatMap(
    (set) =>
      set.setPerks?.flatMap((perk) =>
        perk.sandboxPerkHash ? [perk.sandboxPerkHash] : [],
      ) ?? [],
  );
  definitions.sandboxPerks = rows("SandboxPerk", perks);
  return definitions;
}

async function worldIndex(apiKey: string) {
  loading ??= openIndex(apiKey).finally(() => {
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

export async function readWorld(apiKey: string, hashes: number[]) {
  let stale = false;
  const index = await worldIndex(apiKey).catch((error) => {
    if (!current) throw error;
    stale = true;
    return current;
  });
  return {
    definitions: lookupBundle(index.db, hashes),
    version: index.version,
    stale,
  };
}
