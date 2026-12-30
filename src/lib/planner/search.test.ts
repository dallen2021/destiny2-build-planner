import { describe, it, expect } from "vitest";
import { rankedGoals } from "./goals";
import { SAMPLE } from "./sample";
import {
  SLOTS,
  STATS,
  adjustment,
  baseDraft,
  deficits,
  options,
  totals,
  type Item,
  values,
} from "./model";
import { solve, search, searchBlocked, type Request } from "./search";
import { restore, snapshot, loadLibrary } from "./library";

const hunter = SAMPLE.characters[0];
const equipped = SAMPLE.items.filter(
  (i) => i.isEquipped && i.characterId === hunter.id,
);
const pool = SAMPLE.items.filter(
  (i) => i.kind === "armor" && i.classType === hunter.classType,
);
const draft = baseDraft(SAMPLE.items, hunter, true);
const zero = STATS.map(() => 0);
const pieces = SLOTS.map(
  (s) => pool.find((i) => i.slotName === s && i.isEquipped)!,
);
function req(items: Item[] = pieces): Request {
  return {
    items,
    draft: { ...draft, targets: zero },
    cls: 1,
    offset: zero,
    excluded: [],
    character: hunter.id,
  };
}
function piece(
  slot: number,
  health: number,
  grenade: number,
  id = "piece-" + slot,
): Item {
  return {
    ...pieces[slot],
    id,
    itemInstanceId: id,
    rarity: "Legendary",
    stats: pieces[slot].stats.map((s, i) => ({
      ...s,
      value: [0, health, 0, grenade, 0, 0][i],
    })),
  };
}

describe("Whole armor sets", () => {
  it("does not count a negative estimate against an unset target", () => {
    const r = req(SLOTS.map((_, i) => piece(i, 20, 0)));
    r.offset = [0, 0, 0, -10, 0, 0];
    r.draft.priority = 1;
    r.draft.targets = [0, 100, 0, 0, 0, 0];
    const match = solve(r).matches[0];
    expect(match.stats[3]).toBe(-10);
    expect(match.missing).toBe(0);
    expect(deficits(match.stats, r.draft.targets)).toEqual([]);
  });

  it("distinguishes a proof of infeasibility from validation independently of visit count", () => {
    const r = req();
    const impossible = solve({
      ...r,
      draft: { ...r.draft, sets: { Nonexistent: 5 } },
    });
    expect(impossible.error).toMatch(/No legal combination/);
    expect(searchBlocked({ ...impossible, visited: 0 })).toBe(false);
    const blocked = solve({ ...r, draft: { ...r.draft, pins: ["absent"] } });
    expect(searchBlocked({ ...blocked, visited: 1 })).toBe(true);
    expect(searchBlocked(solve(r))).toBe(false);
  });

  it("beats an individually strong roll and uses a legal +5 mod only once", () => {
    const fixed = [0, 1, 2, 3].map((i) => ({
      ...piece(i, 20, i ? 25 : 30),
      sockets: [],
    }));
    const b = piece(4, 20, 20, "b");
    b.inspector = { energy: { used: 9, capacity: 10 } };
    const r = req([...fixed, piece(4, 30, 5, "a"), b]);
    r.draft = { ...r.draft, targets: [0, 100, 0, 130, 0, 0], priority: 1 };
    const near = solve(r).matches[0];
    expect(near.missing).toBe(5);
    expect(near.ids).toContain("b");
    const m = solve({ ...r, draft: { ...r.draft, allowMods: true } })
      .matches[0];
    expect(m.stats).toEqual([0, 100, 0, 130, 0, 0]);
    expect(m.missing).toBe(0);
    expect(m.mods.b).toHaveLength(1);
    expect(totals([...fixed, b], { ...r.draft, mods: m.mods }, zero)).toEqual(
      m.stats,
    );
  });
  it("keeps a later mod placement when the other piece has different costs or insertion rights", () => {
    const items = SLOTS.map((_, i) => piece(i, 20, 20));
    for (const [i, item] of items.entries()) {
      item.inspector = { energy: { capacity: 10, used: 0 } };
      const socket = item.sockets[0];
      const mod = socket.reusablePlugs[0];
      item.sockets =
        i > 1
          ? []
          : [
              {
                ...socket,
                cost: 0,
                changes: { Health: 0 },
                reusablePlugs: [
                  {
                    ...mod,
                    plugHash: 101,
                    changes: { Health: 10 },
                    cost: 1,
                    canInsert: true,
                  },
                  {
                    ...mod,
                    plugHash: 102,
                    changes: { Grenade: 10 },
                    cost: i ? 4 : 1,
                    canInsert: true,
                  },
                ],
              },
            ];
    }
    const r = req(items);
    r.draft = {
      ...r.draft,
      ranking: "energy",
      allowMods: true,
      priorities: [0, 1, 0, 1, 0, 0],
      targets: [0, 110, 0, 110, 0, 0],
    };
    for (const allowed of [true, false]) {
      items[1].sockets[0].reusablePlugs[1].canInsert = allowed;
      const best = solve(r).matches[0];
      expect(best.missing).toBe(0);
      expect(best.energy).toBe(48);
      expect(best.mods[items[0].id][0].hash).toBe(102);
      expect(best.mods[items[1].id][0].hash).toBe(101);
    }
  });
  it("rejects unavailable plugs and credits a replaced mod's cost and signed contribution", () => {
    const item = piece(1, 22, 17);
    const active = item.sockets[0];
    const tuning = "core.gear_systems.armor_tiering.plugs.tuning.mods";
    const choices = active.reusablePlugs.slice(0, 3).map((p, i) => ({
      ...p,
      category: tuning,
      changes: { Health: -5, Grenade: 5 },
      cost: i === 2 ? 4 : 1,
      canInsert: i !== 1,
    }));
    item.inspector = { energy: { capacity: 10, used: 10 } };
    item.sockets = [
      {
        ...active,
        category: tuning,
        cost: 3,
        changes: { Health: 5, Grenade: -5 },
        reusablePlugs: choices,
      },
    ];
    expect(options(item, true)).toHaveLength(2);
    expect(options(item, true)[1]).toMatchObject({
      stats: [0, 12, 0, 27, 0, 0],
      free: 2,
    });
    item.inspector = {};
    expect(options(item, true)).toHaveLength(1);
  });
  it("matches exhaustive enumeration over small inventories with mixed Exotics and subclass offsets", () => {
    let seed = 77;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed % 57;
    };
    for (let t = 0; t < 35; t++) {
      const candidates = SLOTS.flatMap((_, s) =>
        [0, 1, 2].map((n) => ({
          ...piece(s, next(), next(), s + "-" + n),
          rarity: n === 1 ? "Exotic" : "Legendary",
        })),
      );
      const r = req(candidates);
      r.offset = [0, -10, 0, 5, 0, 0];
      r.draft.targets = [0, 110 + next(), 0, 115 + next(), 0, 0];
      const result = solve(r);
      expect(result.complete).toBe(true);
      const scores: number[][] = [];
      for (let j = 0; j < 243; j++) {
        const ids = SLOTS.map((_, s) => s * 3 + (Math.floor(j / 3 ** s) % 3));
        if (ids.filter((n) => n % 3 === 1).length > 1) continue;
        const h = ids.reduce((sum, n) => sum + values(candidates[n])[1], -10);
        const g = ids.reduce((sum, n) => sum + values(candidates[n])[3], 5);
        scores.push([
          Math.max(0, r.draft.targets[1] - h) +
            Math.max(0, r.draft.targets[3] - g),
          Math.min(200, g),
          Math.max(0, h - 200) + Math.max(0, g - 200),
        ]);
      }
      scores.sort((a, b) => a[0] - b[0] || b[1] - a[1] || a[2] - b[2]);
      expect(
        result.matches.map((m) => [
          m.missing,
          Math.min(200, m.stats[3]),
          m.overflow,
        ]),
      ).toEqual(scores.slice(0, 3));
    }
  });
  it("honors class, exclusions, postmaster, set thresholds, and locked Exotic pins", () => {
    const r = req(pool);
    r.draft.pins = [pieces[0].id];
    r.draft.sets = { "AION Renewal": 4 };
    const best = solve(r).matches[0];
    expect(best.ids).toContain(pieces[0].id);
    expect(
      best.ids.filter(
        (id) =>
          pool.find((i) => i.id === id)?.inspector?.setBonus?.name ===
          "AION Renewal",
      ),
    ).toHaveLength(4);
    expect(solve({ ...r, excluded: r.draft.pins }).error).toMatch(/excluded/);
    expect(solve({ ...req(), cls: 2 }).error).toMatch(/eligible/);
    expect(
      solve(req([{ ...pieces[0], location: "postmaster" }, ...pieces.slice(1)]))
        .error,
    ).toMatch(/Helmet/);
    expect(
      solve(req(pieces.map((i) => ({ ...i, rarity: "Exotic" })))).error,
    ).toMatch(/legal/);
    expect(
      solve({ ...r, draft: { ...r.draft, sets: { unknown: 2 } } }).error,
    ).toMatch(/legal/);
  });
  it("rejects conflicting sightings before filtering the candidate pool", () => {
    const spare = piece(0, 90, 90, "spare");
    const conflict = { ...spare, location: "postmaster" as const };
    const moved = { ...spare, id: "changed-id" };
    const r = req([...pieces, spare, conflict, moved, piece(0, 99, 99, "0")]);
    const result = solve(r);
    expect(result.matches.map((m) => m.ids)).toEqual([pieces.map((p) => p.id)]);
    const tried = search({ ...r, tryId: spare.id });
    expect(searchBlocked(tried.withItem)).toBe(true);
    expect(tried.without?.matches[0].ids).toEqual(pieces.map((p) => p.id));
  });

  it("keeps the best combinations when an unset priority has a negative offset", () => {
    const inventory = SLOTS.flatMap((_, i) => [
      piece(i, 20, 0, "health-" + i),
      piece(i, 15, 1, "priority-" + i),
    ]);
    const r = req(inventory);
    r.draft.targets = [0, 95, 0, 0, 0, 0];
    r.offset = [0, 0, 0, -10, 0, 0];
    const result = solve(r);
    expect(result.matches).toHaveLength(3);
    for (const m of result.matches) {
      expect(m.missing).toBe(0);
      expect(m.stats).toEqual([0, 95, 0, -9, 0, 0]);
    }
  });

  it("compares one copy against a search that excludes it", () => {
    const r = search({ ...req(pool), tryId: pieces[0].id });
    expect(r.withItem.matches[0].ids).toContain(pieces[0].id);
    expect(r.without!.matches[0].ids).not.toContain(pieces[0].id);
  });
  it("can prefer the fewest changes or the most free energy", () => {
    const spare = piece(1, 5, 1, "spare");
    spare.inspector = { energy: { capacity: 10, used: 0 } };
    const r = req([...pieces, spare]);
    r.draft.selected = draft.selected;
    r.draft.ranking = "energy";
    expect(solve(r).matches[0].ids).toContain(spare.id);
    r.draft.ranking = "edits";
    expect(solve(r).matches[0].edits).toBe(0);
  });
  it.each(["stat", "edits", "energy"] as const)(
    "ranks distinct copies like exhaustive search with competing mods and two set requirements (%s)",
    (ranking) => {
      // Four choices per slot: unchanged, +5 Health, +5 Grenade, or a
      // different copy in the vault. Only the vault helmet has unknown energy.
      const set = (name: string) => ({
        name,
        equippedCount: 0,
        requiredForFull: 4,
        perks: [],
      });
      const items = SLOTS.flatMap((_, i) => {
        const current = piece(i, 20, 28, pieces[i].id);
        const socket = current.sockets[0];
        current.sockets = [
          {
            ...socket,
            reusablePlugs: socket.reusablePlugs.filter(
              (p) => p.changes?.Health === 5 || p.changes?.Grenade === 5,
            ),
          },
        ];
        current.inspector = {
          energy: { capacity: 10, used: 8 },
          setBonus: set("A"),
        };
        const spare = piece(i, 30, 22, "vault-" + i);
        spare.sockets = [];
        spare.isEquipped = false;
        spare.location = "vault";
        spare.inspector = {
          energy: i ? { capacity: 10, used: 6 } : undefined,
          setBonus: set("B"),
        };
        return [current, spare];
      });
      const r = req(items);
      r.offset = [0, -5, 0, 5, 0, 0];
      r.draft = { ...r.draft, ranking, allowMods: true, sets: { A: 2, B: 2 } };

      for (const [h, g] of [
        [125, 125],
        [140, 142],
      ]) {
        r.draft.targets = [0, h, 0, g, 0, 0];
        const expected = [];
        for (let n = 0; n < 4 ** SLOTS.length; n++) {
          const picks = SLOTS.map((_, i) => Math.floor(n / 4 ** i) % 4);
          const count = (k: number) => picks.filter((p) => p === k).length;
          const moves = count(3);
          if (moves < 2 || moves > 3) continue;
          const health = 95 + moves * 10 + count(1) * 5;
          const grenade = 145 - moves * 6 + count(2) * 5;
          const missing = Math.max(0, h - health) + Math.max(0, g - grenade);
          const edits = moves + count(1) + count(2);
          const energy =
            picks[0] === 3 ? null : 10 + moves * 2 - count(1) - count(2);
          const ids = picks.map((p, i) =>
            p === 3 ? "vault-" + i : pieces[i].id,
          );
          expected.push({ ids, missing, grenade, edits, moves, energy });
        }
        expected.sort(
          (a, b) =>
            a.missing - b.missing ||
            (ranking === "edits"
              ? a.edits - b.edits
              : ranking === "energy"
                ? (b.energy ?? -1) - (a.energy ?? -1)
                : 0) ||
            b.grenade - a.grenade ||
            a.edits - b.edits ||
            a.moves - b.moves ||
            (b.energy ?? 0) - (a.energy ?? 0) ||
            a.ids.join().localeCompare(b.ids.join()),
        );
        const unique = new Map<string, (typeof expected)[number]>();
        for (const m of expected) {
          const key = m.ids.join();
          if (!unique.has(key)) unique.set(key, m);
        }
        const result = solve(r);
        expect(result.complete).toBe(true);
        expect(
          result.matches.map(
            ({ ids, missing, stats, edits, moves, energy }) => ({
              ids,
              missing,
              grenade: stats[3],
              edits,
              moves,
              energy,
            }),
          ),
        ).toEqual(Array.from(unique.values()).slice(0, 3));
      }
    },
  );

  it.each(["edits", "energy"] as const)(
    "finishes a full sample mod search ranked by %s without enumerating millions of paths",
    (ranking) => {
      const r = req(pool);
      r.offset = adjustment(hunter, equipped);
      r.draft = { ...draft, ranking, allowMods: true };
      const result = solve(r);
      expect(result.complete).toBe(true);
      expect(result.visited).toBeLessThan(100_000);
      expect(
        result.matches.map((m) => [m.missing, m.stats[3], m.edits, m.energy]),
      ).toEqual(
        ranking === "edits"
          ? [
              [0, 110, 0, 9],
              [0, 137, 1, 11],
              [0, 122, 1, 9],
            ]
          : [
              [0, 142, 4, 15],
              [0, 142, 5, 15],
              [0, 140, 5, 15],
            ],
      );
      for (const m of result.matches) {
        const gear = pool.filter((i) => m.ids.includes(i.id));
        expect(totals(gear, { ...r.draft, mods: m.mods }, r.offset)).toEqual(
          m.stats,
        );
      }
    },
  );

  it("prunes mod combinations even when all five items are pinned", () => {
    const items = pieces.map((i) => ({
      ...i,
      inspector: { energy: { capacity: 10, used: 7 } },
    }));
    const r = req(items);
    r.draft.pins = items.map((i) => i.id);
    r.draft.allowMods = true;
    const result = solve(r);
    expect(result.complete).toBe(true);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].stats[3]).toBe(
      items.reduce((sum, i) => sum + values(i)[3] + 10, 0),
    );
    expect(result.visited).toBeLessThan(1_000);
  });
  it("labels budget-limited results", () => {
    const r = req(pool);
    r.draft.allowMods = true;
    r.draft.targets = [199, 199, 199, 199, 199, 199];
    expect(solve(r, 0).complete).toBe(false);
  });
  it.each(["legacy", "tied", "separate"])(
    "agrees with enumeration across multiple 32-bit words and a short final word (%s)",
    (mode) => {
      let seed = 102;
      const next = () => (seed = (seed * 48271) % 2147483647) % 54;
      for (let trial = 0; trial < 6; trial++) {
        const slots = SLOTS.map((_, s) =>
          Array.from({ length: s === 4 ? 69 : 2 }, (_, n) =>
            piece(s, next(), next(), s + "-" + n),
          ),
        );
        const r = req(slots.flat().reverse());
        r.offset = [0, -10, 0, 5, 0, 0];
        r.draft.priority = 3;
        const h = 100 + next(),
          g = trial % 2 ? 0 : 115 + next();
        r.draft.targets = [0, h, 0, g, 0, 0];
        if (mode !== "legacy")
          r.draft.priorities = [0, 1, 0, mode === "tied" ? 1 : 2, 0, 0];
        const expected = [];
        for (let mask = 0; mask < 16; mask++)
          for (const last of slots[4]) {
            const gear = slots.map((slot, i) =>
              i === 4 ? last : slot[(mask >> i) & 1],
            );
            const health = gear.reduce((sum, p) => sum + p.stats[1].value, -10);
            const grenade = gear.reduce((sum, p) => sum + p.stats[3].value, 5);
            const a = Math.max(0, h - health),
              b = Math.max(0, (g || 200) - grenade);
            const score =
              mode === "legacy"
                ? [a + (g ? b : 0), -Math.min(200, grenade)]
                : mode === "tied"
                  ? [Math.max(a, b), Math.min(a, b)]
                  : [a, b];
            score.push(Math.max(0, health - 200) + Math.max(0, grenade - 200));
            expected.push({ score, ids: gear.map((i) => i.id) });
          }
        expected.sort(
          (a, b) =>
            a.score[0] - b.score[0] ||
            a.score[1] - b.score[1] ||
            a.score[2] - b.score[2] ||
            a.ids.join(",").localeCompare(b.ids.join(",")),
        );
        const result = solve(r);
        expect(result.complete).toBe(true);
        expect(result.matches.map((m) => m.ids)).toEqual(
          expected.slice(0, 3).map((m) => m.ids),
        );
      }
    },
  );

  it("resolves an entire vault of score ties in item ID order without visiting every loadout", () => {
    const slots = SLOTS.map((_, s) =>
      Array.from({ length: 120 }, (_, k) =>
        piece(s, 21, 25, String(6917529450000000000n + BigInt(120 * s + k))),
      ),
    );
    const r = req(slots.flat().reverse());
    r.draft.priorities = [0, 1, 0, 1, 0, 0];
    const result = solve(r);
    expect(result.complete).toBe(true);
    expect(result.visited).toBeLessThan(2000);
    expect(result.matches.map((m) => m.ids)).toEqual(
      [0, 1, 2].map((i) => slots.map((slot, j) => slot[j === 4 ? i : 0].id)),
    );
  });

  it("keeps every attainable tied-rank improvement inside the joint point bounds", () => {
    const goals = rankedGoals({
      priority: 0,
      priorities: [1, 2, 2, 2, 3, 0],
      targets: [12, 10, 9, 8, 7, 0],
    })!;
    const cutoff = [12, 5, 7, 7, 7, 0];
    for (const integral of [false, true]) {
      const { active, mask, allowed } = goals.floors(cutoff, integral);
      expect(active).toBe(15);
      expect(mask).toBe(14);
      // A 4/4/4 gap beats 5/2/1. Requiring the cutoff's total would
      // wrongly discard it. Fractional gaps can improve by less than one.
      expect(allowed).toEqual(integral ? [0, 5, 8, 12] : [0, 5, 10, 15]);
      const step = integral ? 1 : 0.5;
      for (let x = 0; x <= 6; x += step)
        for (let y = 0; y <= x; y += step)
          for (let z = 0; z <= y; z += step) {
            if (goals.compare([12, 10 - x, 9 - y, 8 - z, 7, 0], cutoff) > 0)
              continue;
            expect(x).toBeLessThanOrEqual(allowed[1]);
            expect(x + y).toBeLessThanOrEqual(allowed[2]);
            expect(x + y + z).toBeLessThanOrEqual(allowed[3]);
          }
    }
  });

  it("allows more changes to close a shortfall and prefers fewer once targets are met", () => {
    const selected = SLOTS.map((_, i) => piece(i, 10, 10, pieces[i].id));
    const spares = SLOTS.map((_, i) => piece(i, 20, 21 + i, "spare" + i));
    const r = req([...selected, ...spares]);
    r.draft.ranking = "edits";
    r.draft.targets = [0, 70, 0, 0, 0, 0];
    const result = solve(r);
    expect(result.matches.map((m) => [m.missing, m.edits, m.stats[3]])).toEqual(
      [
        [0, 2, 79],
        [0, 2, 78],
        [0, 2, 77],
      ],
    );
  });

  it("keeps an edit that improves an earlier rank, even when cheaper builds hit every minimum", () => {
    const items = pieces.map((_, i) => ({
      ...piece(i, 20, 20),
      inspector: { energy: { capacity: 10, used: 0 } },
    }));
    const r = req(items);
    r.draft.allowMods = true;
    r.draft.targets = [0, 85, 0, 90, 0, 0];
    r.draft.priorities = [0, 2, 0, 1, 0, 0];
    r.draft.ranking = "edits";
    r.draft.selected = Object.fromEntries(items.map((i) => [i.slotName, i.id]));
    expect(solve(r).matches[0].edits).toBe(0);
    r.draft.targets[3] = 0;
    const best = solve(r).matches[0];
    expect(best.stats[3]).toBeGreaterThan(100);
    expect(best.edits).toBeGreaterThan(0);
  });
  it("reconciles the equipped baseline across classes", () => {
    for (const hero of SAMPLE.characters) {
      const gear = SAMPLE.items.filter(
        (i) => i.isEquipped && i.characterId === hero.id,
      );
      const d = baseDraft(gear, hero);
      expect(Object.keys(d.selected)).toHaveLength(8);
      expect(totals(gear, d, adjustment(hero, gear))).toEqual(values(hero));
    }
  });
  it("round trips without substituting a different copy for a missing pin", () => {
    const save = snapshot(
      "my-id",
      { ...draft, pins: [pieces[0].id] },
      equipped,
      hunter.id,
      "v1",
    );
    const [entry] = loadLibrary(JSON.stringify([save]));
    expect(restore(entry, equipped).draft).toEqual(save.draft);
    const copy = restore(
      entry,
      equipped.map((i) => (i === pieces[0] ? { ...i, id: "new" } : i)),
    );
    expect(copy.missing).toEqual([pieces[0].name]);
    expect(copy.draft.pins).toEqual([]);
    expect(() => loadLibrary("[{}]")).toThrow();
  });
});

it("matches exhaustive six-stat scoring across legal set and Exotic suffixes", () => {
  // Three wide slots exercise multiple bitset words, a partly filled last
  // word, and ceilings that depend on previously selected pieces.
  let seed = 718;
  const next = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
  const slots = SLOTS.map((_, i) =>
    Array.from({ length: i < 2 ? 1 : 33 }, (_, k) => {
      const item = piece(i, 0, 0, i + "-" + k);
      item.rarity = k % 7 === 1 ? "Exotic" : "Legendary";
      item.inspector = {
        setBonus: {
          name: k % 3 ? "A" : "B",
          equippedCount: 0,
          requiredForFull: 4,
          perks: [],
        },
      };
      item.stats = item.stats.map((stat) => ({ ...stat, value: 15 + next(5) }));
      return item;
    }),
  );
  const request = req(slots.flat());
  request.offset = [-2, 1, 0, -1, 0, 2];
  request.draft.priorities = [1, 1, 1, 1, 1, 1];
  request.draft.sets = { A: 2 };
  const expected = [];
  for (const chest of slots[2])
    for (const legs of slots[3])
      for (const mark of slots[4]) {
        const gear = [slots[0][0], slots[1][0], chest, legs, mark];
        if (
          gear.filter((i) => i.rarity === "Exotic").length > 1 ||
          gear.filter((i) => i.inspector?.setBonus?.name === "A").length < 2
        )
          continue;
        const stats = request.offset.map((n, i) =>
          gear.reduce((total, item) => total + item.stats[i].value, n),
        );
        expected.push({
          stats,
          ids: gear.map((i) => i.id),
          sorted: stats.slice().sort((a, b) => a - b),
        });
      }
  expected.sort((a, b) => {
    for (let i = 0; i < 6; i++)
      if (a.sorted[i] !== b.sorted[i]) return b.sorted[i] - a.sorted[i];
    return a.ids.join().localeCompare(b.ids.join());
  });
  const result = solve(request);
  expect(result.complete).toBe(true);
  expect(result.matches.map(({ ids, stats }) => ({ ids, stats }))).toEqual(
    expected.slice(0, 3).map(({ ids, stats }) => ({ ids, stats })),
  );
});
