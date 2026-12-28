import { ITEM_TAGS, type ItemTag, type ItemTagMap } from "@/lib/destiny/tags";
import { order } from "@/lib/planner/gear";
import { setName, STATS, type Item } from "@/lib/planner/model";

// How the inventory is grouped and sorted. No React and no DOM in here.

export const elements = ["Kinetic", "Arc", "Solar", "Void", "Stasis", "Strand"];
export const ammoTypes = ["Primary", "Special", "Heavy"];
const rarities = ["Exotic", "Legendary", "Rare", "Uncommon", "Common"];
const tiers = [5, 4, 3, 2, 1].map((n) => "Tier " + n);

// The weapon frame or the armor archetype.
export function frameOf(item: Item) {
  return item.kind === "armor"
    ? item.inspector?.archetype
    : item.sockets.find(
        (s) => s.role === "Intrinsic" || s.category === "intrinsics",
      );
}

type Grouping = {
  name: string;
  of: (i: Item, tags: ItemTagMap) => string | null | undefined;
  // Known names in game order. Anything else follows by name.
  order?: readonly string[];
  // Heading for items without a value. They come last.
  rest: string;
};
const groupings: Record<string, Grouping> = {
  type: { name: "Type", of: (i) => i.family, rest: "Other" },
  class: { name: "Class", of: (i) => i.className, rest: "Other" },
  element: {
    name: "Element",
    of: (i) => i.damageType.name,
    order: elements,
    rest: "No element",
  },
  ammo: {
    name: "Ammo",
    of: (i) => i.inspector?.ammoType,
    order: ammoTypes,
    rest: "Unknown ammo",
  },
  frame: {
    // Every Exotic has a frame of its own, so those share one group.
    name: "Frame",
    of: (i) => (i.rarity === "Exotic" ? i.rarity : frameOf(i)?.name),
    order: ["Exotic"],
    rest: "Unknown frame",
  },
  archetype: {
    name: "Archetype",
    of: (i) => frameOf(i)?.name,
    rest: "No archetype",
  },
  set: { name: "Set", of: setName, rest: "No set" },
  rarity: {
    name: "Rarity",
    of: (i) => i.rarity,
    order: rarities,
    rest: "Other",
  },
  tier: {
    name: "Gear tier",
    of: (i) => (i.gearTier ? "Tier " + i.gearTier : null),
    order: tiers,
    rest: "No tier",
  },
  tag: {
    name: "Tag",
    of: (i, tags) => tagOrder(tags[i.id])[0],
    order: ITEM_TAGS,
    rest: "Untagged",
  },
  none: { name: "Nothing", of: () => "", rest: "" },
};
export const weaponGroups = [
  "type",
  "element",
  "ammo",
  "frame",
  "rarity",
  "tier",
  "tag",
  "none",
];
export const armorGroups = [
  "class",
  "archetype",
  "set",
  "rarity",
  "tier",
  "tag",
  "none",
];
export const groupName = (id: string) => groupings[id].name;

// The star outranks every other tag, whichever came first. Every place that
// has room for one tag shows the first of these.
export const tagOrder = (tags: readonly ItemTag[] = []) =>
  ITEM_TAGS.filter((tag) => tags.includes(tag));

export type Group = { name: string; items: Item[] };
// Keeps the order of the items within each group.
export function groupItems(items: Item[], by: string, tags: ItemTagMap = {}) {
  const { of, order = [], rest } = groupings[by] ?? groupings.none;
  const groups = new Map<string, Item[]>();
  for (const i of items) {
    const name = of(i, tags) || rest;
    const group = groups.get(name);
    if (group) group.push(i);
    else groups.set(name, [i]);
  }
  const place = (name: string) => {
    if (name === rest) return Infinity;
    const at = order.indexOf(name);
    return at < 0 ? order.length : at;
  };
  return Array.from(groups, ([name, items]): Group => ({ name, items })).sort(
    (a, b) => {
      const [x, y] = [place(a.name), place(b.name)];
      return x === y ? a.name.localeCompare(b.name) : x - y;
    },
  );
}

type Value = string | number | null | undefined;
type Sorting = {
  name: string;
  // The first key that differs decides.
  by: ((i: Item, tags: ItemTagMap) => Value)[];
  // Most sorts start with the highest value.
  up?: boolean;
};
const at = (list: readonly string[], name?: string | null) => {
  const n = name ? list.indexOf(name) : -1;
  return n < 0 ? undefined : n;
};
const exotic = (i: Item) => (i.rarity === "Exotic" ? 1 : 0);
// Instance IDs grow over time, so the highest one is the newest.
const age = (i: Item) => i.id.padStart(24, "0");
const usual: Sorting["by"] = [exotic, (i) => i.gearTier, (i) => i.power];
const statPrefix = "stat:";
export const sorts: Record<string, Sorting> = {
  default: { name: "Rarity and tier", by: usual },
  newest: { name: "Newest", by: [age] },
  power: { name: "Power", by: [(i) => i.power] },
  name: { name: "Name", by: [(i) => i.name], up: true },
  type: {
    name: "Type",
    by: [(i) => (i.kind === "armor" ? i.className : i.family)],
    up: true,
  },
  element: {
    name: "Element",
    by: [(i) => at(elements, i.damageType.name)],
    up: true,
  },
  ammo: {
    name: "Ammo",
    by: [(i) => at(ammoTypes, i.inspector?.ammoType)],
    up: true,
  },
  tier: { name: "Gear tier", by: [(i) => i.gearTier] },
  masterwork: {
    name: "Masterwork first",
    by: [(i) => Number(i.state.masterworked)],
  },
  tag: {
    name: "Tagged first",
    by: [(i, tags) => at(ITEM_TAGS, tagOrder(tags[i.id])[0])],
    up: true,
  },
  total: {
    name: "Stat total",
    by: [(i) => (i.kind === "armor" ? i.statTotal : undefined)],
  },
  ...Object.fromEntries(
    order.map((n) => [
      statPrefix + STATS[n],
      {
        name: STATS[n],
        by: [
          (i: Item) =>
            i.kind === "armor"
              ? i.stats.find((s) => s.name === STATS[n])?.value
              : undefined,
        ],
      },
    ]),
  ),
};
// Armor has a few sorts of its own.
export const isArmorSort = (id: string) =>
  id === "total" || id.startsWith(statPrefix);

const words = new Intl.Collator();
const compare = (a: Value, b: Value) =>
  typeof a === "string" && typeof b === "string"
    ? words.compare(a, b)
    : Number(a) - Number(b);
// Ties fall back to the usual order, whichever way the sort runs. An item
// without a value is last both ways.
export function sortItems(
  items: Item[],
  sort: string,
  reverse = false,
  tags: ItemTagMap = {},
) {
  const { by, up = false } = sorts[sort] ?? sorts.default;
  const sign = up === reverse ? -1 : 1;
  const keyed = items.map((item) => ({
    item,
    keys: by.map((key) => key(item, tags) ?? undefined),
    ties: usual.map((key) => key(item, tags) ?? 0),
  }));
  keyed.sort((a, b) => {
    for (let n = 0; n < by.length; n++) {
      const [x, y] = [a.keys[n], b.keys[n]];
      if (x === y) continue;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      const d = compare(x, y);
      if (d) return d * sign;
    }
    for (let n = 0; n < usual.length; n++) {
      const d = Number(b.ties[n]) - Number(a.ties[n]);
      if (d) return d;
    }
    const [x, y] = [a.item, b.item];
    if (x.name !== y.name) return words.compare(x.name, y.name);
    const [m, n] = [age(x), age(y)];
    return m === n ? 0 : m < n ? 1 : -1;
  });
  return keyed.map((k) => k.item);
}

export const sizes = ["S", "M", "L"] as const;
export type View = {
  weapons: string;
  armor: string;
  sort: string;
  reverse: boolean;
  size: (typeof sizes)[number];
  // Vault groups folded away, from groupId.
  closed: string[];
};
export const viewKey = "d2bp:inventory:view";
export const defaultView: View = {
  weapons: "type",
  armor: "class",
  sort: "default",
  reverse: false,
  size: "M",
  closed: [],
};
export const groupId = (row: string, by: string, name: string) =>
  [row, by, name].join("|");
// Whatever is stored, the result is a view that works.
export function parseView(raw: string | null): View {
  let v: Partial<Record<keyof View, unknown>>;
  try {
    v = JSON.parse(raw || "{}") ?? {};
  } catch {
    v = {};
  }
  const one = <T extends string>(value: unknown, list: readonly T[], or: T) =>
    list.find((x) => x === value) ?? or;
  return {
    weapons: one(v.weapons, weaponGroups, defaultView.weapons),
    armor: one(v.armor, armorGroups, defaultView.armor),
    sort: one(v.sort, Object.keys(sorts), defaultView.sort),
    reverse: v.reverse === true,
    size: one(v.size, sizes, defaultView.size),
    closed: Array.isArray(v.closed)
      ? v.closed.filter((c) => typeof c === "string").slice(0, 400)
      : [],
  };
}
