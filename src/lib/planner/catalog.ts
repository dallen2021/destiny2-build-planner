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
type Catalog = Index & {
  byHash: Map<number, Entry>;
  byName: Map<string, Entry[]>;
  search?: SearchRow[];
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

// Compare each field independently. For example, "darci" finds D.A.R.C.I.
function fold(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
const fields = [
  "name",
  "type",
  "slot",
  "element",
  "ammo",
  "class",
  "rarity",
  "hash",
] as const;
type Field = (typeof fields)[number];
type SearchRow = {
  item: Entry;
  keys: Record<Field, string>;
  text: string;
  sockets: string[];
};
const featured = [
  810474118, 347366834, 3960926756, 2171478765, 1851777734, 503854896,
];
const rank = (i: Entry) => featured.indexOf(i.hash) + 1 || 100;

// Build this only for search requests. Detail lookups and roll links never
// need the text index. One string per socket keeps alternatives exclusive.
function searchRows(db: Catalog): SearchRow[] {
  const plugs = new Map<number, string>();
  for (const plug of Object.values(db.plugs))
    plugs.set(plug.plugHash, fold(plug.name));
  return db.items.map((item) => {
    const keys = {
      name: fold(item.name),
      type: fold(item.type ?? ""),
      slot: fold(slot(item) ?? ""),
      element: fold(item.damage ?? ""),
      ammo: fold(ammo[item.ammo ?? 0] ?? ""),
      class: ["titan", "hunter", "warlock"][item.classType ?? 3] ?? "",
      rarity: fold(item.rarity ?? ""),
      hash: String(item.hash),
    };
    const sockets = item.sockets.map((s) => {
      // A definition pool can contain enhanced alternatives which the
      // inspector and share links cannot select. Only count usable choices.
      const names = s.pool
        .filter((h) => !db.plugs[h]?.enhanced)
        .map((h) => plugs.get(h));
      if (s.active) names.push(plugs.get(s.active));
      return names.join(" ");
    });
    return { item, keys, text: Object.values(keys).join(" "), sockets };
  });
}
function terms(query: string) {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const colon = word.indexOf(":");
      const prefix = colon > 0 ? word.slice(0, colon).toLowerCase() : "";
      const field = fields.find((key) => key === prefix);
      return { field, term: fold(field ? word.slice(colon + 1) : word) };
    });
}
export function catalogSearch(
  query: string,
  filters: string[],
  kind: string,
  offset: number,
) {
  const db = index();
  const page = (items: Entry[]) => ({
    version: db.version,
    count: items.length,
    results: items.slice(offset, offset + 40).map(summary),
  });
  if (!query.trim() && !filters.length)
    return page(kind ? db.items.filter((i) => i.kind === kind) : db.items);
  const rows = (db.search ??= searchRows(db));
  const words = terms(query);
  const exact = fold(query);
  const perks = filters.map(fold);
  const priority: Entry[] = [];
  const rest: Entry[] = [];
  for (const { item, keys, text, sockets } of rows) {
    if (kind && kind !== item.kind) continue;
    if (
      !words.every(
        ({ field, term }) =>
          term && (field ? keys[field] : text).includes(term),
      )
    )
      continue;
    if (perks.length && !matches(sockets, perks)) continue;
    if (exact && (keys.name === exact || keys.hash === exact))
      priority.push(item);
    else rest.push(item);
  }
  return page(priority.concat(rest));
}
// Different requested traits must be able to occupy different sockets.
function matches(sockets: string[], filters: string[]) {
  if (sockets.length < filters.length) return false;
  if (filters.length === 1)
    return !!filters[0] && sockets.some((s) => s.includes(filters[0]));
  const choices: number[][] = [];
  for (const filter of filters) {
    if (!filter) return false;
    const positions: number[] = [];
    for (let i = 0; i < sockets.length; i++)
      if (sockets[i].includes(filter)) positions.push(i);
    if (!positions.length) return false;
    choices.push(positions);
  }
  choices.sort((a, b) => a.length - b.length);
  const assign = (n: number, taken: number[]): boolean =>
    n === choices.length ||
    choices[n].some((i) => !taken.includes(i) && assign(n + 1, [...taken, i]));
  return assign(0, []);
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
    versions: (db.byName.get(r.name) ?? [])
      .filter((i) => i.kind === r.kind && i.hash !== hash)
      .map(summary),
  };
}
