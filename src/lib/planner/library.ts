import type { LibraryEntry, Draft, Item } from "./model";
import { eligible, selectedOption, SLOTS, WEAPONS } from "./model";
import { checkReferences } from "./library-records";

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
  const { selected } = resolveGear(draft, items, character);
  const resolved = items.filter((i) => selected[i.slotName] === i.id);
  return {
    names: Object.fromEntries(resolved.map((i) => [i.id, i.name])),
    hashes: Object.fromEntries(resolved.map((i) => [i.id, i.itemHash])),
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
// Saving and reopening must agree on which exact copies can be used.
function resolveGear(
  draft: Draft,
  items: Item[],
  character: string,
  entry?: LibraryEntry,
) {
  const missing: string[] = [];
  const selected = { ...draft.selected };
  const mods = { ...draft.mods };
  const copies = new Map<string, Item | null>();
  const classes = new Set<Item["classType"]>();
  for (const item of items) {
    // Never choose between conflicting sightings of one instance.
    copies.set(item.id, copies.has(item.id) ? null : item);
    if (
      item.isEquipped &&
      item.characterId === character &&
      item.kind === "armor" &&
      item.classType != null &&
      item.classType !== 3
    )
      classes.add(item.classType);
  }
  const cls = classes.size === 1 ? classes.values().next().value : undefined;
  const exotics = new Map<Item["kind"], Item[]>();
  function unavailable(slot: string, id: string) {
    missing.push(entry?.names[id] ?? slot);
    delete selected[slot];
    delete mods[id];
  }
  for (const [slot, id] of Object.entries(selected)) {
    const item = copies.get(id);
    if (
      !item ||
      item.itemInstanceId !== id ||
      (entry && item.itemHash !== entry.hashes[id]) ||
      item.slotName !== slot ||
      !(item.kind === "armor" ? SLOTS : WEAPONS).includes(slot) ||
      !eligible(item, cls ?? item.classType)
    ) {
      unavailable(slot, id);
      continue;
    }
    if (id.startsWith("sample-") && mods[id])
      mods[id] = mods[id].map((m) => {
        const n = m.hash - 1000;
        const hash =
          oldModIds[n % 20 === 5 ? 0 : n % 20 === 10 ? 1 : -1]?.[
            Math.floor(n / 20)
          ];
        return hash ? { ...m, hash } : m;
      });
    if (mods[id]?.length) {
      const changes = mods[id];
      if (new Set(changes.map((m) => m.index)).size !== changes.length) {
        unavailable(slot, id);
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
              m.hash !== 0,
          ),
      );
      if (!selectedOption(item, pending)) {
        unavailable(slot, id);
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
      for (const item of group) unavailable(item.slotName, item.id);
  return { selected, mods, missing };
}

export function restore(entry: LibraryEntry, items: Item[]) {
  const { selected, mods, missing } = resolveGear(
    entry.draft,
    items,
    entry.character,
    entry,
  );
  const retained = new Set(Object.values(selected));
  for (const id of Object.keys(mods)) if (!retained.has(id)) delete mods[id];
  return {
    draft: structuredClone({
      ...entry.draft,
      selected,
      mods,
      pins: entry.draft.pins.filter((id) => retained.has(id)),
    }),
    missing,
  };
}
