import { describe, expect, it } from "vitest";
import { loadLibrary, restore, snapshot } from "@/lib/planner/library";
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
  exoticClash,
  settle,
  unsettle,
  pieceChanges,
  undoStep,
  unresolved,
  unsaved,
} from "./draft-changes";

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
  const weapon = base.selected["Kinetic Weapons"];
  const saved = snapshot(
    "a",
    base,
    items.filter((i) => Object.values(base.selected).includes(i.id)),
    hunter.id,
    "1",
  );
  const partial = items.filter((i) => i.id !== weapon);

  it("finds a weapon that the draft still points to", () => {
    expect(unresolved(base, items)).toEqual([]);
    expect(unresolved(base, partial, [saved])).toEqual([
      {
        slot: "Kinetic Weapons",
        id: weapon,
        name: items.find((i) => i.id === weapon)!.name,
      },
    ]);
    expect(unresolved(base, partial)[0].name).toBeUndefined();
  });

  it("is why saving must wait: the entry could not be restored later", () => {
    const broken = snapshot(
      "a",
      base,
      partial.filter((i) => Object.values(base.selected).includes(i.id)),
      hunter.id,
      "1",
    );
    expect(restore(saved, items).missing).toEqual([]);
    expect(restore(broken, items).missing).toEqual(["Kinetic Weapons"]);
    expect(unresolved(broken.draft, partial)).toHaveLength(1);
  });

  it("ignores a slot that is empty on purpose", () => {
    const selected = { ...base.selected };
    delete selected["Kinetic Weapons"];
    expect(unresolved({ ...base, selected }, partial)).toEqual([]);
  });

  it("drops the pin of a missing piece when it is replaced", () => {
    const helmet = worn("Helmet");
    const next = spare("Helmet");
    const draft = { ...base, pins: [helmet.id, worn("Legs").id] };
    const gone = armor.filter((i) => i !== helmet);
    expect(choose(draft, next, gone).pins).toEqual([worn("Legs").id]);
    expect(choose(draft, next, armor).pins).toEqual(draft.pins);
    expect(choose(draft, next, gone).selected.Helmet).toBe(next.id);
  });
});

describe("a planned mod that was inserted in game", () => {
  const piece = worn("Helmet");
  const [mod, other] = statMods(piece);
  const draft = { ...base, mods: { [piece.id]: [mod], elsewhere: [other] } };
  const inserted = items.map((i) =>
    i.id === piece.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === mod.index ? { ...s, plugHash: mod.hash } : s,
          ),
        }
      : i,
  );

  it("is no longer a change", () => {
    expect(settle(draft, inserted).mods).toEqual({ elsewhere: [other] });
  });
  it("stays in the plan, in its place", () => {
    const second = { ...other, index: mod.index + 1 };
    const plan = { ...base, mods: { [piece.id]: [mod, second] } };
    const settled = settle(plan, inserted);
    expect(settled.mods).toEqual({ [piece.id]: [second] });
    expect(unsettle(settled, plan, inserted)).toEqual(plan);
  });
  it("does not follow a piece that left the draft", () => {
    const plan = { ...base, mods: { [piece.id]: [mod] } };
    const { Helmet, ...selected } = base.selected;
    expect(Helmet).toBe(piece.id);
    expect(
      unsettle({ ...plan, selected, mods: {} }, plan, inserted).mods,
    ).toEqual({});
  });
  it.each([
    ["hidden", { isVisible: false }],
    ["disabled", { isEnabled: false }],
  ])("still counts when its socket is %s", (_, change) => {
    const unsure = inserted.map((i) =>
      i.id === piece.id
        ? { ...i, sockets: i.sockets.map((s) => ({ ...s, ...change })) }
        : i,
    );
    expect(settle(draft, unsure)).toBe(draft);
  });
  it("does not take an empty socket for an inserted mod", () => {
    const plan = {
      ...base,
      mods: { [piece.id]: [{ index: mod.index, hash: 0 }] },
    };
    const empty = items.map((i) =>
      i.id === piece.id
        ? { ...i, sockets: i.sockets.map((s) => ({ ...s, plugHash: 0 })) }
        : i,
    );
    expect(settle(plan, empty)).toBe(plan);
  });
  it("gives way to a newer choice for the same socket", () => {
    const plan = { ...base, mods: { [piece.id]: [mod] } };
    const newer = { index: mod.index, hash: mod.hash + 1 };
    const next = { ...base, mods: { [piece.id]: [newer] } };
    expect(unsettle(next, plan, inserted).mods).toEqual({
      [piece.id]: [newer],
    });
  });
  it("leaves every other plan alone", () => {
    expect(settle(draft, items)).toBe(draft);
    expect(
      settle({ ...draft, mods: { [piece.id]: [other] } }, inserted).mods,
    ).toEqual({ [piece.id]: [other] });
    expect(settle(draft, [])).toBe(draft);
  });
});

it("finds two Exotics that cannot be equipped together", () => {
  const ace = items.find((i) => i.name === "Ace of Spades")!;
  const second = { ...ace, id: "x", slotName: "Power Weapons" };
  const helmet = { ...worn("Helmet"), rarity: "Exotic" };
  expect(exoticClash([ace, helmet])).toBeUndefined();
  expect(exoticClash([ace, second, helmet])).toEqual({
    kind: "weapon",
    names: [ace.name, ace.name],
  });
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
    ...choose(base, exotic, armor),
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
    expect(unsaved({ ...other, ...change }, other, base, items)).toBe(false);
  });
  it.each([
    ["another ranking", { ranking: "edits" as const }],
    ["a required set", { sets: { "AION Renewal": 2 } }],
    ["a pin", { pins: [base.selected.Helmet] }],
    ["a name", { name: "Yours" }],
  ])("notices %s", (_, change) => {
    expect(unsaved({ ...other, ...change }, other, base, items)).toBe(true);
    expect(unsaved({ ...base, ...change }, undefined, base, items)).toBe(true);
  });
});
