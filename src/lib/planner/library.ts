import type { DestinyInventoryApiPayload } from "../destiny/inventory";
import type { LibraryEntry, Draft, Item } from "./model";
import { eligible, selectedOption, SLOTS, WEAPONS } from "./model";
import {
  checkReferences,
  referenceIds,
  validItemHash,
} from "./library-records";

export { loadLibrary } from "./library-records";

export function sameDraft(a: Draft, b: Draft) {
  const canonical = (d: Draft) => {
    // Editing independent sockets in a different order has no effect.
    // Target indices, on the other hand, identify particular stats.
    const normalized = {
      ...d,
      ranking: d.ranking ?? "stat",
      pins: [...d.pins].sort(),
      excluded: [...d.excluded].sort(),
      sets: Object.fromEntries(
        Object.entries(d.sets).filter(([, n]) => n !== 0),
      ),
      mods: Object.fromEntries(
        Object.entries(d.mods)
          .filter(([, mods]) => mods.length)
          .map(([id, mods]) => [
            id,
            [...mods].sort((x, y) => x.index - y.index),
          ]),
      ),
    };
    return JSON.stringify(normalized, (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
    );
  };
  return canonical(a) === canonical(b);
}

// A refresh can leave IDs in the draft that no longer resolve in inventory.
// Keep the user's selections intact. Only supply metadata for verified copies.
function snapshotReferences(draft: Draft, items: Item[], character: string) {
  const { gear } = resolveGear(draft, { items }, character);
  return {
    names: Object.fromEntries(gear.map((i) => [i.id, i.name])),
    hashes: Object.fromEntries(gear.map((i) => [i.id, i.itemHash])),
  };
}

// Pass the existing entry only for an update. New builds can omit weapon slots.
export function checkBuildSave(
  draft: Draft,
  selected: Item[],
  character: string,
  previous?: LibraryEntry,
) {
  return checkReferences(
    { draft, ...snapshotReferences(draft, selected, character) },
    previous,
  );
}

export function snapshot(
  id: string,
  draft: Draft,
  selected: Item[],
  character: string,
  version: string,
  subclass?: string,
): LibraryEntry {
  return {
    id,
    character,
    draft: structuredClone(draft),
    saved: new Date().toISOString(),
    version,
    rules: 1,
    subclass,
    ...snapshotReferences(draft, selected, character),
  };
}
// v1 sample instances used local numeric aliases. Never rewrite an account plug.
const oldModIds = [
  [1703647492, 2532323436, 1237786518, 4021790309, 350061697, 2639422088],
  [4183296050, 1180408010, 4204488676, 1435557120, 2724608735, 4287799666],
];
export type Inventory = Pick<DestinyInventoryApiPayload, "items" | "partial"> &
  Partial<
    Pick<
      DestinyInventoryApiPayload,
      "characters" | "manifestMissingDefinitionCount"
    >
  >;

export type RestorationIssue = {
  slot: string;
  id: string;
  name: string;
  reason:
    | "pending"
    | "missing"
    | "identity"
    | "ambiguous"
    | "guardian"
    | "postmaster"
    | "unusable"
    | "mods"
    | "exotic";
};

// Normalize even an absent sample copy. It may return on the next refresh
// without the user opening the build a second time.
function plannedMods(draft: Draft) {
  const mods = { ...draft.mods };
  for (const [id, choices] of Object.entries(mods)) {
    if (!id.startsWith("sample-")) continue;
    mods[id] = choices.map((m) => {
      const n = m.hash - 1000;
      const hash =
        oldModIds[n % 20 === 5 ? 0 : n % 20 === 10 ? 1 : -1]?.[
          Math.floor(n / 20)
        ];
      return hash ? { ...m, hash } : m;
    });
  }
  return mods;
}

// Snapshot creation, restoration and subsequent refreshes use the same
// evidence. Only verified, usable gear contributes to the active selection.
function resolveGear(
  draft: Draft,
  inventory: Inventory,
  character: string,
  entry?: LibraryEntry,
) {
  const { items, characters } = inventory;
  const partial =
    inventory.partial || (inventory.manifestMissingDefinitionCount ?? 0) > 0;
  const guardian = characters?.find((c) => c.id === character);
  const issues: RestorationIssue[] = [];
  const selected = { ...draft.selected };
  const { repeated } = referenceIds(selected);
  const planned = plannedMods(draft);
  const mods = { ...planned };
  const copies = new Map<string, Item | null>();
  const classes = new Set<Item["classType"]>();
  for (const item of items) {
    // Never choose between conflicting sightings of one instance.
    copies.set(item.id, copies.has(item.id) ? null : item);
    if (item.itemInstanceId && item.itemInstanceId !== item.id)
      copies.set(item.itemInstanceId, null);
    if (
      item.isEquipped &&
      item.characterId === character &&
      item.kind === "armor" &&
      item.classType != null &&
      item.classType !== 3
    )
      classes.add(item.classType);
  }
  const cls =
    guardian?.classType ??
    (classes.size === 1 ? classes.values().next().value : undefined);
  const exotics = new Map<Item["kind"], Item[]>();
  function unavailable(
    slot: string,
    id: string,
    reason: RestorationIssue["reason"],
  ) {
    issues.push({ slot, id, name: entry?.names[id] ?? slot, reason });
    delete selected[slot];
    delete mods[id];
  }
  for (const [slot, id] of Object.entries(selected)) {
    const item = copies.get(id);
    // The original selection requires its saved hash. An explicit replacement
    // may be new, but once the editor records its identity, respect it on retry.
    const anchored =
      entry &&
      (entry.draft.selected[slot] === id || Object.hasOwn(entry.hashes, id));
    if (
      !id ||
      id === "0" ||
      (!SLOTS.includes(slot) && !WEAPONS.includes(slot)) ||
      (anchored && !validItemHash(entry.hashes[id]))
    ) {
      unavailable(slot, id, "identity");
      continue;
    }
    if (item === null || repeated.has(id)) {
      unavailable(slot, id, "ambiguous");
      continue;
    }
    if (!item) {
      unavailable(slot, id, partial ? "pending" : "missing");
      continue;
    }
    if (
      item.itemInstanceId !== id ||
      !validItemHash(item.itemHash) ||
      (anchored && item.itemHash !== entry.hashes[id]) ||
      item.slotName !== slot ||
      !(item.kind === "armor" ? SLOTS : WEAPONS).includes(slot)
    ) {
      unavailable(slot, id, "identity");
      continue;
    }
    if (characters && !guardian) {
      unavailable(slot, id, "guardian");
      continue;
    }
    if (item.location === "postmaster") {
      unavailable(slot, id, "postmaster");
      continue;
    }
    // Bungie can return an instance before the stats or sockets needed to
    // validate it. Don't report a permanent restriction on that evidence.
    if (
      partial &&
      ((item.kind === "armor" && !item.stats.length) ||
        mods[id]?.some((m) => !item.sockets.some((s) => s.index === m.index)))
    ) {
      unavailable(slot, id, "pending");
      continue;
    }
    if (!eligible(item, cls ?? item.classType)) {
      unavailable(slot, id, "unusable");
      continue;
    }
    if (mods[id]?.length) {
      const changes = mods[id];
      if (new Set(changes.map((m) => m.index)).size !== changes.length) {
        unavailable(slot, id, "mods");
        continue;
      }
      // ItemStats already includes changes applied in game since the save.
      // Revalidate only the outstanding changes against this exact copy.
      const pending = changes.filter(
        (m) =>
          !item.sockets.some(
            (s) =>
              s.index === m.index &&
              s.plugHash === m.hash &&
              s.isVisible &&
              s.isEnabled &&
              validItemHash(m.hash),
          ),
      );
      if (!selectedOption(item, pending)) {
        unavailable(slot, id, "mods");
        continue;
      }
      if (pending.length) mods[id] = pending;
      else delete mods[id];
    }
    if (item.rarity === "Exotic") {
      const group = exotics.get(item.kind) ?? [];
      group.push(item);
      exotics.set(item.kind, group);
    }
  }
  // A changed definition can invalidate an old combination. Let the user
  // resolve the conflict instead of arbitrarily keeping the first Exotic.
  for (const group of exotics.values())
    if (group.length > 1)
      for (const item of group) unavailable(item.slotName, item.id, "exotic");
  const gear = items.filter((i) => selected[i.slotName] === i.id);
  return { selected, mods, planned, issues, gear, partial };
}

function resolvedDraft(
  draft: Draft,
  { selected, mods }: ReturnType<typeof resolveGear>,
) {
  const retained = new Set(Object.values(selected));
  return structuredClone({
    ...draft,
    selected,
    mods: Object.fromEntries(
      Object.entries(mods).filter(([id]) => retained.has(id)),
    ),
    pins: draft.pins.filter((id) => retained.has(id)),
  });
}

// Recheck the user's current plan after a refresh. Never rebuild it from the
// original entry over newer choices. The active view is for calculations only.
export function reconcileBuild(
  entry: LibraryEntry,
  inventory: Inventory,
  plan: Draft = entry.draft,
) {
  const result = resolveGear(plan, inventory, entry.character, entry);
  return {
    plan: structuredClone({ ...plan, mods: result.planned }),
    active: resolvedDraft(plan, result),
    gear: result.gear,
    partial: result.partial,
    issues: result.issues,
    emptySlots: [...WEAPONS, ...SLOTS].filter(
      (slot) => !Object.hasOwn(plan.selected, slot),
    ),
  };
}

export function restore(entry: LibraryEntry, items: Item[]) {
  const result = resolveGear(entry.draft, { items }, entry.character, entry);
  // The original two-argument caller has no sync coverage flag. Absence alone
  // cannot establish that an item is gone. Its ID matches no live item now,
  // but keeps the slot, pin and planned choices recoverable and blocks saving.
  for (const { slot, id, reason } of result.issues) {
    if (reason !== "missing") continue;
    result.selected[slot] = id;
    if (result.planned[id]) result.mods[id] = result.planned[id];
  }
  return {
    draft: resolvedDraft(entry.draft, result),
    missing: result.issues.map((i) => i.name),
  };
}
