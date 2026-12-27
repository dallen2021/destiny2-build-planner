import type { Match } from "@/lib/planner/search";
import {
  applyItem,
  SLOTS,
  WEAPONS,
  type Draft,
  type Item,
  type LibraryEntry,
  type Mod,
} from "@/lib/planner/model";

export type Missing = { slot: string; id: string; name?: string };

// Slots whose exact copy is not in the current inventory. A partial sync from
// Bungie looks the same as dismantled gear, so the draft keeps the reference.
// Saving would lose the name and hash that let a saved build find it again.
export function unresolved(
  draft: Draft,
  items: Item[],
  library: LibraryEntry[] = [],
): Missing[] {
  return Object.entries(draft.selected).flatMap(([slot, id]) =>
    items.some((i) => i.id === id && i.slotName === slot)
      ? []
      : [
          {
            slot,
            id,
            name: library.find((e) => e.names[id])?.names[id],
          },
        ],
  );
}

// A planned mod stops being a change once it is inserted in game. The model has
// no option for "already installed", so it would call the whole piece invalid.
// A hidden, disabled or empty socket (hash 0) proves nothing.
const installed = (item: Item | undefined, mod: Mod) =>
  !!item?.sockets.some(
    (s) =>
      s.isVisible &&
      s.isEnabled &&
      s.plugHash > 0 &&
      s.index === mod.index &&
      s.plugHash === mod.hash,
  );
export function settle(draft: Draft, items: Item[]): Draft {
  let changed = false;
  const mods = Object.fromEntries(
    Object.entries(draft.mods).flatMap(([id, list]) => {
      const item = items.find((i) => i.id === id);
      const left = list.filter((m) => !installed(item, m));
      if (left.length !== list.length) changed = true;
      return left.length || left.length === list.length ? [[id, left]] : [];
    }),
  );
  return changed ? { ...draft, mods } : draft;
}
// The planner keeps the whole plan and settles it on each sync, so a mod that is
// taken out in game counts as a change again. A newer choice for the same socket
// wins over the plan.
export function unsettle(settled: Draft, plan: Draft, items: Item[]): Draft {
  const mods = { ...settled.mods };
  for (const id of Object.values(settled.selected)) {
    const item = items.find((i) => i.id === id);
    const planned = plan.mods[id] ?? [];
    const now = settled.mods[id] ?? [];
    const kept = planned.filter(
      (m) => installed(item, m) && !now.some((n) => n.index === m.index),
    );
    if (!kept.length) continue;
    // Same order as the plan, so the two still compare as equal.
    const place = (m: Mod) => {
      const at = planned.findIndex((p) => p.index === m.index);
      return at < 0 ? planned.length : at;
    };
    mods[id] = [...now, ...kept].sort((a, b) => place(a) - place(b));
  }
  return { ...settled, mods };
}

// Armor or weapons that could never be equipped together. This can happen when
// a missing Exotic returns after another one took its place.
export function exoticClash(selected: Item[]) {
  for (const kind of ["armor", "weapon"]) {
    const exotics = selected.filter(
      (i) => i.kind === kind && i.rarity === "Exotic",
    );
    if (exotics.length > 1) return { kind, names: exotics.map((i) => i.name) };
  }
}

// Put one item in the draft. A pin on a missing copy leaves with that copy.
export function choose(draft: Draft, item: Item, items: Item[]): Draft {
  const old = draft.selected[item.slotName];
  const next = applyItem(draft, item);
  return items.some((i) => i.id === old)
    ? next
    : { ...next, pins: next.pins.filter((id) => id !== old) };
}

export type PieceChanges = {
  inserts: Mod[];
  // The same socket gets a different mod than the draft had.
  replaces: { from: Mod; to: Mod }[];
  // Goes back to the mod installed in game.
  removes: Mod[];
  // Belonged to the piece that leaves this slot.
  discards: Mod[];
};
export function pieceChanges(
  draft: Draft,
  match: Match,
  piece: Item,
): PieceChanges {
  const was = draft.selected[piece.slotName];
  const before = (was && draft.mods[was]) || [];
  const after = match.mods[piece.id] ?? [];
  if (was !== piece.id)
    return { inserts: after, replaces: [], removes: [], discards: before };
  const at = (list: Mod[], index: number) =>
    list.find((m) => m.index === index);
  return {
    inserts: after.filter((m) => !at(before, m.index)),
    replaces: before.flatMap((from) => {
      const to = at(after, from.index);
      return to && to.hash !== from.hash ? [{ from, to }] : [];
    }),
    removes: before.filter((m) => !at(after, m.index)),
    discards: [],
  };
}

// The solver only sees armor. "Without" searches also skip the tried piece even
// if it is pinned, and a pin outside the result would block the next search.
export function brokenPins(draft: Draft, match: Match, armor: Item[]) {
  return armor.filter(
    (i) =>
      i.kind === "armor" &&
      draft.pins.includes(i.id) &&
      !match.ids.includes(i.id),
  );
}

// Pass the whole plan, not the settled draft. Weapon mods that are already in
// game are hidden from the settled one and would be lost.
export function applyMatch(draft: Draft, match: Match, armor: Item[]): Draft {
  const picked = match.ids.map((id) => armor.find((i) => i.id === id));
  if (!picked.every((i) => !!i)) throw Error("A piece left the inventory");
  const broken = new Set(brokenPins(draft, match, armor).map((i) => i.id));
  return {
    ...draft,
    pins: draft.pins.filter((id) => !broken.has(id)),
    mods: { ...weaponMods(draft), ...match.mods },
    selected: {
      ...draft.selected,
      ...Object.fromEntries(picked.map((i) => [i.slotName, i.id])),
    },
  };
}

function modsIn(draft: Draft, slots: string[]) {
  return Object.fromEntries(
    slots.flatMap((slot) => {
      const id = draft.selected[slot];
      return id && draft.mods[id]?.length ? [[id, draft.mods[id]]] : [];
    }),
  );
}
export const weaponMods = (draft: Draft) => modsIn(draft, WEAPONS);
export const armorMods = (draft: Draft) => modsIn(draft, SLOTS);

// An id is stored only where a step changed which saved build is open.
export type Step = { draft: Draft; id?: string };
export function undoStep(step: Step, openId: string, library: LibraryEntry[]) {
  const id = step.id ?? openId;
  return {
    draft: step.draft,
    id: library.some((e) => e.id === id) ? id : "",
  };
}
// Another tab changed or deleted these builds. Undo must not reopen them.
export function detach(steps: Step[], altered: (id: string) => boolean) {
  return steps.map((s) => (s.id && altered(s.id) ? { ...s, id: "" } : s));
}
