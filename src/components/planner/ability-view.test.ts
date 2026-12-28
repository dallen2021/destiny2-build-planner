import { describe, expect, it } from "vitest";
import {
  abilityCatalog as catalog,
  editPlan,
  evaluatePlan,
  type AbilityPlan,
  type Role,
} from "@/lib/planner/abilities";
import { armorProjection, type armorBaseline } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { commit, undo, untouched } from "./ability-state";
import {
  artifact,
  blocked,
  describe as prose,
  difference,
  evidenceFor,
  explainIssue,
  freshPlan,
  headline,
  plannedTotals,
  socketName,
} from "./ability-view";

const gunslinger = 2240888816;
const sockets = (hash: number, role: Role) =>
  catalog.subclasses[hash].sockets.filter((s) => s.role === role);
function named(name: string, role: Role, sub = gunslinger) {
  const hash = sockets(sub, role)[0].choices.find(
    (h) => catalog.plugs[h].name === name,
  );
  if (!hash) throw Error("No " + name);
  return hash;
}
function put(plan: AbilityPlan, role: Role, slot: number, name: string) {
  return editPlan(plan, {
    kind: "socket",
    index: sockets(plan.subclassHash, role)[slot].index,
    plugHash: named(name, role, plan.subclassHash),
  });
}
function five() {
  let plan = freshPlan(gunslinger);
  plan = put(plan, "aspect", 0, "Knock 'Em Down");
  plan = put(plan, "aspect", 1, "On Your Mark");
  sockets(gunslinger, "fragment")
    .slice(0, 5)
    .forEach((s, i) => {
      plan = editPlan(plan, {
        kind: "socket",
        index: s.index,
        plugHash: s.choices[i],
      });
    });
  return plan;
}

describe("ability text", () => {
  it("reads Bungie's bracketed glyphs as words, once each", () => {
    expect(prose("a [Solar] Solar mortar")).toBe("a Solar mortar");
    expect(prose("[Arc]Arc weapon")).toBe("Arc weapon");
    expect(prose("[Grenade]  : Hold to charge")).toBe(
      "Grenade: Hold to charge",
    );
    expect(prose("stun [Shield-Piercing] Barrier Champions")).toBe(
      "stun Barrier Champions",
    );
    expect(prose("press [Melee] just as")).toBe("press Melee just as");
    expect(prose("One.\n\nTwo.")).toBe("One.\n\nTwo.");
    expect(prose(null)).toBe("");
  });
  it("leaves no bracket in any description of the catalog", () => {
    const all = [
      ...Object.values(catalog.plugs),
      ...artifact.tiers.flatMap((t) => t.perks),
      ...Object.values(catalog.exotics).map((e) => e.intrinsic),
    ];
    expect(all.filter((d) => /[[\]]/.test(prose(d.description)))).toEqual([]);
  });
  it("numbers slots only where a role has several", () => {
    const sub = catalog.subclasses[gunslinger];
    expect(socketName(sub, sockets(gunslinger, "super")[0].index)).toBe(
      "Super",
    );
    expect(socketName(sub, sockets(gunslinger, "aspect")[1].index)).toBe(
      "Aspect 2",
    );
  });
});

describe("which options fit", () => {
  const plan = five();
  const { fragments } = evaluatePlan(plan);
  const slots = sockets(gunslinger, "fragment");

  it("refuses a sixth fragment and a second copy", () => {
    expect(fragments).toMatchObject({ used: 5, capacity: 5 });
    const other = slots[5].choices[9];
    expect(blocked(plan, slots[5], other, fragments)).toBe(
      "No fragment points left",
    );
    expect(
      blocked(plan, slots[0], plan.sockets[slots[1].index], fragments),
    ).toBe("Already in another slot");
  });
  it("lets a full setup swap one fragment for another", () => {
    expect(blocked(plan, slots[0], slots[0].choices[9], fragments)).toBe("");
  });
  it("always lets an aspect change, and explains the overflow", () => {
    const aspect = sockets(gunslinger, "aspect")[1];
    const gamble = named("Gunpowder Gamble", "aspect");
    expect(blocked(plan, aspect, gamble, fragments)).toBe("");
    const next = put(plan, "aspect", 1, "Gunpowder Gamble");
    const after = evaluatePlan(next);
    expect(after.fragments).toMatchObject({ used: 5, capacity: 4 });
    expect(explainIssue(after.issues[0], next, after)).toBe(
      "Your fragments need 5 points and your aspects give 4. Remove 1 fragment or change an aspect.",
    );
    const change = difference(evaluatePlan(plan), after);
    expect(change.problems).toHaveLength(1);
    expect(change.pauses).toBe(true);
    // Advice stops there. That must not read as synergies being lost.
    expect(change.lost).toEqual([]);
  });
});

it("has words for every problem the engine reports", () => {
  const plan = five();
  const evaluation = evaluatePlan(plan);
  const codes = [
    "invalid-plan",
    "stale-manifest",
    "unknown-subclass",
    "wrong-class",
    "unknown-socket",
    "missing-choice",
    "invalid-plug",
    "duplicate-plug",
    "fragment-energy",
    "unknown-artifact",
    "artifact-mismatch",
    "hidden-perk",
    "unknown-perk",
    "duplicate-perk",
    "tier-locked",
    "invalid-budget",
  ] as const;
  for (const code of codes) {
    const said = explainIssue({ code, index: 0 }, plan, evaluation);
    expect(said).toMatch(/\.$/);
    expect(said).not.toMatch(/undefined|null|NaN/);
  }
});

describe("planned totals", () => {
  const rows = armorProjection(
    {
      rows: Array.from({ length: 6 }, (_, i) => ({
        name: "Stat " + i,
        armor: 50,
        reported: 60,
        adjustment: 10,
        unverifiedSlots: [],
      })),
      complete: true,
      offset: [10, 10, 10, 10, 10, 10],
    } as unknown as ReturnType<typeof armorBaseline>,
    [],
  ).rows.map((r) => ({ ...r, unverifiedDraftSlots: [] }));
  const gear = SAMPLE.items.filter(
    (i) => i.isEquipped && i.characterId === SAMPLE.characters[0].id,
  );
  const stats = (adjustmentDelta: number[] | null) =>
    ({ stats: { adjustmentDelta, sources: [], unconditional: [] } }) as never;
  const points = [60, 60, 60, 60, 60, 60];

  it("adds the difference to the equipped fragments once", () => {
    expect(
      plannedTotals(stats([0, -10, 0, 0, 10, -20]), { points, rows, gear }),
    ).toEqual([60, 50, 60, 60, 70, 40]);
  });
  it("shows nothing without a verified baseline or with a slot missing", () => {
    const none = [null, null, null, null, null, null];
    expect(plannedTotals(stats(null), { points, rows, gear })).toEqual(none);
    const four = gear.filter((i) => i.slotName !== "Legs");
    expect(
      plannedTotals(stats([0, 0, 0, 0, 0, 0]), { points, rows, gear: four }),
    ).toEqual(none);
  });
  it("hides only the stat that can't be verified", () => {
    const some = rows.map((r, i) => (i === 3 ? { ...r, adjustment: null } : r));
    expect(
      plannedTotals(stats([0, 0, 0, 0, 0, 0]), { points, rows: some, gear }),
    ).toEqual([60, 60, 60, null, 60, 60]);
  });
});

it("names evidence from the plan's own gear before the catalog", () => {
  const gear = SAMPLE.items.filter((i) => i.name === "Celestial Nighthawk");
  const plan = put(freshPlan(gunslinger), "super", 0, "Blade Barrage");
  const context = { characterClass: 1 as const, gear };
  const rec = evaluatePlan(plan, context).recommendations.find(
    (r) => r.kind === "exotic",
  )!;
  const find = evidenceFor(context);
  expect(rec.status).toBe("mismatch");
  expect(headline(rec, plan, find)).toMatch(/^Switch to Golden Gun/);
  expect(find(rec.evidence[0])).toMatchObject({
    name: "Celestial Nighthawk",
    kind: "Helmet",
  });
  expect(find(1).name).toBe("Unknown perk");
});

it("titles advice with the benefit, also when gear comes last", () => {
  const gear = [
    { itemHash: 11, name: "Gun A", slotName: "Kinetic Weapons", sockets: [] },
    { itemHash: 12, name: "Gun B", slotName: "Energy Weapons", sockets: [] },
  ] as unknown as typeof SAMPLE.items;
  const torches = named("Ember of Torches", "fragment");
  const rec = { kind: "interaction", evidence: [11, torches, 12] } as never;
  const find = evidenceFor({ gear } as never);
  expect(headline(rec, freshPlan(gunslinger), find)).toBe("Ember of Torches");
});

describe("ability history", () => {
  const a = { plan: freshPlan(gunslinger) };
  it("goes back to following the equipped subclass", () => {
    const one = commit(untouched, a);
    expect(one.setup).toBe(a);
    expect(undo(one).setup).toBeNull();
    expect(undo(untouched)).toBe(untouched);
  });
  it("counts typing a number as one step", () => {
    let state = commit(untouched, a);
    state = commit(state, { ...a, points: 1 }, "first");
    state = commit(state, { ...a, points: 12 }, "more");
    expect(undo(state).setup).toBe(a);
    // A later number is a step of its own.
    state = commit(state, { ...a, points: 3 }, "first");
    expect(undo(state).setup?.points).toBe(12);
    // So is a digit typed after an undo.
    state = commit(undo(state), { ...a, points: 4 }, "more");
    expect(undo(state).setup?.points).toBe(12);
  });
});
