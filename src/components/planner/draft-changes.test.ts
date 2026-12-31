import { describe, expect, it } from "vitest";
import { loadLibrary, snapshot } from "@/lib/planner/library";
import { SAMPLE } from "@/lib/planner/sample";
import { search, solve, type Request } from "@/lib/planner/search";
import {
  baseDraft,
  options,
  SLOTS,
  STATS,
  type Draft,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";
import {
  applyMatch,
  brokenPins,
  choose,
  detach,
  outstanding,
  pieceChanges,
  undoStep,
  replacedIssues,
  unsaved,
  withSearchGoals,
} from "./draft-changes";
import type { Reconciled } from "./build-check";

const hunter = SAMPLE.characters[0];
const items = SAMPLE.items;
const armor = items.filter(
  (i) => i.kind === "armor" && i.classType === hunter.classType,
);
const base = baseDraft(items, hunter, true);
const worn = (slot: string) => armor.find((i) => i.id === base.selected[slot])!;
const spare = (slot: string) =>
  armor.find((i) => i.slotName === slot && i.id !== base.selected[slot])!;
const request = (draft: Draft, tryId?: string, pool = armor): Request => ({
  items: pool,
  draft: { ...draft, targets: STATS.map(() => 0) },
  cls: hunter.classType,
  offset: STATS.map(() => 0),
  excluded: [],
  character: hunter.id,
  tryId,
});
// Two different stat mods this exact copy can take.
function statMods(item: Item) {
  const found = options(item, true).filter((o) => o.mods.length === 1);
  const first = found[0].mods[0];
  const second = found.find(
    (o) => o.mods[0].index === first.index && o.mods[0].hash !== first.hash,
  )!.mods[0];
  return [first, second];
}
const five = Object.fromEntries(
  SLOTS.map((s) => [worn(s).id, [statMods(worn(s))[0]]]),
);
const match = (ids: string[], mods = {}) => ({
  ids,
  mods,
  stats: [],
  missing: 0,
  overflow: 0,
  edits: 0,
  moves: 0,
  energy: null,
});
const current = SLOTS.map((s) => worn(s).id);

describe("gear missing from a partial sync", () => {
  it("drops the pin of a piece that is replaced, and only that one", () => {
    const helmet = worn("Helmet");
    const next = spare("Helmet");
    const draft = { ...base, pins: [helmet.id, worn("Legs").id] };
    expect(choose(draft, next).pins).toEqual([worn("Legs").id]);
    expect(choose(draft, next).selected.Helmet).toBe(next.id);
    expect(choose(draft, helmet).pins).toEqual(draft.pins);
  });
});

// What the library returns when nothing is wrong with the gear.
const reconciled = (plan: Draft): Reconciled => ({
  plan,
  active: plan,
  gear: items.filter((i) => plan.selected[i.slotName] === i.id),
  partial: false,
  issues: [],
  emptySlots: [],
});

it("shows only mods left to insert, and every plan that could not be checked", () => {
  const [helmet, legs] = [worn("Helmet"), worn("Legs")];
  const plan = {
    ...base,
    mods: {
      [helmet.id]: statMods(helmet),
      [legs.id]: [statMods(legs)[0]],
      late: [{ index: 1, hash: 2 }],
    },
  };
  const left = { [helmet.id]: [statMods(helmet)[1]] };
  const result = { ...reconciled(plan), active: { ...plan, mods: left } };
  expect(outstanding(result, items)).toEqual({
    ...plan,
    mods: { ...left, late: plan.mods.late },
  });
});

it("hides a mod in game on gear with another problem as well", () => {
  const helmet = worn("Helmet");
  const [mod, other] = statMods(helmet);
  const next = { ...other, index: 99 };
  const plan = { ...base, mods: { [helmet.id]: [mod, next] } };
  const inserted = items.map((i) =>
    i.id === helmet.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === mod.index ? { ...s, plugHash: mod.hash } : s,
          ),
        }
      : i,
  );
  const unchecked = { ...reconciled(plan), gear: [] };
  expect(outstanding(unchecked, inserted).mods).toEqual({
    [helmet.id]: [next],
  });
  expect(outstanding(unchecked, []).mods).toEqual(plan.mods);
});

describe("mods an optimizer result changes", () => {
  const draft = { ...base, mods: five };

  it("reports a draft mod on a piece that is replaced", () => {
    const next = spare("Helmet");
    const changes = pieceChanges(
      draft,
      match([next.id, ...current.slice(1)]),
      next,
    );
    expect(changes.discards).toEqual(five[worn("Helmet").id]);
    expect(changes.inserts).toEqual([]);
  });

  it("reports a different mod in the same socket as a change", () => {
    const piece = worn("Helmet");
    const [from, to] = statMods(piece);
    expect(
      pieceChanges(draft, match(current, { [piece.id]: [to] }), piece),
    ).toEqual({
      inserts: [],
      replaces: [{ from, to }],
      removes: [],
      discards: [],
    });
  });

  it("separates kept, removed and new mods on a kept piece", () => {
    const piece = worn("Helmet");
    const [mod] = statMods(piece);
    const kept = pieceChanges(
      draft,
      match(current, { [piece.id]: [mod] }),
      piece,
    );
    expect(Object.values(kept).flat()).toEqual([]);
    expect(pieceChanges(draft, match(current), piece).removes).toEqual([mod]);
    expect(
      pieceChanges(base, match(current, { [piece.id]: [mod] }), piece).inserts,
    ).toEqual([mod]);
  });

  it("keeps a planned mod that is in game unless its socket is filled", () => {
    const piece = worn("Helmet");
    const [mod, other] = statMods(piece);
    const plan = { ...base, mods: { [piece.id]: [mod] } };
    const inserted = armor.map((i) =>
      i.id === piece.id
        ? {
            ...i,
            sockets: i.sockets.map((s) =>
              s.index === mod.index ? { ...s, plugHash: mod.hash } : s,
            ),
          }
        : i,
    );
    const now = inserted.find((i) => i.id === piece.id)!;
    const kept = match(current);
    expect(applyMatch(plan, kept, inserted).mods).toEqual(plan.mods);
    expect(pieceChanges(plan, kept, now).removes).toEqual([]);
    const filled = match(current, { [piece.id]: [other] });
    expect(applyMatch(plan, filled, inserted).mods).toEqual(filled.mods);
    expect(pieceChanges(plan, filled, now).replaces).toEqual([
      { from: mod, to: other },
    ]);
  });

  it("only drops planned armor mods when a search disabling them is accepted", () => {
    const piece = worn("Helmet");
    const [mod] = statMods(piece);
    const now = {
      ...piece,
      sockets: piece.sockets.map((s) =>
        s.index === mod.index ? { ...s, plugHash: mod.hash } : s,
      ),
    };
    const weapon = base.selected["Kinetic Weapons"];
    const perk = [{ index: 1, hash: 101 }];
    const original = {
      ...base,
      allowMods: true,
      pins: [weapon],
      mods: { [piece.id]: [mod], [weapon]: perk },
      priorities: [1, 0, 0, 0, 0, 0],
      exoticHash: piece.itemHash,
    };
    const goals = {
      ...base,
      allowMods: false,
      targets: STATS.map(() => 75),
      sets: { Example: 2 },
      ranking: "energy" as const,
    };
    const next = withSearchGoals(original, goals);
    const kept = match(current);
    expect(pieceChanges(original, kept, now, goals).removes).toEqual([mod]);
    const applied = applyMatch(
      next,
      kept,
      armor.map((i) => (i === piece ? now : i)),
    );
    expect(applied.mods).toEqual({ [weapon]: perk });
    expect(applied.pins).toEqual([weapon]);
    expect(applied.targets).toEqual(goals.targets);
    expect(applied.sets).toEqual(goals.sets);
    expect(applied.ranking).toBe("energy");
    expect(applied.priorities).toBeUndefined();
    expect(applied.exoticHash).toBeUndefined();
    expect(original.mods[piece.id]).toEqual([mod]);
  });

  it("accounts for every draft mod that applying a real result drops", () => {
    for (const result of solve(request({ ...draft, allowMods: false }))
      .matches) {
      const lost = result.ids.flatMap((id) => {
        const c = pieceChanges(
          draft,
          result,
          armor.find((i) => i.id === id)!,
        );
        return [...c.removes, ...c.discards, ...c.replaces.map((r) => r.from)];
      });
      expect(lost).toHaveLength(5);
      const next = applyMatch(draft, result, armor);
      expect(Object.values(next.mods).flat()).toEqual([]);
    }
  });

  it("keeps weapon choices, also for a weapon missing from this sync", () => {
    const id = base.selected["Kinetic Weapons"];
    const perk = [{ index: 1, hash: 2 }];
    const next = applyMatch(
      { ...draft, mods: { ...five, [id]: perk } },
      match(current),
      armor,
    );
    expect(next.mods).toEqual({ [id]: perk });
  });
});

describe("pins an optimizer result cannot honor", () => {
  const exotic = armor.find(
    (i) => i.rarity === "Exotic" && i.slotName === "Helmet",
  )!;
  const pinned = {
    ...choose(base, exotic),
    pins: [exotic.id, worn("Legs").id],
  };

  it("drops the tried pin from a Without result and leaves a usable draft", () => {
    // Only the helmet may be Exotic, so both searches have an answer.
    const pool = armor.filter((i) => i === exotic || i.rarity !== "Exotic");
    const legs = pool.find((i) => i.slotName === "Legs")!;
    const start = {
      ...pinned,
      selected: { ...pinned.selected, Legs: legs.id },
      pins: [exotic.id, legs.id],
    };
    const { without } = search(request(start, exotic.id, pool));
    const result = without!.matches[0];
    expect(result.ids).not.toContain(exotic.id);
    expect(brokenPins(start, result, pool)).toEqual([exotic]);
    const next = applyMatch(start, result, pool);
    expect(next.pins).toEqual([legs.id]);
    expect(next.selected.Helmet).not.toBe(exotic.id);
    // The draft it came from still has the pin for Undo.
    expect(start.pins).toContain(exotic.id);
    expect(solve(request(next, undefined, pool)).error).toBeUndefined();
    expect(
      solve(request({ ...next, pins: start.pins })).matches[0].ids,
    ).toContain(exotic.id);
  });

  it("keeps every pin that the result uses", () => {
    const { withItem } = search(request(pinned, exotic.id));
    const ids = [exotic.id, ...current.slice(1)];
    expect(
      brokenPins(pinned, withItem.matches[0] ?? match(ids), armor),
    ).toEqual([]);
  });

  it("names armor it replaces without a check, and drops its pin", () => {
    const next = spare("Helmet");
    const result = match([next.id, ...current.slice(1)]);
    const draft = {
      ...base,
      selected: { ...base.selected, Helmet: "late" },
      pins: ["late", worn("Legs").id],
      mods: { late: [{ index: 1, hash: 2 }] },
    };
    const late = { id: "late", name: "Hood", reason: "pending" as const };
    const issues = [
      { ...late, slot: "Helmet" },
      { ...late, id: "gun", slot: "Kinetic Weapons" },
    ];
    expect(replacedIssues(issues, result, armor)).toEqual([issues[0]]);
    expect(pieceChanges(draft, result, next).discards).toHaveLength(1);
    const applied = applyMatch(draft, result, armor);
    expect(applied.pins).toEqual([worn("Legs").id]);
    expect(applied.mods).toEqual({});
  });

  it("refuses a result whose gear is gone", () => {
    expect(() => applyMatch(base, match(["gone"]), armor)).toThrow();
  });
});

describe("undo and the open saved build", () => {
  const entry = { id: "a" } as LibraryEntry;
  const other = { ...base, name: "Other" };

  it("restores the build a reset closed", () => {
    expect(undoStep({ draft: other, id: "a" }, "", [entry])).toEqual({
      draft: other,
      id: "a",
    });
  });
  it("does not reopen a deleted build", () => {
    expect(undoStep({ draft: other, id: "a" }, "", []).id).toBe("");
  });
  it("keeps the open build for a step that did not change it", () => {
    expect(undoStep({ draft: other }, "a", [entry]).id).toBe("a");
  });
  it("forgets builds another tab altered", () => {
    const steps = [
      { draft: other, id: "a" },
      { draft: other, id: "b" },
      { draft: other },
    ];
    expect(detach(steps, (id) => id === "a").map((s) => s.id)).toEqual([
      "",
      "b",
      undefined,
    ]);
  });
});

it("still reads libraries written by this version", () => {
  const entry = snapshot("a", base, [], hunter.id, "1");
  expect(loadLibrary(JSON.stringify([entry]))).toHaveLength(1);
});

describe("unsaved work", () => {
  const other = { ...base, name: "Mine" };
  it.each([
    ["a default ranking", { ranking: "stat" as const }],
    ["a set that needs nothing", { sets: { "AION Renewal": 0 } }],
    ["no mods on a piece", { mods: { [base.selected.Helmet]: [] } }],
  ])("ignores %s", (_, change) => {
    expect(
      unsaved(reconciled({ ...other, ...change }), other, base, items),
    ).toBe(false);
  });
  it.each([
    ["another ranking", { ranking: "edits" as const }],
    ["a required set", { sets: { "AION Renewal": 2 } }],
    ["a pin", { pins: [base.selected.Helmet] }],
    ["a name", { name: "Yours" }],
  ])("notices %s", (_, change) => {
    expect(
      unsaved(reconciled({ ...other, ...change }), other, base, items),
    ).toBe(true);
    expect(
      unsaved(reconciled({ ...base, ...change }), undefined, base, items),
    ).toBe(true);
  });
});
