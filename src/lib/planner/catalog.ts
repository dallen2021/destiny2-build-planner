import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { ammo, game, scaledStats, socket, type Scale } from "./gear";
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

type Entry = {
  hash: number;
  name: string;
  type: string;
  kind: "weapon" | "armor";
  icon: string;
  bucket: number;
  rarity: string;
  classType: Item["classType"];
  source?: string;
  flavor?: string;
  art?: string;
  watermark?: string;
  group: number;
  damage?: string;
  ammo?: number;
  values?: (number | null)[];
  sockets: { index: number; role: string; active?: number; pool: number[] }[];
};
type Index = {
  items: Entry[];
  plugs: typeof game.plugs;
  groups: Record<number, Scale[]>;
  version: string;
};
type Catalog = Index & {
  byHash: Map<number, Entry>;
  byName: Map<string, Entry[]>;
  browser?: CatalogIndex;
  search?: ReturnType<typeof createCatalogSearch>;
};
let cache: Catalog | undefined;
function index() {
  if (!cache) {
    const json = gunzipSync(
      readFileSync(path.join(process.cwd(), "src/lib/planner/catalog.json.gz")),
    ).toString("utf8");
    const data: Index = JSON.parse(json);
    if (data.version !== game.version) throw Error("Catalog version mismatch");
    const byHash = new Map<number, Entry>();
    const byName = new Map<string, Entry[]>();
    for (const entry of data.items) {
      byHash.set(entry.hash, entry);
      const variants = byName.get(entry.name) ?? [];
      variants.push(entry);
      byName.set(entry.name, variants);
    }
    data.items.sort(
      (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
    );
    cache = { ...data, byHash, byName };
  }
  return cache;
}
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

// Build only when searching. A detail request never needs the search data.
// Names are already normalized here, once per plug, before crossing the wire.
export function catalogIndex(): CatalogIndex {
  const db = index();
  if (db.browser) return db.browser;
  const plugs = new Map<number, string>();
  for (const plug of Object.values(db.plugs))
    plugs.set(plug.plugHash, fold(plug.name));
  const pools: string[] = [];
  const ids = new Map<string, number>();
  const items = db.items.map((item) => {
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
  return (db.browser = { version: db.version, items, pools });
}

export function catalogSearch(
  query: string,
  filters: string[],
  kind: string,
  offset: number,
  limit = 40,
) {
  const db = index();
  const search = (db.search ??= createCatalogSearch(catalogIndex()));
  return search(query, filters, kind, offset, limit);
}

export function catalogDetail(hash: number) {
  const db = index();
  const r = db.byHash.get(hash);
  if (!r) return null;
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
    version: db.version,
    source: r.source,
    versions: (db.byName.get(r.name) ?? [])
      .filter((i) => i.kind === r.kind && i.hash !== hash)
      .map(summary),
  };
}
