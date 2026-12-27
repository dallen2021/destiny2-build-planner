import type { CharacterSummary } from "@/lib/destiny/inventory";
import { restore } from "@/lib/planner/library";
import {
  eligible,
  SLOTS,
  WEAPONS,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";
import { settle, unsettle } from "./draft-changes";

export type Gear = {
  slot: string;
  name: string;
  item?: Item;
  missing: boolean;
};

// Preview only. Opening a build still runs the full restore and validation.
export function gearFor(entry: LibraryEntry, items: Map<string, Item>): Gear[] {
  return [...WEAPONS, ...SLOTS].map((slot) => {
    const id = entry.draft.selected[slot];
    if (!id) return { slot, name: "Empty", missing: false };
    const found = items.get(id);
    const item =
      found && found.itemHash === entry.hashes[id] && found.slotName === slot
        ? found
        : undefined;
    return {
      slot,
      item,
      name: item?.name ?? entry.names[id] ?? "Unknown item",
      missing: !item,
    };
  });
}

export function activeSubclass(items: Item[], character?: string) {
  return items.find(
    (i) =>
      i.isEquipped &&
      i.characterId === character &&
      i.bucketHash === 3284755031,
  )?.name;
}

// The planner and the preview open a build the same way. Only mods that are not
// in game yet are validated, but the draft keeps the whole plan.
export function openBuild(entry: LibraryEntry, items: Item[]) {
  const { draft, missing } = restore(
    { ...entry, draft: settle(entry.draft, items) },
    items,
  );
  return { draft: unsettle(draft, entry.draft, items), missing };
}

// What changed around a saved build since it was stored.
export function drift(
  entry: LibraryEntry,
  version: string,
  subclass: string | undefined,
) {
  return {
    definitions: entry.version !== version || entry.rules !== 1,
    subclass: entry.subclass !== subclass,
  };
}

// "found" is gear we cannot check, because its Guardian is not here.
export type GearState =
  | "found"
  | "empty"
  | "missing"
  | "mods"
  | "unusable"
  | "equipped"
  | "ready"
  | "moved";

export function checkBuild(
  entry: LibraryEntry,
  items: Item[],
  character: CharacterSummary | undefined,
  version: string,
) {
  const draft = settle(openBuild(entry, items).draft, items);
  const gear = gearFor(entry, new Map(items.map((i) => [i.id, i]))).map((g) => {
    const { item } = g;
    const state: GearState = g.missing
      ? "missing"
      : !item
        ? "empty"
        : draft.selected[g.slot] !== item.id
          ? "mods"
          : !character
            ? "found"
            : !eligible(item, character.classType)
              ? "unusable"
              : item.characterId !== character.id
                ? "moved"
                : item.isEquipped
                  ? "equipped"
                  : "ready";
    return { ...g, state };
  });
  const subclass = activeSubclass(items, character?.id);
  return {
    draft,
    gear,
    subclass,
    changed: drift(entry, version, subclass),
    named: (state: GearState) =>
      gear.filter((g) => g.state === state).map((g) => g.name),
  };
}
