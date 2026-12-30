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
function vault(perSlot: number): Request {
  let seed = 711;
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
        value: [25 + next(6), 20 + next(6), 13 + next(7), 6, 5, 5][order[i]],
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
  expect(result.visited).toBeLessThan(65_000);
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
  expect(result.visited).toBeLessThan(90_000);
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
  expect(serialize(structuredClone(projected)).length).toBeLessThan(400_000);
  // 2,715,754 visits on the previous solver. The IDs and score components
  // below come from that completed reference run, with its time limit raised.
  const result = solve(projected, 30_000);
  expect(result.complete).toBe(true);
  expect(result.visited).toBeLessThan(400_000);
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
