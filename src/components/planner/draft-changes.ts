import type { RestorationIssue } from "@/lib/planner/library";
import type { Match } from "@/lib/planner/search";
import type { Reconciled } from "./build-check";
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

// What the planner shows: the whole plan, but only the mods left to insert. Edits
// start from the plan, never from this. The library answers for the gear it
// verified. Gear with a problem can still be opened to fix its mods.
export function outstanding(
  { plan, active, gear }: Reconciled,
  items: Item[],
): Draft {
  const mods: Draft["mods"] = {};
  for (const [id, planned] of Object.entries(plan.mods)) {
    const item = items.find((i) => i.id === id);
    const left = gear.some((i) => i.id === id)
      ? (active.mods[id] ?? [])
      : planned.filter((m) => !item || !installed(item, m));
    if (left.length) mods[id] = left;
  }
  return { ...plan, mods };
}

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
  picks: Mod[] = [],
  saved?: Draft,
): Draft {
  const planned = saved?.mods[item.id] ?? [];
  const slot = item.slotName;
  const next = choose(plan, item);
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
export function unsaved(
  result: Reconciled,
  saved: Draft | undefined,
  equipped: Draft,
  items: Item[],
) {
  if (saved) return !samePlan(result.plan, saved);
  const shown = outstanding(result, items);
  return !samePlan(
    defaultName(shown.name, items) ? { ...shown, name: equipped.name } : shown,
    equipped,
  );
}
// A new draft is named after the subclass, which can change in game.
const defaultName = (name: string, items: Item[]) =>
  items.some((i) => i.bucketHash === 3284755031 && name === i.name + " build");

// Put one item in the draft. The planner refuses to replace a pinned piece it can
// show, so a pin that is left here belongs to one that could not be verified.
export function choose(draft: Draft, item: Item): Draft {
  const old = draft.selected[item.slotName];
  const next = applyItem(draft, item);
  return old === item.id
    ? next
    : { ...next, pins: next.pins.filter((id) => id !== old) };
}

const clearsArmorMods = (plan: Draft, goals: Draft) =>
  plan.allowMods && !goals.allowMods;

// Goals may come from an open editor or a worker request. Neither holds
// the full current plan. Only the fields this form edits should follow it.
export function withSearchGoals(plan: Draft, goals: Draft): Draft {
  return {
    ...plan,
    targets: goals.targets,
    priority: goals.priority,
    priorities: goals.priorities,
    exoticHash: goals.exoticHash,
    ranking: goals.ranking,
    sets: goals.sets,
    allowMods: goals.allowMods,
    mods: clearsArmorMods(plan, goals) ? weaponMods(plan) : plan.mods,
  };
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
  goals: Draft = draft,
): PieceChanges {
  const was = draft.selected[piece.slotName];
  const before = (was && draft.mods[was]) || [];
  // Compare with the original draft even if accepting the search would
  // turn off mod changes and clear installed armor mod plans.
  const after = clearsArmorMods(draft, goals)
    ? (match.mods[piece.id] ?? [])
    : resultMods(draft, match, piece);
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

// Pass the whole plan. Weapon mods that are already in game are not in what the
// planner shows and would be lost.
export function applyMatch(plan: Draft, match: Match, armor: Item[]): Draft {
  const picked = match.ids.map((id) => armor.find((i) => i.id === id));
  if (!picked.every((i) => !!i)) throw Error("A piece left the inventory");
  const broken = new Set(brokenPins(plan, match, armor).map((i) => i.id));
  // A pin on armor that could not be checked leaves with that armor.
  for (const { slotName } of picked) {
    const was = plan.selected[slotName];
    if (was && !match.ids.includes(was)) broken.add(was);
  }
  return {
    ...plan,
    pins: plan.pins.filter((id) => !broken.has(id)),
    mods: {
      ...weaponMods(plan),
      ...Object.fromEntries(
        picked
          .map((i) => [i.id, resultMods(plan, match, i)] as const)
          .filter(([, mods]) => mods.length),
      ),
    },
    selected: {
      ...plan.selected,
      ...Object.fromEntries(picked.map((i) => [i.slotName, i.id])),
    },
  };
}
// Armor in the draft that could not be checked and that a result would replace.
export const replacedIssues = (
  issues: RestorationIssue[],
  match: Match,
  armor: Item[],
) =>
  issues.filter(
    ({ slot, id }) =>
      !match.ids.includes(id) &&
      armor.some((i) => i.slotName === slot && match.ids.includes(i.id)),
  );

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
export type Step = { draft: Draft; id?: string; source?: LibraryEntry };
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
