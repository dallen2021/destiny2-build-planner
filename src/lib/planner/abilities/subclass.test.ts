import { describe, expect, it } from "vitest";
import { armorHashes, game, socket } from "../gear";
import { STATS } from "../model";
import {
  abilityCatalog as db,
  createPlan,
  editPlan,
  evaluatePlan,
  readEquippedSubclass,
  suggestFragments,
  type AbilityPlan,
} from ".";

const solar = 2240888816,
  prism = 4282591831,
  stasis = 3291545503;
const zeros = [0, 0, 0, 0, 0, 0];
function withSockets(hash: number, sockets: Record<number, number>) {
  const plan = createPlan(hash);
  return { ...plan, sockets: { ...plan.sockets, ...sockets } };
}
function itemFor(plan: AbilityPlan) {
  return {
    itemHash: plan.subclassHash,
    bucketHash: 3284755031,
    classType: plan.classType,
    isEquipped: true,
    sockets: db.subclasses[plan.subclassHash].sockets.map((s) => ({
      ...socket(s.index, undefined, []),
      plugHash: plan.sockets[s.index] ?? s.empty[0],
    })),
  };
}

describe("English world index and legal subclass choices", () => {
  it("shares the gear manifest and exact stat hashes", () => {
    expect(db.version).toBe(game.version);
    const plugs = Object.values(db.plugs);
    expect(plugs).toHaveLength(411);
    expect(plugs.filter((p) => p.role === "aspect")).toHaveLength(75);
    expect(plugs.filter((p) => p.role === "fragment")).toHaveLength(99);
    const stats = plugs.flatMap((p) => p.investments);
    expect(stats).toHaveLength(64);
    expect(stats.filter((s) => s.conditional)).toHaveLength(35);
    expect(new Set(stats.map((s) => s.statHash))).toEqual(new Set(armorHashes));
    expect(armorHashes.map((h) => game.stats[h].name)).toEqual(STATS);
    expect(db.plugs[1051276349].keywords.map((k) => k.name)).toContain(
      "Scorch",
    );
    for (const p of plugs) {
      expect(p.icon).toMatch(/^\/common\//);
      expect(p.description).toBeTruthy();
      expect(p.name).not.toContain("Empty ");
      if (["grenade", "super", "melee"].includes(p.role))
        expect(p.element).toBeTruthy();
    }
  });
  it("checks every subclass, socket pool and distinct pair of aspects with a full fragment allocation", () => {
    const subs = Object.values(db.subclasses);
    for (const cls of [0, 1, 2])
      expect(subs.filter((s) => s.classType === cls)).toHaveLength(6);
    for (const sub of subs) {
      const basic = createPlan(sub.hash);
      for (const s of sub.sockets) {
        expect(s.choices.length).toBeGreaterThan(0);
        for (const h of s.choices) expect(db.plugs[h].role).toBe(s.role);
        if (!s.initial && !s.empty.length)
          basic.sockets[s.index] = s.choices[0];
      }
      const aspects = sub.sockets.filter((s) => s.role === "aspect");
      const fragments = sub.sockets.filter((s) => s.role === "fragment");
      expect(aspects).toHaveLength(2);
      expect(fragments).toHaveLength(6);
      for (const s of fragments)
        expect(s.choices).toEqual(fragments[0].choices);
      for (const a of aspects[0].choices)
        for (const b of aspects[1].choices) {
          if (a === b) continue;
          const plan = structuredClone(basic);
          const capacity = db.plugs[a].capacity! + db.plugs[b].capacity!;
          plan.sockets[aspects[0].index] = a;
          plan.sockets[aspects[1].index] = b;
          fragments
            .slice(0, capacity)
            .forEach((s, j) => (plan.sockets[s.index] = s.choices[j]));
          const report = evaluatePlan(plan);
          expect(report.issues, sub.name).toEqual([]);
          expect(report.fragments).toMatchObject({
            capacity,
            used: capacity,
            remaining: 0,
          });
          expect(readEquippedSubclass(itemFor(plan), db.version)).toEqual(plan);
        }
    }
  });
  it("does not fabricate Void defaults and keeps Prismatic transcendence sockets", () => {
    expect(evaluatePlan(createPlan(2453351420)).issues).toEqual([
      { code: "missing-choice", index: 0 },
      { code: "missing-choice", index: 4 },
    ]);
    const { selected } = evaluatePlan(createPlan(prism));
    expect(selected?.[5].role).toBe("transcendence");
    expect(selected?.[6].name).toBe("Hailfire Spike");
    expect(
      evaluatePlan(
        withSockets(prism, { 7: 3066103996, 9: 1051276349 }),
      ).issues.map((x) => x.code),
    ).toEqual(["invalid-plug", "invalid-plug"]);
  });
  it("rejects stale, wrong-class, unknown, duplicate and misplaced choices", () => {
    const plan = createPlan(solar);
    expect(
      evaluatePlan({ ...plan, manifestVersion: "stale" }).selected,
    ).toBeNull();
    expect(evaluatePlan(plan, { characterClass: 2 }).issues[0].code).toBe(
      "wrong-class",
    );
    expect(evaluatePlan({ ...plan, subclassHash: 42 }).issues[0].code).toBe(
      "unknown-subclass",
    );
    const invalid = withSockets(solar, {
      5: 3066103998,
      6: 3066103998,
      7: 1051276349,
      8: 1051276349,
      9: 2581086849,
      10: 424005861,
      99: 1,
    });
    const report = evaluatePlan(invalid);
    expect(report.issues.map((x) => x.code)).toEqual([
      "unknown-socket",
      "duplicate-plug",
      "duplicate-plug",
      "invalid-plug",
      "invalid-plug",
    ]);
    expect(report.stats?.withheld).toBe("invalid-plan");
    expect(report.recommendations).toEqual([]);
  });
  it("preserves excess fragments for explicit removal on a 5 to 4 slot downgrade", () => {
    const initial = withSockets(solar, { 5: 3066103998, 6: 3066103999 });
    for (let i = 0; i < 5; i++)
      initial.sockets[7 + i] = db.subclasses[solar].sockets[7].choices[i];
    const changed = editPlan(initial, {
      kind: "socket",
      index: 6,
      plugHash: 3066103996,
    });
    expect(evaluatePlan(initial).fragments?.capacity).toBe(5);
    expect(evaluatePlan(changed).issues).toEqual([
      { code: "fragment-overflow" },
    ]);
    expect(evaluatePlan(changed).fragments?.remaining).toBe(-1);
    expect(changed.sockets[11]).toBe(initial.sockets[11]);
    expect(
      evaluatePlan(
        editPlan(changed, { kind: "socket", index: 9, plugHash: null }),
      ).issues,
    ).toEqual([]);
  });
});

describe("stat provenance and target planning", () => {
  const baseline = withSockets(stasis, { 5: 668903196, 7: 2483898429 });
  it("projects only the signed difference, including negative and two-stat effects", () => {
    const plan = withSockets(stasis, { 5: 668903196, 7: 2483898431 });
    const equipped = { item: itemFor(baseline), manifestVersion: db.version };
    expect(evaluatePlan(baseline, { equipped }).stats?.adjustmentDelta).toEqual(
      zeros,
    );
    expect(evaluatePlan(plan, { equipped }).stats).toMatchObject({
      unconditional: [0, 0, 0, 0, 0, -20],
      adjustmentDelta: [0, -10, 0, 0, -10, -20],
    });
    expect(evaluatePlan(plan).stats?.withheld).toBe("no-baseline");
    expect(
      evaluatePlan(plan, {
        equipped: { ...equipped, item: itemFor(createPlan(solar)) },
      }).stats?.withheld,
    ).toBe("incompatible-baseline");
  });
  it("withholds a delta if a conditional source changes, even at the same value", () => {
    const before = withSockets(solar, { 5: 3066103998, 7: 4180586737 });
    const after = withSockets(solar, {
      5: 3066103998,
      7: db.subclasses[solar].sockets[7].choices.find(
        (h) => db.plugs[h].name === "Ember of Wonder",
      )!,
    });
    expect(
      evaluatePlan(after, {
        equipped: { item: itemFor(before), manifestVersion: db.version },
      }).stats,
    ).toMatchObject({
      unconditional: zeros,
      adjustmentDelta: null,
      withheld: "conditional-change",
      sources: [{ statHash: 392767087, value: 10, conditional: true }],
    });
  });
  it("requires a complete equipped snapshot, including explicit empties", () => {
    const item = itemFor(baseline);
    expect(readEquippedSubclass(item, "old")).toBeNull();
    expect(
      readEquippedSubclass({ ...item, isEquipped: false }, db.version),
    ).toBeNull();
    expect(
      readEquippedSubclass(
        { ...item, sockets: item.sockets.slice(0, -1) },
        db.version,
      ),
    ).toBeNull();
    item.sockets[7].isEnabled = false;
    expect(readEquippedSubclass(item, db.version)).toBeNull();
    item.sockets[7].isEnabled = true;
    item.sockets[7].plugHash = 999;
    expect(readEquippedSubclass(item, db.version)).toBeNull();
  });
  it("closes multiple gaps with one pick and preserves the existing fragment", () => {
    const plan = withSockets(stasis, { 5: 668903196, 7: 537774540 });
    const goals = {
      totals: [0, 80, 10, 0, 85, 0],
      targets: [0, 90, 10, 0, 90, 0],
      priority: 1,
    };
    const result = suggestFragments(plan, goals)!;
    expect(result).toEqual({
      edits: [{ kind: "socket", index: 8, plugHash: 2483898429 }],
      delta: [0, 10, 0, 0, 10, 0],
      gaps: zeros,
    });
    const applied = result.edits.reduce(editPlan, plan);
    expect(evaluatePlan(applied).issues).toEqual([]);
    expect(applied.sockets[7]).toBe(plan.sockets[7]);
    expect(plan.sockets[8]).toBeUndefined();
    expect(suggestFragments(applied, goals)).toBeNull();
  });
  it("spends no fragment points on negative totals with no minimum", () => {
    const plan = withSockets(stasis, { 5: 668903196 });
    const totals = [0, -5, 0, 0, -10, 0];
    expect(
      suggestFragments(plan, { totals, targets: zeros, priority: 1 }),
    ).toBeNull();
    const suggestion = suggestFragments(plan, {
      totals,
      targets: [0, 5, 0, 0, 0, 0],
      priority: 4,
    });
    expect(suggestion?.edits).toHaveLength(1);
    expect(suggestion?.gaps).toEqual(zeros);
  });

  it("maximizes ranked stats even with no minimum, preserving higher ranks", () => {
    const plan = withSockets(prism, { 7: 2835214901, 9: 124726498 });
    const goals = {
      totals: zeros,
      targets: zeros,
      priority: 0,
      priorities: [2, 0, 0, 1, 0, 0],
    };
    expect(suggestFragments(plan, goals)).toMatchObject({
      edits: [{ plugHash: 2626922124 }],
      gaps: zeros,
    });
    expect(
      suggestFragments(plan, { ...goals, priorities: [1, 0, 0, 2, 0, 0] })
        ?.edits[0].plugHash,
    ).toBe(124726499);
  });
  it("breaks equal improvements by priority then synergy and ignores conditional gains", () => {
    const plan = withSockets(prism, { 7: 2835214901, 9: 124726498 });
    const goals = { totals: zeros, targets: [10, 0, 0, 10, 0, 0], priority: 3 };
    expect(suggestFragments(plan, goals)?.edits[0].plugHash).toBe(2626922124);
    expect(
      suggestFragments(plan, { ...goals, priority: 0 })?.edits[0].plugHash,
    ).toBe(124726499);
    expect(
      suggestFragments(withSockets(solar, { 5: 3066103999 }), {
        ...goals,
        targets: [0, 10, 0, 0, 0, 0],
      }),
    ).toBeNull();
    expect(suggestFragments(plan, { ...goals, totals: [] })).toBeNull();
    expect(suggestFragments(plan, { ...goals, targets: zeros })).toBeNull();
  });
  it("matches independent exhaustive target scoring with one through five open slots", () => {
    const pool = db.subclasses[prism].sockets
      .find((s) => s.role === "fragment")!
      .choices.map((h) => db.plugs[h]);
    const gains = pool.filter((p) =>
      p.investments.some((i) => i.value > 0 && !i.conditional),
    );
    const neutral = pool.filter((p) => !p.investments.length);
    const totals = [81, 80, 100, 85, 91, 67];
    const targets = [90, 98, 104, 105, 99, 90];
    for (let slots = 1; slots <= 5; slots++) {
      const plan = withSockets(prism, { 7: 2835214901, 8: 2835214903 });
      for (let i = 0; i < 5 - slots; i++) plan.sockets[9 + i] = neutral[i].hash;
      for (let priority = 0; priority < 6; priority++) {
        const scores: number[][] = [];
        for (let mask = 0; mask < 2 ** gains.length; mask++) {
          const picks = gains.filter((_, i) => mask & (1 << i));
          if (picks.length > slots) continue;
          const raw = [...totals];
          for (const p of picks)
            for (const i of p.investments)
              raw[armorHashes.findIndex((h) => h === i.statHash)] += i.value;
          const gaps = targets.map((n, i) => Math.max(0, n - raw[i]));
          scores.push([
            gaps.reduce((a, b) => a + b),
            gaps[priority],
            picks.length,
          ]);
        }
        scores.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
        const result = suggestFragments(plan, { totals, targets, priority })!;
        expect([
          result.gaps.reduce((a, b) => a + b),
          result.gaps[priority],
          result.edits.length,
        ]).toEqual(scores[0]);
        expect(
          evaluatePlan(result.edits.reduce(editPlan, plan)).issues,
        ).toEqual([]);
      }
    }
  });
});

it("accepts a full Stormcaller with omitted spare sockets and rejects gaps in usable capacity", () => {
  const plan = withSockets(3168997075, {
    3: 1232050830,
    4: 1713935764,
    5: 1293395728,
    6: 1293395729,
    7: 1727069366,
    8: 1727069367,
    9: 1727069361,
    10: 1727069362,
  });
  const item = itemFor(plan);
  // Generic, class-specific and alternate empty plugs all fit the same
  // Arc socket whitelist. None should become a selectable fragment.
  const arc = db.subclasses[plan.subclassHash].sockets[11];
  for (const hash of [1826298670, 3363787531, 3251563851]) {
    expect(arc.choices).not.toContain(hash);
    item.sockets[11].plugHash = hash;
    expect(readEquippedSubclass(item, db.version)).toEqual(plan);
    expect(
      evaluatePlan(plan, { equipped: { item, manifestVersion: db.version } })
        .stats?.adjustmentDelta,
    ).toEqual(zeros);
  }
  for (const hash of [424005861, 999]) {
    item.sockets[11].plugHash = hash;
    expect(readEquippedSubclass(item, db.version)).toBeNull();
  }
  item.sockets[11].plugHash = arc.choices[0];
  expect(readEquippedSubclass(item, db.version)).toBeNull();
  item.sockets[11].isEnabled = false;
  expect(readEquippedSubclass(item, db.version)).toEqual(plan);
  item.sockets[10].isEnabled = false;
  expect(readEquippedSubclass(item, db.version)).toBeNull();
  item.sockets[10].isEnabled = true;
  item.sockets = item.sockets.slice(0, 11).reverse();
  expect(readEquippedSubclass(item, db.version)).toEqual(plan);
  item.sockets.unshift({ ...item.sockets[0], index: 12, plugHash: 0 });
  expect(readEquippedSubclass(item, db.version)).toEqual(plan);
  item.sockets.splice(1, 1);
  expect(readEquippedSubclass(item, db.version)).toBeNull();
  expect(
    evaluatePlan(plan, { equipped: { item, manifestVersion: db.version } })
      .stats?.adjustmentDelta,
  ).toBeNull();
});
