import type { Match } from "@/lib/planner/search";
import { sameDraft } from "@/lib/planner/library";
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

// Item detail records only the sockets the user touched, with the exact plug they
// chose, installed ones included. A sync can change the item and the plan while
// it is open, and every untouched socket has to follow that.
export function touched(before: Mod[], after: Mod[], item: Item): Mod[] {
  const at = (list: Mod[], index: number) =>
    list.find((m) => m.index === index)?.hash;
  const indexes = new Set([...before, ...after].map((m) => m.index));
  return [...indexes].flatMap((index) => {
    if (at(before, index) === at(after, index)) return [];
    const plug = item.sockets.find((s) => s.index === index)?.plugHash;
    // 0 only ends a plan. A sync can leave a socket out.
    return [{ index, hash: at(after, index) ?? plug ?? 0 }];
  });
}
const without = (list: Mod[], picks: Mod[]) =>
  list.filter((m) => !picks.some((p) => p.index === m.index));
const holds = (item: Item, mod: Mod) =>
  item.sockets.some((s) => s.index === mod.index && s.plugHash === mod.hash);
// Adds new choices to earlier ones. Going back to the installed plug where nothing
// is planned is no choice at all.
export const addPicks = (
  picks: Mod[],
  next: Mod[],
  roll: Mod[],
  item: Item,
) => [
  ...without(picks, next),
  ...next.filter(
    (p) => !holds(item, p) || roll.some((m) => m.index === p.index),
  ),
];
// The changes to show, given what the item has now.
export const overlay = (roll: Mod[], picks: Mod[], item: Item) => [
  ...without(roll, picks),
  ...picks.filter((p) => p.hash > 0 && !holds(item, p)),
];
// The plan to keep. Choosing the installed plug ends a plan for that socket,
// unless the open saved build plans that same plug.
export const applyPicks = (
  plan: Mod[],
  picks: Mod[],
  item: Item,
  saved: Mod[] = [],
) => [
  ...without(plan, picks),
  ...picks.filter(
    (p) =>
      p.hash > 0 &&
      (!holds(item, p) || (sameMod(saved, p) && installed(item, p))),
  ),
];
// Puts an item in the draft. A piece that comes back to the slot the open saved
// build has it in brings back its planned mods that are in game already. Nothing
// on screen could show that they had gone.
export function place(
  plan: Draft,
  item: Item,
  items: Item[],
  picks: Mod[] = [],
  saved?: Draft,
): Draft {
  const planned = saved?.mods[item.id] ?? [];
  const slot = item.slotName;
  const next = choose(plan, item, items);
  const mods = applyPicks(
    plan.selected[slot] !== item.id && saved?.selected[slot] === item.id
      ? planned.filter((m) => installed(item, m))
      : (plan.mods[item.id] ?? []),
    picks,
    item,
    planned,
  );
  if (mods.length) next.mods[item.id] = mods;
  else delete next.mods[item.id];
  return next;
}
const sameMod = (list: Mod[], mod: Mod) =>
  list.some((m) => m.index === mod.index && m.hash === mod.hash);
export const sameMods = (a: Mod[], b: Mod[]) =>
  a.length === b.length && a.every((m) => sameMod(b, m));

// Differences that a player cannot see are not changes: the order of pins, a set
// that needs no pieces, or a ranking spelled out instead of left to its default.
function samePlan(a: Draft, b: Draft) {
  const tidy = (d: Draft) => ({
    ...d,
    ranking: d.ranking ?? "stat",
    pins: [...d.pins].sort(),
    excluded: [...d.excluded].sort(),
    sets: Object.fromEntries(Object.entries(d.sets).filter(([, n]) => n > 0)),
    mods: Object.fromEntries(
      Object.entries(d.mods)
        .filter(([, list]) => list.length)
        .map(([id, list]) => [id, [...list].sort((x, y) => x.index - y.index)]),
    ),
  });
  return sameDraft(tidy(a), tidy(b));
}
// A saved build is compared by its whole plan. Hiding mods that are already in
// game would call a draft saved that the library does not have. Without one,
// only what differs from the equipped gear counts.
export const unsaved = (
  plan: Draft,
  saved: Draft | undefined,
  equipped: Draft,
  items: Item[],
) =>
  saved
    ? !samePlan(plan, saved)
    : !samePlan(
        settle(
          defaultName(plan.name, items)
            ? { ...plan, name: equipped.name }
            : plan,
          items,
        ),
        settle(equipped, items),
      );
// A new draft is named after the subclass, which can change in game.
const defaultName = (name: string, items: Item[]) =>
  items.some((i) => i.bucketHash === 3284755031 && name === i.name + " build");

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
// The solver takes mods that are in game as given and does not return them. They
// stay planned on a piece the draft keeps, unless the result fills their socket.
function resultMods(plan: Draft, match: Match, piece: Item): Mod[] {
  const added = match.mods[piece.id] ?? [];
  const planned =
    plan.selected[piece.slotName] === piece.id
      ? (plan.mods[piece.id] ?? [])
      : [];
  return [
    ...without(planned, added).filter((m) => installed(piece, m)),
    ...added,
  ];
}
// Pass the whole plan here too, so nothing leaves it without being listed.
export function pieceChanges(
  draft: Draft,
  match: Match,
  piece: Item,
): PieceChanges {
  const was = draft.selected[piece.slotName];
  const before = (was && draft.mods[was]) || [];
  const after = resultMods(draft, match, piece);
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
    mods: {
      ...weaponMods(draft),
      ...Object.fromEntries(
        picked
          .map((i) => [i.id, resultMods(draft, match, i)] as const)
          .filter(([, mods]) => mods.length),
      ),
    },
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
