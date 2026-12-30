import type { SolverItem, SolverPlug } from "./solver-input";
import { validRoll } from "./roll-validation";
import type {
  CharacterSummary,
  NormalizedDestinyItem,
} from "../destiny/inventory";

export type Item = NormalizedDestinyItem;
// Keep the worker independent of item metadata and weapon display curves.
export const armorHashes = [
  2996146975, 392767087, 1943323491, 1735777505, 144602215, 4244567218,
] as const;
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
  /** Optional per-stat ranks. 1 is highest, 0 is unranked. */
  priorities?: number[];
  /** Require one copy of this Exotic armor definition. */
  exoticHash?: number;
  ranking?: "stat" | "edits" | "energy";
  sets: Record<string, number>;
  allowMods: boolean;
  mods: Record<string, Mod[]>;
  // Preserve future/unsupported versions when editing another saved build.
  // Use readAbilityDraft and withAbilityDraft at the boundary.
  abilities?: unknown;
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

// A missing row isn't an observed zero. Keep that distinction until we know
// whether the caller needs a verified adjustment or just the known points.
function normalizedStat(item: Pick<SolverItem, "stats">, index: number) {
  const name = STATS[index];
  const hash = armorHashes[index];
  let row: SolverItem["stats"][number] | null = null;
  for (const stat of item.stats) {
    if (stat.hash !== hash && stat.name !== name) continue;
    if (
      row !== null ||
      stat.name !== name ||
      (stat.hash !== hash && armorHashes.some((h) => h === stat.hash)) ||
      // Bungie reports both character and item stats as signed int32.
      !Number.isInteger(stat.value) ||
      stat.value < -0x80000000 ||
      stat.value > 0x7fffffff
    )
      return null;
    row = stat;
  }
  return row;
}

// The summary ranker supports legacy stats identified by normalized name.
// Inferring a residual or simulating plugs also needs the exact stat hash.
export function reportedStat(item: Pick<SolverItem, "stats">, index: number) {
  const row = normalizedStat(item, index);
  return row?.hash === armorHashes[index] ? row.value : null;
}

function completeStats(item: SolverItem) {
  return STATS.every((_, index) => reportedStat(item, index) !== null);
}

// The same copy can be usable locally and permanently bound to its owner.
// Being equipped or short on space is temporary. This is for planning only.
export function reachableForPlan(item: SolverItem, character?: string) {
  if (
    item.location !== "vault" &&
    (!character || item.characterId === character)
  )
    return true;
  const { canTransfer, transferStatus } = item.state;
  return (
    canTransfer ||
    transferStatus === 4 ||
    (transferStatus === 1 && item.isEquipped && item.location === "equipped")
  );
}

// EquipFailureReason.ItemWrapped (formerly ItemNotOnCharacter) can
// conflict with the item component in the Vault. Resolve only this bit,
// only on a confirmed non-wrapper. Validate before bitwise conversion.
export function planningEquipFlags(item: SolverItem) {
  const flags = item.state.cannotEquipReason ?? 0;
  if (!Number.isInteger(flags) || flags < 0 || flags > 255) return null;
  return item.location === "vault" &&
    item.characterId === null &&
    !item.isEquipped &&
    item.state.isWrapper === false
    ? flags & ~16
    : flags;
}

// Vault instances have no Guardian context (Bungie-net/api#674). Use
// the proposed wearer and loadout without changing live equip eligibility.
function gearRestriction(item: SolverItem, character?: string) {
  const { state } = item;
  if (!reachableForPlan(item, character))
    return item.location === "vault"
      ? "Cannot transfer out of the Vault"
      : "Cannot transfer from another Guardian";
  if (item.isEquipped && (!character || item.characterId === character))
    return null;
  if (state.isWrapper) return "Unwrap this item first";
  if (state.notEquippable)
    return "Not wearable according to the item definition";
  if (state.missingEquipUnlock) return "Missing an equip unlock";
  const vault = item.location === "vault" && item.characterId === null;
  if (state.canEquip) return null;

  // Destiny.EquipFailureReason is a bit mask. Don't drop a hard restriction
  // when it arrives alongside a replaceable Exotic or current activity.
  const flags = planningEquipFlags(item);
  if (flags === null) return "Unrecognized equip restriction";
  if (flags & 64) return "Blocked by Bungie";
  if (flags & 1) return "Bungie marks this item as non-equippable";
  if (flags & 16)
    return vault
      ? "Bungie reported a wrapping restriction without item confirmation"
      : "Bungie reported a wrapping restriction";
  if (flags & 32) return "Item still loading. Refresh inventory";
  if (flags & 4) return "Equip unlock requirement not met";
  if (flags & 8) return "Level requirement not met";
  if (flags & 2 && item.rarity !== "Exotic")
    return "Unique equipment restriction";
  // The solver and draft enforce the one-Exotic limit. A Vault copy with
  // no blocker or only a current-activity restriction (128) can be planned.
  if (vault || flags === 2) return null;
  return flags & 128
    ? "Current activity restricts this item"
    : "Bungie did not confirm equip eligibility";
}

export function planningIssue(
  item: SolverItem,
  cls: number | null,
  character?: string,
) {
  if (
    !item.itemInstanceId ||
    item.itemInstanceId === "0" ||
    item.id !== item.itemInstanceId
  )
    return "Missing item instance";
  if (item.location === "account" || item.location === "catalog")
    return "Not owned gear";
  if (item.location === "postmaster") return "In the Postmaster";
  if (
    item.classType !== cls &&
    item.classType !== 3 &&
    !(item.kind === "weapon" && item.classType == null)
  )
    return "For another class";
  if (item.kind === "weapon") return gearRestriction(item, character);
  if (item.kind !== "armor") return "Not gear";
  if (!STATS.some((_, index) => normalizedStat(item, index) !== null))
    return "No armor stat readings";
  return gearRestriction(item, character);
}

export function eligible(item: Item, cls: number | null, character?: string) {
  return planningIssue(item, cls, character) === null;
}

export function swapIssue(
  item: Item,
  selected: Item[],
  cls: number | null,
  draft: Draft,
  character?: string,
) {
  if (!eligible(item, cls, character)) return "Unavailable for this character";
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

export function values(item: Pick<SolverItem, "stats">) {
  return STATS.map((_, index) => normalizedStat(item, index)?.value ?? 0);
}
export function plus(a: number[], b: number[]) {
  return a.map((n, i) => n + b[i]);
}

// Both equipped and preview totals require one unambiguous copy per slot.
// Don't choose arbitrarily between conflicting sightings during a refresh.
function armorBySlot<T extends SolverItem>(items: T[]) {
  const armor = items.filter((item) => item.kind === "armor");
  return SLOTS.map((slot) => {
    const matches = armor.filter((item) => item.slotName === slot);
    if (matches.length !== 1) return;
    const [piece] = matches;
    if (!piece.id || piece.id !== piece.itemInstanceId) return;
    if (
      armor.some(
        (other) =>
          other !== piece &&
          (other.id === piece.id || other.itemInstanceId === piece.id),
      )
    )
      return;
    return piece;
  });
}

export function equippedArmorStats(
  characterId: string,
  cls: number | null,
  items: SolverItem[],
) {
  const equipped = armorBySlot(
    items.filter((item) => item.isEquipped && item.characterId === characterId),
  ).map((item) =>
    item &&
    item.location === "equipped" &&
    item.id !== "0" &&
    (item.classType === cls || item.classType === 3)
      ? item
      : undefined,
  );
  return STATS.map((name, index) => {
    const unverifiedSlots: string[] = [];
    let subtotal = 0;
    for (const [slot, item] of equipped.entries()) {
      const value = item ? reportedStat(item, index) : null;
      if (value === null) unverifiedSlots.push(SLOTS[slot]);
      else subtotal += value;
    }
    return {
      name,
      armor: unverifiedSlots.length ? null : subtotal,
      unverifiedSlots,
    };
  });
}

// Character stats include the equipped pieces. Subtracting a partial set
// would carry a missing piece's points into every replacement and search.
export function armorBaseline(
  character: Pick<CharacterSummary, "id" | "classType" | "stats">,
  items: SolverItem[],
) {
  const rows = equippedArmorStats(character.id, character.classType, items).map(
    (row, index) => {
      const reported = reportedStat(character, index);
      const adjustment =
        row.armor === null || reported === null ? null : reported - row.armor;
      return { ...row, reported, adjustment };
    },
  );
  return {
    rows,
    complete: rows.every((row) => row.adjustment !== null),
    offset: rows.map((row) => row.adjustment ?? 0),
  };
}

export type ArmorEvidence = ReturnType<typeof armorBaseline>["rows"][number] & {
  unverifiedDraftSlots?: string[];
};

export function unverifiedStat(row: ArmorEvidence) {
  return row.adjustment === null || !!row.unverifiedDraftSlots?.length;
}

// Attach evidence to the exact set used for totals. A valid character offset
// still belongs in the estimate, even when a replacement lacks a reading.
// Search eligibility uses the original baseline so it can try other pieces.
export function armorProjection(
  baseline: ReturnType<typeof armorBaseline>,
  pieces: Item[],
) {
  const armor = armorBySlot(pieces);
  const rows = baseline.rows.map((row, i) => ({
    ...row,
    unverifiedDraftSlots: SLOTS.filter((_, j) => {
      const piece = armor[j];
      return !piece || reportedStat(piece, i) === null;
    }),
  }));
  return {
    ...baseline,
    rows,
    complete: rows.every((row) => !unverifiedStat(row)),
  };
}

export function adjustment(character: CharacterSummary, equipped: Item[]) {
  return armorBaseline(character, equipped).offset;
}

export type ArmorGoals = Pick<Draft, "targets" | "priority" | "priorities">;

export function priorityIndices({ priority, priorities }: ArmorGoals) {
  return priorities?.some(Boolean)
    ? STATS.flatMap((_, i) => (priorities[i] > 0 ? [i] : []))
    : [priority];
}

export function requiredStats(goals: ArmorGoals) {
  const ranks = priorityIndices(goals);
  return STATS.flatMap((_, i) =>
    goals.targets[i] > 0 || ranks.includes(i) ? [i] : [],
  );
}

// Call before reducing the character sheet to a numeric worker offset. The
// priority can be unknown even when every requested minimum is verifiable.
export function armorGoalStatus(
  { rows }: ReturnType<typeof armorBaseline>,
  goals: ArmorGoals,
) {
  const { targets } = goals;
  const unverifiedTargets = rows
    .filter((row, i) => targets[i] > 0 && unverifiedStat(row))
    .map((row) => row.name);
  const unverifiedPriorities = priorityIndices(goals)
    .filter((i) => unverifiedStat(rows[i]))
    .map((i) => rows[i].name);
  const unverifiedPriority = unverifiedPriorities[0] ?? null;
  const canVerifyTargets = unverifiedTargets.length === 0;
  return {
    canVerifyTargets,
    canOptimize: canVerifyTargets && unverifiedPriority === null,
    unverifiedTargets,
    unverifiedPriority,
    ...(goals.priorities?.some(Boolean) ? { unverifiedPriorities } : {}),
  };
}

export type Option = { stats: number[]; mods: Mod[]; free: number | null };
const tuning = "core.gear_systems.armor_tiering.plugs.tuning.mods";
const general = "enhancements.v2_general";
export function isStatSocket(s: Pick<SolverPlug, "category">) {
  return s.category === tuning || s.category === general;
}
// Only the reviewed empty plugs have a known zero contribution.
function emptyStatSocket(plug: SolverPlug) {
  return (
    (plug.category === general && plug.plugHash === 1980618587) ||
    (plug.category === tuning && plug.plugHash === 2121121504)
  );
}
function cost(plug: SolverPlug) {
  const value =
    plug.cost ??
    (plug.category === tuning || emptyStatSocket(plug) ? 0 : undefined);
  return value != null && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}
function hasContribution(plug: SolverPlug) {
  return (
    emptyStatSocket(plug) || STATS.some((name) => plug.changes?.[name] != null)
  );
}

// Enumerate only the changes supported by this instance. Fixed combat mods,
// masterwork and the active stat plug are already included in ItemStats.
export function options(item: SolverItem, allowMods: boolean): Option[] {
  return armorOptions(item, allowMods);
}

// An inspector or restored build asks for just one assignment. The solver
// enumerates all assignments using the same plug and energy checks.
function armorOptions(
  item: SolverItem,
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
      !isStatSocket(s) ||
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
export function setName(item: SolverItem) {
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
  return armorBySlot(items)
    .filter((i) => i !== undefined)
    .reduce(
      (t, i) =>
        plus(t, selectedOption(i, draft.mods[i.id])?.stats ?? values(i)),
      offset,
    );
}
export function deficits(stats: number[], targets: number[]) {
  return STATS.flatMap((s, i) =>
    targets[i] > 0 && stats[i] < targets[i]
      ? [s + " −" + (targets[i] - stats[i])]
      : [],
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
