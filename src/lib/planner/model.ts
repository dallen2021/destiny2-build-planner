import { validRoll } from "./gear";
import type {
  CharacterSummary,
  NormalizedDestinyItem,
  NormalizedPlug,
} from "../destiny/inventory";

export type Item = NormalizedDestinyItem;
export const STATS = [
  "Weapons",
  "Health",
  "Class",
  "Grenade",
  "Super",
  "Melee",
] as const;
export const SLOTS = ["Helmet", "Gauntlets", "Chest", "Legs", "Class Item"];
export const WEAPONS = ["Kinetic Weapons", "Energy Weapons", "Power Weapons"];
export type Mod = { index: number; hash: number };
export type Draft = {
  name: string;
  selected: Record<string, string>;
  pins: string[];
  excluded: string[];
  targets: number[];
  priority: number;
  ranking?: "stat" | "edits" | "energy";
  sets: Record<string, number>;
  allowMods: boolean;
  mods: Record<string, Mod[]>;
};
export type LibraryEntry = {
  id: string;
  character: string;
  draft: Draft;
  saved: string;
  names: Record<string, string>;
  hashes: Record<string, number>;
  version: string;
  rules: number;
  subclass?: string;
};

export function baseDraft(
  items: Item[],
  character: CharacterSummary,
  sample = false,
): Draft {
  const gear = items.filter(
    (i) => i.isEquipped && i.characterId === character.id,
  );
  const subclass = gear.find((i) => i.bucketHash === 3284755031);
  return {
    name: sample
      ? ({
          Hunter: "Solar Gunslinger",
          Titan: "Arc Striker",
          Warlock: "Solar Dawnblade",
        }[character.className] ?? "New build")
      : (subclass?.name ?? character.className) + " build",
    selected: Object.fromEntries(
      gear
        .filter((i) => i.kind === "armor" || i.kind === "weapon")
        .map((i) => [i.slotName, i.id]),
    ),
    pins: [],
    excluded: [],
    targets: sample ? [80, 90, 0, 90, 0, 0] : STATS.map(() => 0),
    priority: 3,
    sets: {},
    allowMods: false,
    mods: {},
  };
}

export function eligible(item: Item, cls: number | null) {
  return (
    !!item.itemInstanceId &&
    item.location !== "postmaster" &&
    (item.classType === cls ||
      item.classType === 3 ||
      (item.kind === "weapon" && item.classType == null)) &&
    (item.state.canEquip || item.isEquipped) &&
    (item.kind === "weapon" ||
      (item.kind === "armor" &&
        item.stats.some((s) => STATS.some((n) => n === s.name))))
  );
}

export function swapIssue(
  item: Item,
  selected: Item[],
  cls: number | null,
  draft: Draft,
) {
  if (!eligible(item, cls)) return "Unavailable for this character";
  if (
    selected.some(
      (i) =>
        i.id !== item.id &&
        i.slotName === item.slotName &&
        draft.pins.includes(i.id),
    )
  )
    return "Unpin this slot first";
  if (
    item.rarity === "Exotic" &&
    selected.some(
      (i) =>
        i.kind === item.kind &&
        i.rarity === "Exotic" &&
        i.slotName !== item.slotName,
    )
  ) {
    return (
      "Replace your other Exotic " +
      (item.kind === "weapon" ? "weapon" : "armor") +
      " first"
    );
  }
  return null;
}

export function values(item: Pick<Item, "stats">) {
  return STATS.map(
    (name) => item.stats.find((s) => s.name === name)?.value ?? 0,
  );
}
export function plus(a: number[], b: number[]) {
  return a.map((n, i) => n + b[i]);
}
export function adjustment(character: CharacterSummary, equipped: Item[]) {
  const subtotal = equipped
    .filter((i) => i.kind === "armor")
    .reduce(
      (a, i) => plus(a, values(i)),
      STATS.map(() => 0),
    );
  return STATS.map((s, i) => {
    const total = character.stats.find((v) => v.name === s)?.value;
    return total == null ? 0 : total - subtotal[i];
  });
}

export type Option = { stats: number[]; mods: Mod[]; free: number | null };
const tuning = "core.gear_systems.armor_tiering.plugs.tuning.mods";
function cost(plug: NormalizedPlug) {
  return plug.cost ?? (plug.category === tuning ? 0 : undefined);
}

// Enumerate only the changes supported by this instance. Fixed combat mods,
// masterwork and the active stat plug are already included in ItemStats.
export function options(item: Item, allowMods: boolean): Option[] {
  const energy = item.inspector?.energy;
  let variants: Option[] = [
    {
      stats: values(item),
      mods: [],
      free: energy ? energy.capacity - energy.used : null,
    },
  ];
  if (!allowMods || !energy) return variants;
  for (const s of item.sockets) {
    const paid = cost(s);
    if (
      !s.isEnabled ||
      !s.isVisible ||
      paid == null ||
      ![tuning, "enhancements.v2_general"].includes(s.category ?? "")
    )
      continue;
    if (!s.changes && !s.name.startsWith("Empty ")) continue;
    const expanded = variants.slice();
    for (const plug of s.reusablePlugs) {
      const required = cost(plug);
      if (
        !plug.canInsert ||
        !plug.isEnabled ||
        plug.category !== s.category ||
        required == null ||
        plug.plugHash === s.plugHash ||
        !plug.changes
      )
        continue;
      for (const v of variants) {
        const free = v.free! + paid - required;
        if (free < 0) continue;
        const stats = v.stats.map(
          (n, i) =>
            n - (s.changes?.[STATS[i]] ?? 0) + (plug.changes?.[STATS[i]] ?? 0),
        );
        if (stats.some((n) => n < 0)) continue;
        expanded.push({
          stats,
          free,
          mods: [...v.mods, { index: s.index, hash: plug.plugHash }],
        });
      }
    }
    variants = expanded;
  }
  return variants;
}
export function selectedOption(item: Item, mods: Mod[] = []) {
  if (item.kind === "weapon")
    return validRoll(item, mods)
      ? { stats: values(item), free: null, mods }
      : undefined;
  const choices = options(item, mods.length > 0);
  return choices.find(
    (v) =>
      v.mods.length === mods.length &&
      v.mods.every((m) =>
        mods.some((n) => m.index === n.index && m.hash === n.hash),
      ),
  );
}
export function modLabel(item: Item, m: Mod) {
  return (
    item.sockets
      .find((s) => s.index === m.index)
      ?.reusablePlugs.find((p) => p.plugHash === m.hash)?.name ??
    "Unavailable mod"
  );
}
export function setName(item: Item) {
  return item.inspector?.setBonus?.name ?? "";
}
export function bonuses(items: Item[]) {
  const names = Array.from(new Set(items.map(setName).filter(Boolean)));
  return names.map((name) => {
    const pieces = items.filter((i) => setName(i) === name);
    return {
      name,
      count: pieces.length,
      perks: pieces[0].inspector!.setBonus!.perks,
    };
  });
}
export function totals(items: Item[], draft: Draft, offset: number[]) {
  return items
    .filter((i) => i.kind === "armor")
    .reduce(
      (t, i) =>
        plus(t, selectedOption(i, draft.mods[i.id])?.stats ?? values(i)),
      offset,
    );
}
export function deficits(stats: number[], targets: number[]) {
  return STATS.flatMap((s, i) =>
    stats[i] < targets[i] ? [s + " −" + (targets[i] - stats[i])] : [],
  );
}
export function applyItem(draft: Draft, item: Item): Draft {
  const mods = { ...draft.mods };
  delete mods[draft.selected[item.slotName]];
  return {
    ...draft,
    mods,
    selected: { ...draft.selected, [item.slotName]: item.id },
  };
}
