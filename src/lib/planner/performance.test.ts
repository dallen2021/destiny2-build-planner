import { createHash } from "node:crypto";
import { serialize } from "node:v8";
import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { catalogIndexBody } from "./catalog";
import { SAMPLE } from "./sample";
import { baseDraft, SLOTS, STATS, type Item } from "./model";
import { solve, type Request } from "./search";
import { solverInput } from "./solver-input";

// Stable data budgets, independent of CPU speed and concurrent test workers.
// The pinned catalog may grow, so check both absolute and relative sizes.
it("keeps the compact Database index below 1.1 MB and 300 KB gzip", () => {
  const packed = catalogIndexBody("rows1");
  expect(Buffer.byteLength(packed)).toBeLessThan(1_100_000);
  expect(gzipSync(packed).length).toBeLessThan(300_000);
  expect(packed.length).toBeLessThan(catalogIndexBody().length * 0.45);
});

it("keeps display and cosmetic payloads out of a full vault search", () => {
  const hero = SAMPLE.characters[0];
  const gear = SAMPLE.items.filter((i) => i.kind === "armor");
  const items = Array.from({ length: 350 }, (_, i) => {
    const id = String(i + 1);
    const item = gear[i % gear.length];
    return {
      ...item,
      id,
      itemInstanceId: id,
      sockets: [
        ...item.sockets,
        {
          ...item.sockets[0],
          category: "shader",
          description: "cosmetic".repeat(500),
        },
      ],
    };
  });
  for (const allowMods of [false, true]) {
    const projected = solverInput({
      items,
      cls: hero.classType,
      character: hero.id,
      draft: { ...baseDraft(items, hero), allowMods },
      excluded: [],
      offset: [0, 0, 0, 0, 0, 0],
    });
    expect(projected.items).toHaveLength(350);
    // Unlike JSON, a worker message preserves shared object references.
    expect(serialize(structuredClone(projected)).length).toBeLessThan(500_000);
    const body = JSON.stringify(projected);
    expect(body).not.toContain("cosmetic");
    expect(Buffer.byteLength(body)).toBeLessThan(
      allowMods ? 1_700_000 : 500_000,
    );
  }
});

// Reproducible slot rolls, energy budgets, and occasional Exotics. A search
// should prove the top three without approaching the full Cartesian product.
function vault(perSlot: number, seed = 711, uniform = false): Request {
  const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  const hero = SAMPLE.characters[0];
  const items = SLOTS.flatMap((slot, s) => {
    const basis = SAMPLE.items.find(
      (i) => i.isEquipped && i.characterId === hero.id && i.slotName === slot,
    )!;
    return Array.from({ length: perSlot }, (_, k): Item => {
      const id = String(6000000000000000000n + BigInt(s * perSlot + k));
      const order = STATS.map((_, i) => i);
      for (let j = order.length - 1; j > 0; j--) {
        const t = next(j + 1);
        [order[t], order[j]] = [order[j], order[t]];
      }
      const stats = STATS.map((_, i) => ({
        ...basis.stats[i],
        value: uniform
          ? [28, 23, 16, 6, 5, 5][order[i]]
          : [25 + next(6), 20 + next(6), 13 + next(7), 6, 5, 5][order[i]],
      }));
      return {
        ...basis,
        id,
        itemInstanceId: id,
        characterId: k ? null : hero.id,
        rarity: k % 11 === 8 ? "Exotic" : "Legendary",
        stats,
        isEquipped: !k,
        location: k ? "vault" : "equipped",
        inspector: { energy: { capacity: 10, used: next(5) + 4 } },
      };
    });
  });
  return {
    items,
    cls: hero.classType,
    character: hero.id,
    excluded: [],
    draft: { ...baseDraft(items, hero), allowMods: true },
    offset: [10, 10, 0, -10, 10, 0],
  };
}

it("bounds a 250-piece fewest-edits search without changing the winners", () => {
  const request = vault(50);
  request.draft.ranking = "edits";
  request.draft.targets = [90, 100, 0, 120, 0, 0];
  const result = solve(solverInput(request), 30_000);
  expect(result.complete).toBe(true);
  expect(result.visited).toBeLessThan(35_000);
  expect(result.matches.map((m) => [m.missing, m.edits, m.stats])).toEqual([
    [0, 5, [90, 102, 33, 124, 37, 49]],
    [0, 5, [90, 102, 34, 123, 36, 52]],
    [0, 5, [91, 103, 44, 122, 45, 38]],
  ]);
}, 30_000);

it("bounds simultaneous maximization of six equally ranked stats", () => {
  const request = vault(10);
  request.draft.priorities = STATS.map(() => 1);
  const result = solve(solverInput(request), 30_000);
  expect(result.complete).toBe(true);
  expect(result.visited).toBeLessThan(16_000);
  expect(result.matches.map((m) => m.stats)).toEqual([
    [82, 81, 81, 81, 82, 81],
    [81, 80, 84, 82, 84, 84],
    [81, 80, 86, 81, 84, 81],
  ]);
}, 30_000);

it("proves the top three on the 250-piece six-stat fixture", () => {
  const request = vault(50);
  request.draft.priorities = STATS.map(() => 1);
  const result = solve(solverInput(request), 30_000);
  expect(result.complete).toBe(true);
  expect(result.visited).toBeLessThan(18_000);
  expect(
    result.matches.map((m) => [m.stats, m.edits, m.moves, m.energy]),
  ).toEqual([
    [[85, 86, 83, 86, 85, 84], 9, 4, 6],
    [[86, 85, 84, 83, 85, 84], 10, 5, 5],
    [[83, 84, 84, 86, 87, 84], 10, 5, 8],
  ]);
}, 30_000);

it("proves all three six-stat builds in a 500-piece Vault", () => {
  const request = vault(100);
  request.draft.priorities = STATS.map(() => 1);
  const projected = solverInput(request);
  expect(serialize(structuredClone(projected)).length).toBeLessThan(160_000);
  // 331,242 visits in Round 1. The IDs and score components
  // below come from that completed reference run, with its time limit raised.
  const result = solve(projected, 30_000);
  expect(result.complete).toBe(true);
  expect(result.visited).toBeLessThan(80_000);
  expect(
    result.matches.map(({ ids, stats, edits, moves, energy }) => [
      ids.map((id) => Number(BigInt(id) - 6000000000000000000n)),
      stats,
      edits,
      moves,
      energy,
    ]),
  ).toEqual([
    [[13, 484, 164, 339, 291], [85, 87, 86, 84, 86, 85], 10, 5, 7],
    [[23, 437, 164, 339, 291], [85, 86, 86, 84, 86, 85], 10, 5, 8],
    [[13, 484, 134, 321, 207], [85, 85, 85, 85, 85, 84], 10, 5, 3],
  ]);
}, 30_000);

it("proves all three builds on a synthetic 1,000-piece inventory", () => {
  const request = vault(200);
  request.draft.priorities = STATS.map(() => 1);
  const projected = solverInput(request);
  expect(serialize(structuredClone(projected)).length).toBeLessThan(300_000);
  const result = solve(projected, 30_000);
  expect(result.complete).toBe(true);
  // Round 2 visited 63,352 states to return these builds.
  expect(result.visited).toBeLessThan(42_000);
  expect(
    result.matches.map(({ ids, stats, edits, moves, energy }) => [
      ids.map((id) => Number(BigInt(id) - 6000000000000000000n)),
      stats,
      edits,
      moves,
      energy,
    ]),
  ).toEqual([
    [[164, 920, 517, 621, 328], [85, 88, 86, 86, 86, 85], 10, 5, 12],
    [[134, 920, 484, 621, 357], [85, 86, 86, 88, 85, 85], 10, 5, 7],
    [[134, 920, 517, 621, 283], [85, 85, 86, 86, 86, 85], 10, 5, 6],
  ]);
}, 30_000);

it("resumes repeatedly without replaying finished branches or replacing earlier snapshots", () => {
  const request = vault(10);
  request.draft.priorities = STATS.map(() => 1);
  const input = solverInput(request);
  const reference = solve(input, 30_000);
  expect(reference.complete).toBe(true);
  let clock = 0;
  let resume: (() => ReturnType<typeof solve>) | undefined;
  const time = vi.spyOn(performance, "now").mockImplementation(() => clock++);
  try {
    // Interrupt after a few clock checks, irrespective of CPU speed.
    const first = solve(input, 3, (run) => {
      resume = run;
    });
    const snapshot = structuredClone(first);
    expect(first.complete).toBe(false);
    let result = first,
      pauses = 0;
    while (!result.complete && pauses++ < 25) {
      const earlier = result.visited;
      result = resume!();
      expect(result.visited).toBeGreaterThan(earlier);
    }
    expect(first).toEqual(snapshot);
    expect(pauses).toBeGreaterThan(2);
    expect(result.complete).toBe(true);
    expect(result.visited).toBeLessThan(reference.visited * 1.05);
    expect(result.matches).toEqual(reference.matches);
  } finally {
    time.mockRestore();
  }
}, 30_000);

it("prunes unattainable totals even when every roll has the same sum", () => {
  const request = vault(36, 711, true);
  request.draft.priorities = STATS.map(() => 1);
  const result = solve(solverInput(request), 30_000);
  expect(result.complete).toBe(true);
  // The previous search needed 1,515,403 visits to prove these exact ties.
  expect(result.visited).toBeLessThan(45_000);
  expect(
    result.matches.map(({ ids, stats, energy, edits, moves }) => [
      ids.map((id) => Number(BigInt(id) - 6000000000000000000n)),
      stats,
      energy,
      edits,
      moves,
    ]),
  ).toEqual([
    [[40, 19, 144, 103, 111], [81, 81, 81, 80, 81, 81], 7, 9, 4],
    [[51, 19, 144, 103, 111], [81, 81, 80, 81, 81, 81], 7, 9, 4],
    [[70, 0, 176, 106, 136], [81, 81, 81, 80, 81, 81], 7, 9, 4],
  ]);
}, 30_000);

// Opt in to the full comparison when updating the scorecard. Digests use
// every ordered match from the reference builds, including exact mods.
if (process.env.PLANNER_SCORECARD === "1") {
  function matrix(sizes: number[], seeds: number[], uniform = false) {
    return sizes.flatMap((n) => seeds.map((seed) => ({ n, seed, uniform })));
  }

  function replay(cases: ReturnType<typeof matrix>, digest: string) {
    const winners = [];
    const rows = [];
    let total = 0;
    for (const { n, seed, uniform } of cases) {
      const request = vault(n, seed, uniform);
      request.draft.priorities = STATS.map(() => 1);
      const projected = solverInput(request);
      const result = solve(projected, 60_000);
      expect(result.complete, n + " per slot, seed " + seed).toBe(true);
      expect(result.matches).toHaveLength(3);
      total += result.visited;
      winners.push(result.matches);
      rows.push({
        pieces: projected.items.length,
        seed,
        uniform,
        visits: result.visited,
        bytes: serialize(structuredClone(projected)).length,
      });
    }
    console.table(rows);
    console.log("Total visits", total);
    expect(
      createHash("sha256").update(JSON.stringify(winners)).digest("hex"),
    ).toBe(digest);
    return total;
  }

  it("replays the complete six-stat scorecard against Round 1", () => {
    const total = replay(
      matrix([10, 20, 30, 50, 60, 100], [711, 42, 397, 999]),
      "d1268e4c44b74211141ead483fbf4d9813db3097aa1d5365a131c71aedc5f9ed",
    );
    expect(total).toBeLessThan(1_100_000);
  }, 180_000);

  it("replays large inventories and equal-total rolls against Round 2", () => {
    const total = replay(
      [
        ...matrix([120, 160, 200], [711, 397, 42, 999]),
        ...matrix([44, 60, 80], [711], true),
      ],
      "95097dba1a049bdefc17437e7688f63d76ebacacafca350ec22e646873bfbc16",
    );
    expect(total).toBeLessThan(950_000);
  }, 180_000);
}
