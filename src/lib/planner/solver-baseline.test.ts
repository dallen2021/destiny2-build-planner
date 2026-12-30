import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SAMPLE } from "./sample";
import { adjustment, baseDraft, type Item } from "./model";
import type { Request, search, SearchSide } from "./search";

const hero = SAMPLE.characters[0];
const gear = SAMPLE.items.filter(
  (i) => i.isEquipped && i.characterId === hero.id && i.kind === "armor",
);
const helmet = gear.find((i) => i.slotName === "Helmet")!;
const spare = SAMPLE.items.find((i) => i.name === "Wormhusk Crown")!;
const rest = gear.filter((i) => i !== helmet);
const draft = { ...baseDraft(gear, hero), targets: [0, 0, 0, 125, 0, 0] };
const worker = {
  onmessage: undefined as
    | undefined
    | ((event: MessageEvent<Request | { resume: SearchSide }>) => void),
  postMessage: vi.fn<(output: ReturnType<typeof search>) => void>(),
};

beforeAll(async () => {
  vi.stubGlobal("self", worker);
  await import("./solver.worker");
});
afterAll(() => vi.unstubAllGlobals());

function run(items: Item[], overrides: Partial<Request> = {}) {
  const data: Request = {
    items,
    draft,
    cls: hero.classType,
    character: hero.id,
    offset: adjustment(hero, items),
    excluded: [],
    ...overrides,
  };
  const original = structuredClone(data);
  worker.postMessage.mockClear();
  worker.onmessage!({ data } as MessageEvent<Request>);
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(data).toEqual(original);
  return worker.postMessage.mock.calls[0][0];
}

describe("Planner worker stat coverage", () => {
  it("does not claim a Grenade target without the evidence for a negative adjustment", () => {
    // The replacement gives 129 raw points but only 119 with the equipped subclass.
    const response = run([...rest, spare], { tryId: spare.id });
    for (const result of [response.withItem, response.without]) {
      expect(result).toMatchObject({ matches: [], visited: 0 });
      expect(result?.error).toMatch(/refresh/i);
      expect(result?.error).toContain("Helmet");
    }
    const retried = run([...gear, spare], { tryId: spare.id });
    expect(retried.withItem.matches[0].stats[3]).toBe(119);
    expect(retried.withItem.matches[0].missing).toBe(6);
    expect(retried.without?.matches[0].stats[3]).toBe(110);
  });

  it("checks both hard targets and priority, and still ranks sparse armor on verified stats", () => {
    const sparse = {
      ...helmet,
      stats: helmet.stats.filter((s) => s.name !== "Grenade"),
    };
    const inventory = [...rest, sparse, spare];
    const targetOnly = run(inventory, { draft: { ...draft, priority: 1 } });
    expect(targetOnly.withItem.error).toMatch(/Grenade/);
    const targets = [0, 100, 0, 0, 0, 0];
    const priorityOnly = run(inventory, { draft: { ...draft, targets } });
    expect(priorityOnly.withItem.error).toMatch(/Grenade/);
    const valid = run(inventory, {
      draft: { ...draft, targets, priority: 1, pins: [helmet.id] },
    });
    expect(valid.withItem.matches[0].stats[1]).toBe(103);
    expect(valid.withItem.matches[0].missing).toBe(0);
  });

  it("never ranks missing targeted readings as zero on unequipped armor", () => {
    const sparse = {
      ...spare,
      stats: spare.stats.filter((s) => s.name !== "Grenade"),
    };
    const inventory = [...gear, sparse];
    const onlyHealth = { ...draft, priority: 1, targets: [0, 10, 0, 0, 0, 0] };
    for (const plan of [
      { ...draft, priority: 1 },
      { ...onlyHealth, priority: 3 },
    ]) {
      const result = run(inventory, { draft: plan });
      expect(result.withItem.matches.length).toBeGreaterThan(0);
      expect(
        result.withItem.matches.every((m) => !m.ids.includes(spare.id)),
      ).toBe(true);
      const tried = run(inventory, { draft: plan, tryId: spare.id });
      expect(tried.withItem.error).toMatch(/Grenade/);
      expect(tried.withItem.matches).toEqual([]);
      expect(tried.without?.matches[0].ids).toContain(helmet.id);
      const noAlternative = run(inventory, {
        draft: plan,
        excluded: [helmet.id],
      });
      expect(noAlternative.withItem.error).toMatch(/refresh/i);
    }
    const other = run(inventory, {
      draft: { ...onlyHealth, pins: [spare.id] },
    });
    expect(other.withItem.matches[0].ids).toContain(spare.id);
  });

  it("checks the actual equipped armor before optimizer exclusions and draft swaps", () => {
    const plan = {
      ...draft,
      selected: { ...draft.selected, Helmet: spare.id },
      excluded: [helmet.id],
    };
    const complete = run([...gear, spare], { draft: plan });
    expect(complete.withItem.matches[0].stats[3]).toBe(119);
    expect(complete.withItem.matches[0].ids).toContain(spare.id);
    expect(complete.withItem.matches[0].ids).not.toContain(helmet.id);
    const missing = run([...rest, spare], { draft: plan });
    expect(missing.withItem.matches).toEqual([]);
    expect(missing.withItem.error).toContain("Helmet");
  });

  it("does not mistake missing slot coverage on another Guardian for a problem here", () => {
    const extra = SAMPLE.items.filter(
      (i) =>
        i.kind === "armor" &&
        i.isEquipped &&
        i.characterId !== hero.id &&
        i.slotName !== "Helmet",
    );
    expect(run([...gear, ...extra]).withItem.matches[0].stats).toEqual([
      100, 103, 57, 110, 78, 25,
    ]);
    const wrong = run([...rest, spare, ...extra]);
    expect(wrong.withItem.error).toContain("Helmet");
  });

  it("retains the explicit offset for standalone requests without a Guardian binding", () => {
    const match = run([...rest, spare], {
      character: undefined,
      offset: [0, 0, 0, -10, 0, 0],
    }).withItem.matches[0];
    expect(match.stats[3]).toBe(119);
  });

  it("rejects incomplete or non-finite stat adjustments before search", () => {
    for (const offset of [
      [],
      [0, 0, 0, NaN, 0, 0],
      [0, 0, 0, Infinity, 0, 0],
    ]) {
      const { withItem } = run(gear, { offset });
      expect(withItem.matches).toEqual([]);
      expect(withItem.error).toMatch(/refresh/i);
      expect(withItem.visited).toBe(0);
    }
  });
});

it("continues just the selected comparison and drops old work on a new request", () => {
  const items = [...gear, spare];
  const options = { tryId: spare.id };
  const expected = run(items, options);
  const resume = (side: SearchSide) =>
    worker.onmessage!(new MessageEvent("message", { data: { resume: side } }));
  let now = 0;
  const time = vi
    .spyOn(performance, "now")
    .mockImplementation(() => (now += 2000));
  try {
    const stopped = run(items, options);
    expect(stopped.withItem.complete).toBe(false);
    expect(stopped.without?.complete).toBe(false);
    time.mockImplementation(() => now);
    resume("without");
    const next = worker.postMessage.mock.calls.at(-1)![0];
    expect(next.without?.complete).toBe(true);
    expect(next.without?.matches).toEqual(expected.without?.matches);
    expect(next.withItem.complete).toBe(false);
    resume("without");
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    run(gear);
    resume("withItem");
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  } finally {
    time.mockRestore();
  }
});
