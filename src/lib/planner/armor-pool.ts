import type { SolverItem } from "./solver-input";
import { indexItemCopies } from "../destiny/item-copies";
import {
  SLOTS,
  STATS,
  armorProjection,
  unverifiedStat,
  planningIssue,
  reportedStat,
  requiredStats,
  type Item,
} from "./model";
import type { Match, Request, SolverRequest } from "./search";

export type CollectionDefinition = Pick<
  Item,
  "itemHash" | "classType" | "slotName" | "name" | "rarity" | "icon"
> & { collectibleHash: number };
export type CollectionRoll = CollectionDefinition & { stats: number[] };
export type CollectionSource = {
  characterId: string;
  classType: number;
  manifestVersion: string;
  rolls: CollectionRoll[];
};

export const collectionKey = (roll: CollectionRoll) =>
  "collection:" + roll.itemHash;
const hash = (n: number) => Number.isInteger(n) && n > 0 && n <= 0xffffffff;

// Collections previews never enter the owned inventory, satisfy an instance
// pin or supply unreported sockets, upgrades, set bonuses or energy.
export function collectionError({
  collections: source,
  character,
  cls,
  manifestVersion,
  items,
}: SolverRequest) {
  if (source === undefined) return;
  if (
    !source ||
    !character ||
    character !== source.characterId ||
    !manifestVersion ||
    source.manifestVersion !== manifestVersion ||
    source.classType !== cls ||
    (cls !== 0 && cls !== 1 && cls !== 2) ||
    !Array.isArray(source.rolls)
  )
    return "Refresh Collections for this Guardian before optimizing.";
  const seen = new Set(items.map((i) => i.id));
  for (const r of source.rolls) {
    if (
      !r ||
      !hash(r.itemHash) ||
      !hash(r.collectibleHash) ||
      !SLOTS.includes(r.slotName) ||
      (r.classType !== cls && r.classType !== 3) ||
      !r.rarity ||
      !r.name ||
      !Array.isArray(r.stats) ||
      r.stats.length !== STATS.length ||
      STATS.some(
        (_, i) =>
          !Number.isSafeInteger(r.stats[i]) ||
          r.stats[i] < 0 ||
          r.stats[i] > 200,
      ) ||
      seen.has(collectionKey(r))
    )
      return "Check for missing or duplicate Collections readings.";
    seen.add(collectionKey(r));
  }
}

type Reason =
  | "identity"
  | "postmaster"
  | "class"
  | "unavailable"
  | "excluded"
  | "filtered"
  | "stats"
  | "pin"
  | "exotic";
type Origin =
  | "equipped"
  | "carried"
  | "vault"
  | "otherGuardian"
  | "postmaster"
  | "collections";
export type ArmorCandidate<T extends SolverItem = Item> = {
  id: string;
  source: Origin;
  reason?: Reason;
  restriction?: string;
  missingStats?: string[];
} & (
  | { item: T; roll?: undefined }
  | { item: CollectionRoll; roll: CollectionRoll }
);

// The UI can explain every omission with the very same filters as the worker.
// Inspect the complete pool before narrowing to a pin or required Exotic.
export function armorPool(request: Request) {
  return searchPool(request);
}

export function searchPool<T extends SolverItem>(request: Request<T>) {
  const { items, draft, character, cls, excluded } = request;
  const copies = character ? indexItemCopies(items) : null;
  const required = requiredStats(draft);
  const blocked = new Set(excluded),
    skipped = new Set(draft.excluded);
  const rows: ArmorCandidate<T>[] = [];
  for (const item of items) {
    if (item.kind !== "armor") continue;
    const { id, location } = item;
    const source =
      location === "vault" || location === "postmaster"
        ? location
        : item.characterId !== character
          ? "otherGuardian"
          : item.isEquipped
            ? "equipped"
            : "carried";
    let reason: Reason | undefined;
    if (
      copies &&
      (id === "0" || id !== item.itemInstanceId || copies.get(id) !== item)
    )
      reason = "identity";
    else if (location === "postmaster") reason = "postmaster";
    else if (item.classType !== cls && item.classType !== 3) reason = "class";
    else if (skipped.has(id)) reason = "excluded";
    else if (blocked.has(id)) reason = "filtered";
    else if (
      character &&
      required.some((i) => reportedStat(item, i) === null)
    ) {
      const missingStats = required
        .filter((i) => reportedStat(item, i) === null)
        .map((i) => STATS[i]);
      rows.push({ id, item, source, reason: "stats", missingStats });
      continue;
    } else {
      const restriction = SLOTS.includes(item.slotName)
        ? planningIssue(item, cls, character)
        : "Unknown armor slot";
      if (restriction) {
        rows.push({ id, item, source, reason: "unavailable", restriction });
        continue;
      }
    }
    rows.push({ id, item, source, reason });
  }
  const error = collectionError(request);
  if (!error)
    for (const roll of request.collections?.rolls ?? []) {
      rows.push({
        id: collectionKey(roll),
        item: roll,
        source: "collections",
        roll,
      });
    }
  const exotics = new Map<
    number,
    Pick<CollectionDefinition, "name" | "slotName" | "itemHash" | "icon"> & {
      owned: number;
      collections: boolean;
    }
  >();
  for (const { item, reason, roll } of rows) {
    if (reason || item.rarity !== "Exotic") continue;
    const { itemHash, name, slotName, icon } = item;
    const entry = exotics.get(itemHash) ?? {
      name: name ?? "",
      itemHash,
      slotName,
      icon: icon ?? null,
      owned: 0,
      collections: false,
    };
    if (roll) entry.collections = true;
    else entry.owned++;
    exotics.set(itemHash, entry);
  }
  const finish = (error?: string) => ({
    rows,
    exotics: [...exotics.values()],
    error,
  });
  if (error) return finish(error);
  const pins = rows.filter(
    (r) =>
      !r.roll &&
      draft.pins.includes(r.id) &&
      (!r.reason || r.reason === "stats"),
  );
  if (
    pins.length !== draft.pins.length ||
    new Set(draft.pins).size !== draft.pins.length
  )
    return finish(
      "A pinned item is missing, unverified or excluded. Check your inventory, pins and Slop tags.",
    );
  if (new Set(pins.map((p) => p.item.slotName)).size !== pins.length)
    return finish("Two pieces are pinned to the same slot.");
  if (pins.filter((p) => p.item.rarity === "Exotic").length > 1)
    return finish("Only one Exotic armor piece can be equipped.");
  for (const pin of pins)
    if (pin.missingStats)
      return finish(
        "Refresh inventory to verify " +
          pin.missingStats.join(", ") +
          " on the pinned " +
          pin.item.slotName +
          ".",
      );
  const requiredExotic =
    draft.exoticHash === undefined ? undefined : exotics.get(draft.exoticHash);
  if (draft.exoticHash !== undefined && !requiredExotic)
    return finish(
      "No verified copy of the required Exotic. Check exclusions, inventory and Collections.",
    );
  for (const row of rows) {
    if (row.reason) continue;
    const { item } = row;
    const pin = pins.find((p) => p.item.slotName === item.slotName);
    if (pin && pin.id !== row.id) row.reason = "pin";
    else if (
      requiredExotic &&
      (item.slotName === requiredExotic.slotName
        ? item.rarity !== "Exotic" || item.itemHash !== requiredExotic.itemHash
        : item.rarity === "Exotic")
    ) {
      if (pin)
        return finish("A pinned item conflicts with the required Exotic.");
      row.reason = "exotic";
    }
  }
  return finish();
}

// Resolve against the exact submitted snapshot, before calling owned-only
// helpers. A "Without" trial can intentionally replace a pin. It must still
// identify each copy and every planned acquisition unambiguously.
export function resolveArmorMatch(
  request: Request,
  match: Match,
  baseline: Parameters<typeof armorProjection>[0],
) {
  const pool = armorPool({ ...request, draft: { ...request.draft, pins: [] } });
  if (pool.error || match.ids.length !== SLOTS.length) return null;
  const chosen = pool.rows.filter(
    (row) => !row.reason && match.ids.includes(row.id),
  );
  if (
    chosen.length !== SLOTS.length ||
    SLOTS.some((s) => !chosen.some((c) => c.item.slotName === s))
  )
    return null;
  chosen.sort(
    (a, b) => SLOTS.indexOf(a.item.slotName) - SLOTS.indexOf(b.item.slotName),
  );
  const rolls = chosen.flatMap((c) => (c.roll ? [c.roll] : []));
  if (
    rolls.length !== (match.collectionRolls?.length ?? 0) ||
    rolls.some(
      (roll) =>
        !match.collectionRolls?.some(
          (old) =>
            old.itemHash === roll.itemHash &&
            old.collectibleHash === roll.collectibleHash &&
            old.slotName === roll.slotName &&
            roll.stats.every((n, i) => n === old.stats[i]),
        ),
    )
  )
    return null;
  const owned = chosen.flatMap((c) => (c.roll ? [] : [c.item]));
  const projection = armorProjection(baseline, owned);
  // A verified preview has all six readings. Only fill its own missing
  // slot in the evidence, never repair the original Guardian baseline.
  for (const row of projection.rows)
    row.unverifiedDraftSlots = row.unverifiedDraftSlots.filter(
      (slot) => !rolls.some((r) => r.slotName === slot),
    );
  projection.complete = projection.rows.every((row) => !unverifiedStat(row));
  return { chosen, owned, projection, requiresAcquisition: rolls.length > 0 };
}
