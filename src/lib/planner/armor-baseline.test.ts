import { describe, expect, it } from "vitest";
import {
  normalizeDestinyInventory,
  type DestinyDefinitionBundle,
  type DestinyProfileResponse,
} from "../destiny/inventory";
import { SAMPLE } from "./sample";
import {
  SLOTS,
  STATS,
  adjustment,
  armorBaseline,
  armorGoalStatus,
  armorProjection,
  applyItem,
  baseDraft,
  eligible,
  options,
  totals,
  values,
  type Item,
} from "./model";
import { solve } from "./search";
import { reconcileBuild, snapshot } from "./library";

const hunter = SAMPLE.characters[0];
const worn = SAMPLE.items.filter(
  (i) => i.isEquipped && i.characterId === hunter.id && i.kind === "armor",
);
const helmet = worn.find((i) => i.slotName === "Helmet")!;
const rest = worn.filter((i) => i !== helmet);
const spare = SAMPLE.items.find(
  (i) => i.classType === hunter.classType && i.name === "Wormhusk Crown",
)!;
const full = [10, 10, 0, -10, 10, 0];
const zero = STATS.map(() => 0);
const initial = baseDraft(SAMPLE.items, hunter, true);

describe("Character adjustment during inventory refreshes", () => {
  it("checks each proposed set separately and retains the signed character offset", () => {
    const baseline = armorBaseline(hunter, worn);
    const draft = { ...initial, targets: [0, 100, 0, 125, 0, 0] };
    const row = spare.stats.find((s) => s.name === "Grenade")!;
    const restStats = spare.stats.filter((s) => s !== row);
    for (const stats of [
      restStats,
      [...spare.stats, row],
      [...restStats, { ...row, hash: 1 }],
      [...restStats, { ...row, value: NaN }],
    ]) {
      const candidate = armorProjection(baseline, [
        ...rest,
        { ...spare, stats },
      ]);
      expect(candidate.complete).toBe(false);
      expect(candidate.rows[3]).toMatchObject({
        adjustment: -10,
        unverifiedDraftSlots: ["Helmet"],
      });
      expect(candidate.offset).toEqual(full);
      expect(armorGoalStatus(candidate, draft).unverifiedTargets).toEqual([
        "Grenade",
      ]);
      expect(armorGoalStatus(baseline, draft).canOptimize).toBe(true);
    }
    const known = armorProjection(baseline, [
      ...rest,
      { ...spare, stats: [...restStats, { ...row, value: 0 }] },
    ]);
    expect(known.complete).toBe(true);
    expect(armorGoalStatus(known, draft).canVerifyTargets).toBe(true);
    expect(
      armorProjection(baseline, rest).rows.every((row) =>
        row.unverifiedDraftSlots.includes("Helmet"),
      ),
    ).toBe(true);
  });

  it("does not credit the missing Nighthawk to Wormhusk Crown or report a false optimizer match", () => {
    const draft = applyItem(initial, spare);
    draft.targets = [120, 0, 0, 0, 0, 0];
    const items = [...rest, spare];
    const estimate = adjustment(hunter, rest);
    const search = (offset: number[]) =>
      solve({
        items,
        draft,
        offset,
        character: hunter.id,
        cls: hunter.classType,
        excluded: [],
      }).matches[0];
    expect(search(estimate).missing).toBeGreaterThan(0);
    expect(estimate).toEqual(zero);
    expect(totals(items, draft, estimate)[0]).toBe(82);
    const complete = search(adjustment(hunter, worn));
    expect(complete.stats[0]).toBe(92);
    expect(complete.missing).toBe(28);
  });

  it.each(SLOTS)(
    "does not turn absent %s stats into a bonus on a restored draft",
    (slot) => {
      const entry = snapshot(
        "saved",
        initial,
        SAMPLE.items,
        hunter.id,
        SAMPLE.manifestVersion,
      );
      const missing = worn.find((i) => i.slotName === slot)!;
      const partial = SAMPLE.items.filter((i) => i !== missing);
      const opened = reconcileBuild(entry, {
        ...SAMPLE,
        partial: true,
        items: partial,
      });
      const equipped = partial.filter(
        (i) => i.isEquipped && i.characterId === hunter.id,
      );
      const offset = adjustment(hunter, equipped);
      const points = totals(opened.gear, opened.active, offset);
      const expected = values(hunter).map(
        (n, i) => n - full[i] - values(missing)[i],
      );
      expect(points).toEqual(expected);
      expect(offset).toEqual(zero);
      const retried = reconcileBuild(entry, SAMPLE, opened.plan);
      expect(
        totals(retried.gear, retried.active, adjustment(hunter, worn)),
      ).toEqual(values(hunter));
    },
  );

  it("never credits a whole character sheet when the equipment component is empty", () => {
    expect(adjustment(hunter, [])).toEqual(zero);
  });

  it.each(SAMPLE.characters)(
    "isolates $className from inventory order, vault gear and other Guardians",
    (character) => {
      expect(adjustment(character, SAMPLE.items.slice().reverse())).toEqual(
        full,
      );
    },
  );

  it("withholds only the uncertain stat, including when its real adjustment is negative", () => {
    const sparse = {
      ...helmet,
      stats: helmet.stats.filter((s) => s.name !== "Grenade"),
    };
    expect(adjustment(hunter, [...rest, sparse])).toEqual([
      10, 10, 0, 0, 10, 0,
    ]);
    expect(options(sparse, true)).toHaveLength(1);
  });

  it("does not count a conflicting slot or instance twice in previews", () => {
    const duplicate = { ...helmet, id: "other", itemInstanceId: "other" };
    const conflict = [...worn, duplicate];
    expect(totals(conflict, initial, zero)).toEqual(
      totals(rest, initial, zero),
    );
    expect(adjustment(hunter, conflict)).toEqual(zero);
    const reused = [
      ...rest,
      { ...helmet, id: rest[0].id, itemInstanceId: rest[0].id },
    ];
    expect(totals(reused, initial, zero)).toEqual(
      totals(rest.slice(1), initial, zero),
    );
    expect(adjustment(hunter, reused)).toEqual(zero);
  });

  it("requires an equipped instance for this Guardian in each slot", () => {
    const cases: Partial<Item>[] = [
      { itemInstanceId: null },
      { itemInstanceId: "0", id: "0" },
      { itemInstanceId: "impostor" },
      { characterId: SAMPLE.characters[1].id },
      { classType: 2 },
      { location: "postmaster" },
      { isEquipped: false },
    ];
    for (const patch of cases) {
      expect(
        adjustment(hunter, [...rest, { ...helmet, ...patch }]),
        JSON.stringify(patch),
      ).toEqual(zero);
    }
  });
});

describe("Per-stat evidence", () => {
  it("withholds the target verdict even when only the character total is absent", () => {
    const character = {
      ...hunter,
      stats: hunter.stats.filter((s) => s.name !== "Grenade"),
    };
    const draft = {
      ...applyItem(initial, spare),
      targets: [0, 0, 0, 125, 0, 0],
    };
    const partial = armorBaseline(character, worn);
    // The numeric fallback clears 125 but the real adjustment lowers it to 119.
    expect(totals([...rest, spare], draft, partial.offset)[3]).toBe(129);
    expect(armorGoalStatus(partial, draft)).toEqual({
      canVerifyTargets: false,
      canOptimize: false,
      unverifiedTargets: ["Grenade"],
      unverifiedPriority: "Grenade",
    });
    expect(armorGoalStatus(partial, { ...draft, priority: 0 })).toMatchObject({
      canVerifyTargets: false,
      canOptimize: false,
      unverifiedPriority: null,
    });
    const refreshed = armorBaseline(hunter, worn);
    expect(armorGoalStatus(refreshed, draft)).toEqual({
      canVerifyTargets: true,
      canOptimize: true,
      unverifiedTargets: [],
      unverifiedPriority: null,
    });
    expect(totals([...rest, spare], draft, refreshed.offset)[3]).toBe(119);
  });

  it("can verify a Health target independently of a missing priority stat", () => {
    const partial = armorBaseline(hunter, [
      ...rest,
      { ...helmet, stats: helmet.stats.filter((s) => s.name !== "Grenade") },
    ]);
    const targets = [0, 100, 0, 0, 0, 0];
    expect(armorGoalStatus(partial, { targets, priority: 3 })).toEqual({
      canVerifyTargets: true,
      canOptimize: false,
      unverifiedTargets: [],
      unverifiedPriority: "Grenade",
    });
    expect(armorGoalStatus(partial, { targets, priority: 1 })).toMatchObject({
      canVerifyTargets: true,
      canOptimize: true,
    });
  });

  it("distinguishes an observed zero adjustment, signed penalties and an unknown adjustment", () => {
    const baseline = armorBaseline(hunter, SAMPLE.items);
    expect(baseline.complete).toBe(true);
    expect(baseline.offset).toEqual(full);
    expect(baseline.rows.map((r) => r.name)).toEqual(STATS);
    expect(baseline.rows[2]).toMatchObject({
      name: "Class",
      reported: 57,
      armor: 57,
      adjustment: 0,
    });
    expect(baseline.rows[3]).toEqual({
      name: "Grenade",
      reported: 110,
      armor: 120,
      adjustment: -10,
      unverifiedSlots: [],
    });
    const partial = armorBaseline(hunter, rest);
    expect(partial.complete).toBe(false);
    expect(partial.rows[3]).toEqual({
      name: "Grenade",
      reported: 110,
      armor: null,
      adjustment: null,
      unverifiedSlots: ["Helmet"],
    });
  });

  it("withholds only affected columns for corrupt or missing character stats", () => {
    const health = hunter.stats.find((s) => s.name === "Health")!;
    const remaining = hunter.stats.filter((s) => s !== health);
    for (const changes of [
      [],
      [health, health],
      [{ ...health, hash: 1 }],
      [{ ...health, value: Infinity }],
      [{ ...health, value: NaN }],
      [{ ...health, value: 2.5 }],
      [{ ...health, value: 2 ** 31 }],
      [{ ...health, value: -(2 ** 31) - 1 }],
    ]) {
      const report = armorBaseline(
        { ...hunter, stats: [...remaining, ...changes] },
        worn,
      );
      expect(report.complete).toBe(false);
      expect(report.offset).toEqual([10, 0, 0, -10, 10, 0]);
      expect(report.rows[1]).toEqual({
        name: "Health",
        reported: null,
        armor: 93,
        adjustment: null,
        unverifiedSlots: [],
      });
    }
  });

  it("preserves legacy name-based ranking without inferring an adjustment from an unknown hash", () => {
    const legacy = {
      ...helmet,
      stats: helmet.stats.map((s) =>
        s.name === "Health" ? { ...s, hash: 1 } : s,
      ),
    };
    const sparse = {
      ...legacy,
      stats: legacy.stats.filter((s) => s.name === "Health"),
    };
    expect(eligible(sparse, hunter.classType)).toBe(true);
    expect(values(sparse)[1]).toBe(5);
    expect(options(legacy, true)).toHaveLength(1);
    expect(
      armorBaseline(hunter, [...rest, legacy]).rows[1].adjustment,
    ).toBeNull();
  });

  it("keeps ambiguous and invalid item stats out of totals and simulated mods", () => {
    const health = helmet.stats.find((s) => s.name === "Health")!;
    const remaining = helmet.stats.filter((s) => s !== health);
    for (const changes of [
      [health, { ...health, value: 55 }],
      [{ ...health, hash: helmet.stats.find((s) => s.name === "Melee")!.hash }],
      [{ ...health, value: Infinity }],
      [{ ...health, value: NaN }],
      [{ ...health, value: 2.5 }],
    ]) {
      const item = { ...helmet, stats: [...remaining, ...changes] };
      const report = armorBaseline(hunter, [...rest, item]);
      expect(report.offset).toEqual([10, 0, 0, -10, 10, 0]);
      expect(report.rows[1].unverifiedSlots).toEqual(["Helmet"]);
      expect(values(item)[1]).toBe(0);
      expect(options(item, true)).toHaveLength(1);
      expect(totals([item], initial, zero)[1]).toBe(0);
    }
  });
});

// Pass the actual profile shape through the production normalizer. The
// character sheet can arrive even when an armor definition or stat is absent.
function profileFixture() {
  const inventoryItems: DestinyDefinitionBundle["inventoryItems"] = {};
  const data: Record<string, { stats: Record<string, { value: number }> }> = {};
  const items = worn.map((item, index) => {
    const itemInstanceId = String(500 + index);
    inventoryItems[item.itemHash] = {
      classType: 1,
      itemType: 2,
      inventory: { bucketTypeHash: item.bucketHash! },
      displayProperties: { name: item.name },
    };
    data[itemInstanceId] = {
      stats: Object.fromEntries(
        item.stats.map((s) => [s.hash, { value: s.value }]),
      ),
    };
    return { itemHash: item.itemHash, itemInstanceId };
  });
  const stats = Object.fromEntries(hunter.stats.map((s) => [s.hash, s.value]));
  const profile: DestinyProfileResponse = {
    characters: {
      data: { "101": { characterId: "101", classType: 1, stats } },
    },
    characterEquipment: { data: { "101": { items } } },
    itemComponents: { stats: { data } },
  };
  const helmetId = items.find(
    (i) => i.itemHash === helmet.itemHash,
  )!.itemInstanceId;
  function read() {
    const inventory = normalizeDestinyInventory(profile, { inventoryItems });
    return armorBaseline(inventory.characters[0], inventory.items);
  }
  return { read, inventoryItems, stats, data, helmetId };
}

describe("Normalized inventory evidence", () => {
  it("keeps reported zeroes while a missing row waits for the next refresh", () => {
    const { read, data, stats, helmetId } = profileFixture();
    const hash = helmet.stats.find((s) => s.name === "Health")!.hash;
    const rows = data[helmetId].stats;
    expect(read().offset).toEqual(full);
    const original = rows[hash];
    delete rows[hash];
    expect(read().rows[1]).toMatchObject({
      armor: null,
      reported: 103,
      adjustment: null,
      unverifiedSlots: ["Helmet"],
    });
    rows[hash] = { value: 0 };
    stats[hash] = 98;
    expect(read().rows[1]).toMatchObject({
      armor: 88,
      reported: 98,
      adjustment: 10,
      unverifiedSlots: [],
    });
    rows[hash] = original;
    stats[hash] = 103;
    expect(read().offset).toEqual(full);
  });

  it("withholds offsets when an equipped definition disappears, and recovers without cached assumptions", () => {
    const { read, inventoryItems } = profileFixture();
    const definition = inventoryItems[helmet.itemHash];
    delete inventoryItems[helmet.itemHash];
    expect(read().offset).toEqual(zero);
    expect(read().rows.every((s) => s.unverifiedSlots.includes("Helmet"))).toBe(
      true,
    );
    inventoryItems[helmet.itemHash] = definition;
    expect(read().offset).toEqual(full);
  });
});
