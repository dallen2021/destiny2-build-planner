import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { ammo, game, scaledStats, socket } from "./gear";
import type { Item } from "./model";
import {
  createCatalogSearch,
  fold,
  type CatalogIndex,
  type Summary,
} from "./catalog-search";
import {
  ARMOR_SLOT_BY_BUCKET_HASH,
  WEAPON_SLOT_BY_BUCKET_HASH,
} from "../destiny/inventory";
import {
  readStore,
  populateStore,
  type Entry,
  type Snapshot,
} from "./catalog-store";

const slot = (i: Entry) =>
  ARMOR_SLOT_BY_BUCKET_HASH[i.bucket] ?? WEAPON_SLOT_BY_BUCKET_HASH[i.bucket];
function summary(i: Entry): Summary {
  return {
    hash: i.hash,
    name: i.name,
    kind: i.kind,
    icon: i.icon,
    type: i.type,
    slot: slot(i),
    damage: i.damage,
    rarity: i.rarity,
    ammo: ammo[i.ammo ?? 0] || undefined,
    classType: i.classType,
    watermark: i.watermark,
  };
}
export type { Summary } from "./catalog-search";

const featured = [
  810474118, 347366834, 3960926756, 2171478765, 1851777734, 503854896,
];
const rank = (i: Entry) => featured.indexOf(i.hash) + 1 || 100;

export const catalogVersion = game.version;
const catalogFile = path.join(process.cwd(), "build", "catalog.sqlite");

// The Next config imports this module in every phase. Load native SQLite
// only for the build or on the server's first Database lookup.
function openDatabase(file?: string) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  return file
    ? new DatabaseSync(file, { readOnly: true })
    : new DatabaseSync(":memory:");
}

function bundledCatalog() {
  const json = gunzipSync(
    readFileSync(path.join(process.cwd(), "src/lib/planner/catalog.json.gz")),
  ).toString("utf8");
  const data: Snapshot = JSON.parse(json);
  if (data.version !== catalogVersion) throw Error("Catalog version mismatch");
  const db = openDatabase();
  try {
    populateStore(db, data, buildIndex(data));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Publish a complete file even if another build is reading the previous one.
export function buildCatalog() {
  mkdirSync(path.dirname(catalogFile), { recursive: true });
  const temp = catalogFile + "." + process.pid + "." + crypto.randomUUID();
  const db = bundledCatalog();
  try {
    db.prepare("VACUUM INTO ?").run(temp);
    renameSync(temp, catalogFile);
  } finally {
    db.close();
    rmSync(temp, { force: true });
  }
}

let cache: ReturnType<typeof readStore> | undefined;
function catalog() {
  if (!cache) {
    const db =
      process.env.NODE_ENV === "production" && existsSync(catalogFile)
        ? openDatabase(catalogFile)
        : bundledCatalog();
    try {
      cache = readStore(db, catalogVersion);
    } catch (error) {
      db.close();
      throw error;
    }
  }
  return cache;
}

export function catalogIndexBody(format: "index" | "rows1" = "index") {
  return catalog().indexJSON(format);
}

export function catalogIndex(): CatalogIndex {
  return JSON.parse(catalogIndexBody());
}

// Only the public search index is ranked. Alternate editions keep manifest order.
function buildIndex(db: Snapshot): CatalogIndex {
  const plugs = new Map<number, string>();
  for (const plug of Object.values(db.plugs))
    plugs.set(plug.plugHash, fold(plug.name));
  const pools: string[] = [];
  const ids = new Map<string, number>();
  const ranked = db.items
    .slice()
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const items = ranked.map((item) => {
    const sockets: number[] = [];
    for (const socket of item.sockets) {
      const names = new Set<string>();
      for (const hash of socket.pool) {
        const name = plugs.get(hash);
        if (name && !db.plugs[hash]?.enhanced) names.add(name);
      }
      // A fixed plug can sit outside the randomized alternatives.
      const active = socket.active && plugs.get(socket.active);
      if (active) names.add(active);
      if (!names.size) continue;
      const pool = [...names].sort().join(" ");
      let id = ids.get(pool);
      if (id === undefined) {
        id = pools.length;
        ids.set(pool, id);
        pools.push(pool);
      }
      sockets.push(id);
    }
    return { ...summary(item), pools: sockets };
  });
  return { version: db.version, items, pools };
}

let search: ReturnType<typeof createCatalogSearch> | undefined;
export function catalogSearch(
  query: string,
  filters: string[],
  kind: string,
  offset: number,
  limit = 40,
) {
  search ??= createCatalogSearch(catalogIndex());
  return search(query, filters, kind, offset, limit);
}

export function catalogDetail(hash: number) {
  const store = catalog();
  const r = store.entry(hash);
  if (!r) return null;
  const db = store.definitions();
  const statRows = scaledStats(db.groups[r.group] ?? [], r.values ?? []);
  const name = slot(r);
  const item: Item = {
    id: "catalog-" + hash,
    itemHash: hash,
    itemInstanceId: null,
    kind: r.kind,
    name: r.name,
    art: r.art,
    icon: r.icon,
    family: r.type,
    flavor: r.flavor,
    bucket: { hash: r.bucket, name, scope: "character" },
    slot: { hash: r.bucket, name, order: 0 },
    slotName: name,
    bucketHash: r.bucket,
    rarity: r.rarity,
    tier: r.rarity,
    gearTier: null,
    weaponTier: null,
    location: "catalog",
    characterId: null,
    classType: r.classType,
    className: ["Titan", "Hunter", "Warlock"][r.classType ?? 3] ?? "Any",
    isEquipped: false,
    iconLayers: {
      background: null,
      featuredWatermark: null,
      ornamentWatermark: null,
      overlay: null,
      shelvedWatermark: null,
      watermark: r.watermark ?? null,
    },
    description: r.flavor ?? null,
    damageType: {
      name: r.damage ?? null,
      color: null,
      hash: game.damage[r.damage ?? ""]?.hash ?? null,
      icon: game.damage[r.damage ?? ""]?.icon ?? null,
    },
    quantity: 1,
    power: null,
    masterwork: null,
    ornament: null,
    perks: [],
    setData: null,
    inspector: { ammoType: ammo[r.ammo ?? 0] },
    state: {
      canEquip: false,
      canTransfer: false,
      locked: false,
      crafted: false,
      enhanced: false,
      masterworked: false,
      tracked: false,
      adept: false,
    },
    sockets: r.sockets.map((s) =>
      socket(
        s.index,
        s.active ? db.plugs[s.active] : undefined,
        s.pool.map((id) => db.plugs[id]),
        s.role,
      ),
    ),
    stats: statRows,
    statTotal: 0,
  };
  return {
    item,
    version: catalogVersion,
    source: r.source,
    versions: store.editions(r).map(summary),
  };
}
