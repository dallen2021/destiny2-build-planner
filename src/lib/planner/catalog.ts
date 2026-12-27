import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { ammo, game, scaledStats, socket, type Scale } from "./gear";
import type { Item } from "./model";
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
let cache: Index | undefined;
function index() {
  if (!cache) {
    const json = gunzipSync(
      readFileSync(path.join(process.cwd(), "src/lib/planner/catalog.json.gz")),
    ).toString("utf8");
    const data: Index = JSON.parse(json);
    if (data.version !== game.version) throw Error("Catalog version mismatch");
    cache = data;
  }
  return cache;
}
const slot = (i: Entry) =>
  ARMOR_SLOT_BY_BUCKET_HASH[i.bucket] ?? WEAPON_SLOT_BY_BUCKET_HASH[i.bucket];
function summary(i: Entry) {
  return {
    hash: i.hash,
    name: i.name,
    kind: i.kind,
    icon: i.icon,
    type: i.type,
    slot: slot(i),
    damage: i.damage,
    rarity: i.rarity,
  };
}
export type Summary = ReturnType<typeof summary>;
export function catalogSearch(
  query: string,
  filters: string[],
  kind: string,
  offset: number,
) {
  const db = index();
  const search = query.trim().toLowerCase();
  const list = db.items.filter(
    (i) =>
      (!kind || kind === i.kind) &&
      (!search ||
        [i.name, i.hash, i.type, i.damage, i.rarity, slot(i)]
          .join(" ")
          .toLowerCase()
          .includes(search)) &&
      matches(i, filters, db),
  );
  const featured = [
    810474118, 347366834, 3960926756, 2171478765, 1851777734, 503854896,
  ];
  list.sort(
    (a, b) =>
      (featured.indexOf(a.hash) + 1 || 100) -
        (featured.indexOf(b.hash) + 1 || 100) || a.name.localeCompare(b.name),
  );
  return {
    version: db.version,
    count: list.length,
    results: list.slice(offset, offset + 40).map(summary),
  };
}
// Different requested traits must be able to occupy different sockets.
function matches(item: Entry, filters: string[], db: Index) {
  if (!filters.length) return true;
  const choices = filters.map((text) =>
    item.sockets.filter((s) =>
      [s.active, ...s.pool].some(
        (h) =>
          h && db.plugs[h]?.name.toLowerCase().includes(text.toLowerCase()),
      ),
    ),
  );
  const assign = (n: number, taken: number[]): boolean =>
    n === choices.length ||
    choices[n].some(
      (s) => !taken.includes(s.index) && assign(n + 1, [...taken, s.index]),
    );
  return assign(0, []);
}
export function catalogDetail(hash: number) {
  const db = index();
  const r = db.items.find((x) => x.hash === hash);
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
    versions: db.items
      .filter((i) => i.name === r.name && i.kind === r.kind && i.hash !== hash)
      .map(summary),
  };
}
