import {
  reconcileBuild,
  type checkBuildSave,
  type Inventory,
  type RestorationIssue,
} from "@/lib/planner/library";
import {
  SLOTS,
  WEAPONS,
  type Draft,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";

export type Coverage = Inventory;
export type Reconciled = ReturnType<typeof reconcileBuild>;
type Reason = RestorationIssue["reason"];

const short = (slot: string) => slot.replace(" Weapons", "");
export const reasonNote: Record<Reason, string> = {
  pending: "Waiting for sync",
  missing: "Not found",
  identity: "Doesn’t match the saved copy",
  ambiguous: "Conflicting copies",
  guardian: "Guardian not found",
  postmaster: "In the Postmaster",
  unusable: "Can’t be equipped yet",
  mods: "Mods or perks unavailable",
  exotic: "Too many Exotics",
};
const sentence: Record<Reason, (names: string, weapon: boolean) => string> = {
  pending: (n) => "Still waiting for Bungie to sync: " + n + ".",
  missing: (n) => "Not in your latest inventory: " + n + ".",
  identity: (n) => "No longer the copy that was saved: " + n + ".",
  ambiguous: (n) => "Your inventory has conflicting copies of: " + n + ".",
  guardian: () => "This build’s Guardian isn’t on the connected account.",
  postmaster: (n) => "In the Postmaster, collect first: " + n + ".",
  unusable: (n) => "Can’t be equipped yet: " + n + ".",
  mods: (n) => "Planned mods or perks aren’t available on: " + n + ".",
  exotic: (n, weapon) =>
    "Only one Exotic " +
    (weapon ? "weapon" : "armor piece") +
    " can be equipped. Replace one of: " +
    n +
    ".",
};
// One sentence for each kind of problem. Each needs a different answer.
export function explain(issues: RestorationIssue[]) {
  const groups = new Map<string, RestorationIssue[]>();
  for (const i of issues) {
    const key = i.reason + (i.reason === "exotic" && WEAPONS.includes(i.slot));
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return [...groups.values()].map((list) =>
    sentence[list[0].reason](
      [...new Set(list.map((i) => i.name || short(i.slot) + " item"))].join(
        ", ",
      ),
      WEAPONS.includes(list[0].slot),
    ),
  );
}
export const waiting = (issues: RestorationIssue[]) =>
  issues.length > 0 && issues.every((i) => i.reason === "pending");

// Why this draft can't be saved, apart from the problems with its gear.
export function saveBlocks(
  check: ReturnType<typeof checkBuildSave>,
  issues: RestorationIssue[],
) {
  if (check.ok) return [];
  const slots = check.unresolvedSlots.filter(
    (s) => !issues.some((i) => i.slot === s),
  );
  const blocks = [
    slots.length && "Couldn’t confirm: " + slots.map(short).join(", ") + ".",
    check.abilityError &&
      "The ability plan in this build can’t be read. Remove it or plan the abilities again.",
    check.goalError &&
      "Some armor targets or ranks aren’t valid. Open the targets to fix them.",
    (check.orphanedPins || check.orphanedMods) &&
      "Some pins or mods belong to gear that isn’t in this draft.",
  ].filter((s) => typeof s === "string");
  return blocks.length || issues.length
    ? blocks
    : ["This draft can’t be saved as it is."];
}
export function prune(plan: Draft): Draft {
  const ids = new Set(Object.values(plan.selected));
  return {
    ...plan,
    pins: plan.pins.filter((id) => ids.has(id)),
    mods: Object.fromEntries(
      Object.entries(plan.mods).filter(([id]) => ids.has(id)),
    ),
  };
}

// A draft that never was a saved build has no entry to check its gear against,
// so this stands in for one. It is never stored in the library.
export const newSource = (character: string, draft: Draft): LibraryEntry => ({
  id: "",
  character,
  draft,
  saved: "",
  version: "",
  rules: 1,
  names: {},
  hashes: {},
});
// Records copies that are new to the draft, so a later sync can recognize them,
// and the ones the user picked just now, also when they changed behind their id.
// Nothing else is recorded, or such a change would pass unseen.
export function remember(
  source: LibraryEntry,
  plan: Draft,
  items: Item[],
  before?: Draft,
  picked: string[] = [],
) {
  const fresh = items.filter(
    (i) =>
      plan.selected[i.slotName] === i.id &&
      (picked.includes(i.id) ||
        (before?.selected[i.slotName] !== i.id &&
          source.hashes[i.id] === undefined)),
  );
  if (!fresh.length) return source;
  return {
    ...source,
    names: {
      ...source.names,
      ...Object.fromEntries(fresh.map((i) => [i.id, i.name])),
    },
    hashes: {
      ...source.hashes,
      ...Object.fromEntries(fresh.map((i) => [i.id, i.itemHash])),
    },
  };
}

export type Gear = {
  slot: string;
  name: string;
  item?: Item;
  state: GearState;
};

export function activeSubclass(items: Item[], character?: string) {
  return items.find(
    (i) =>
      i.isEquipped &&
      i.characterId === character &&
      i.bucketHash === 3284755031,
  )?.name;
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
  Reason | "found" | "empty" | "equipped" | "ready" | "moved";

export function checkBuild(
  entry: LibraryEntry,
  inventory: Coverage,
  version: string,
) {
  const result = reconcileBuild(entry, inventory);
  const items = inventory.items as Item[];
  const character = inventory.characters?.find((c) => c.id === entry.character);
  const gear = [...WEAPONS, ...SLOTS].map((slot): Gear => {
    const id = result.plan.selected[slot];
    if (!id) return { slot, name: "Empty", state: "empty" };
    const reason = result.issues.find((i) => i.slot === slot)?.reason;
    const verified = result.gear.find((i) => i.slotName === slot);
    // Only to show what was found. The result decides whether it can be used.
    const item =
      verified ??
      (reason === "identity" || reason === "ambiguous"
        ? undefined
        : items.find(
            (i) =>
              i.id === id &&
              i.slotName === slot &&
              i.itemHash === entry.hashes[id],
          ));
    return {
      slot,
      item,
      name: item?.name ?? entry.names[id] ?? "Unknown item",
      state: !character
        ? item
          ? "found"
          : (reason ?? "guardian")
        : (reason ??
          (item?.characterId !== character.id
            ? "moved"
            : item.isEquipped
              ? "equipped"
              : "ready")),
    };
  });
  const subclass = activeSubclass(items, character?.id);
  return {
    ...result,
    character,
    gear,
    pieces: result.gear,
    subclass,
    changed: drift(entry, version, subclass),
  };
}
