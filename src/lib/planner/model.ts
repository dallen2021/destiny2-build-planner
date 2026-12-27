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

function completeStats(item: Item) {
  return STATS.every((name) => {
    const rows = item.stats.filter((stat) => stat.name === name);
    return rows.length === 1 && Number.isFinite(rows[0].value);
  });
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
const general = "enhancements.v2_general";
// The empty entry in Bungie's general stat plug set has no energyCost block.
function emptyStatSocket(plug: NormalizedPlug) {
  return plug.category === general && plug.plugHash === 1980618587;
}
function cost(plug: NormalizedPlug) {
  const value =
    plug.cost ??
    (plug.category === tuning || emptyStatSocket(plug) ? 0 : undefined);
  return value != null && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}
function hasContribution(plug: NormalizedPlug) {
  return (
    emptyStatSocket(plug) || STATS.some((name) => plug.changes?.[name] != null)
  );
}

// Enumerate only the changes supported by this instance. Fixed combat mods,
// masterwork and the active stat plug are already included in ItemStats.
export function options(item: Item, allowMods: boolean): Option[] {
  return armorOptions(item, allowMods);
}

// An inspector or restored build asks for just one assignment. The solver
// enumerates all assignments using the same plug and energy checks.
function armorOptions(
  item: Item,
  allowMods: boolean,
  requested?: Mod[],
): Option[] {
  const energy = item.inspector?.energy;
  const known =
    energy &&
    Number.isInteger(energy.capacity) &&
    energy.capacity > 0 &&
    Number.isInteger(energy.used) &&
    energy.used >= 0 &&
    energy.used <= energy.capacity;
  let variants: Option[] = [
    {
      stats: values(item),
      mods: [],
      free: known ? energy.capacity - energy.used : null,
    },
  ];
  if (!allowMods || !known || !completeStats(item)) return variants;
  for (const s of item.sockets) {
    const wanted = requested?.find((m) => m.index === s.index);
    if (requested && !wanted) continue;
    const paid = cost(s);
    if (
      !s.isEnabled ||
      !s.isVisible ||
      paid == null ||
      ![tuning, general].includes(s.category ?? "") ||
      !hasContribution(s)
    )
      continue;
    const expanded = wanted ? [] : variants.slice();
    for (const plug of s.reusablePlugs) {
      if (wanted && wanted.hash !== plug.plugHash) continue;
      const required = cost(plug);
      if (
        !plug.canInsert ||
        !plug.isEnabled ||
        !plug.isVisible ||
        plug.index !== s.index ||
        plug.category !== s.category ||
        required == null ||
        plug.plugHash === s.plugHash ||
        !hasContribution(plug)
      )
        continue;
      for (const v of variants) {
        const free = v.free! + paid - required;
        const stats = v.stats.map(
          (n, i) =>
            n - (s.changes?.[STATS[i]] ?? 0) + (plug.changes?.[STATS[i]] ?? 0),
        );
        expanded.push({
          stats,
          free,
          mods: [...v.mods, { index: s.index, hash: plug.plugHash }],
        });
      }
    }
    variants = expanded;
  }
  // A later replacement may refund energy or offset a signed tuning change.
  // Validate the simultaneous result, independent of socket traversal order.
  return variants.filter(
    (v) =>
      !v.mods.length ||
      (v.free != null &&
        v.free >= 0 &&
        v.free <= energy.capacity &&
        v.stats.every((n) => Number.isFinite(n) && n >= 0)),
  );
}
export function selectedOption(item: Item, mods: Mod[] = []) {
  if (item.kind === "weapon")
    return validRoll(item, mods)
      ? { stats: values(item), free: null, mods }
      : undefined;
  if (new Set(mods.map((m) => m.index)).size !== mods.length) return undefined;
  return armorOptions(item, mods.length > 0, mods).find(
    (v) => v.mods.length === mods.length,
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
    const count = new Set(pieces.map((piece) => piece.slotName)).size;
    return {
      name,
      count,
      // Bungie's active flags describe equipped gear, not a trial set.
      perks: pieces[0].inspector!.setBonus!.perks.map((perk): typeof perk => ({
        ...perk,
        active: count >= perk.requiredCount,
      })),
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
