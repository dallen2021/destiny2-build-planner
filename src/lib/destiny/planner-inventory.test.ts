import { expect, it } from "vitest";
import {
  normalizeDestinyInventory,
  plannerDefinitionRequest,
  collectInventoryDefinitionHashes,
  type DestinyItemDefinition,
  type DestinyProfileResponse,
} from "./inventory";

const categories = [
  "shader",
  "armor_skins",
  "Weapon_Ornament",
  "trackers",
  "memento",
  "core.gear_systems.armor_tiering.plugs.tuning.mods",
  "enhancements.v2_general",
  "enhancements.v2_arms",
  "weapon_perks",
  undefined,
];
const definitions: Record<number, DestinyItemDefinition> = {
  1: { itemType: 2, inventory: { bucketTypeHash: 3448274439 } },
  2: { itemType: 3, inventory: { bucketTypeHash: 1498876634 } },
  3: { itemType: 16, inventory: { bucketTypeHash: 3284755031 } },
  4: {
    itemTypeDisplayName: "Enhanced Trait",
    investmentStats: [
      { statTypeHash: 392767087, value: 0 },
      { statTypeHash: 1943323491, value: -5 },
      { statTypeHash: 1735777505, value: 5, isConditionallyActive: true },
      { statTypeHash: 3578062600, value: 8 },
    ],
  },
};
categories.forEach((plugCategoryIdentifier, i) => {
  definitions[10 + i] = { plug: { plugCategoryIdentifier } };
});
function makeProfile(): DestinyProfileResponse {
  const sockets = [
    ...categories.map((_, i) => ({ plugHash: 10 + i, isVisible: true })),
    { plugHash: 16, isVisible: false },
    { isVisible: false },
    { isVisible: true },
  ];
  const plugs = Object.fromEntries(
    sockets.map((_, i) => [
      i,
      [
        { plugItemHash: 4, enabled: false, canInsert: true },
        {},
        { plugItemHash: 4, canInsert: true },
        { plugItemHash: 55 },
      ],
    ]),
  );
  const components = <T>(v: T) =>
    Object.fromEntries(["a", "b", "c"].map((id) => [id, v]));
  return {
    characterEquipment: {
      data: { guardian: { items: [{ itemInstanceId: "a", itemHash: 1 }] } },
    },
    profileInventory: {
      data: { items: [{ itemInstanceId: "b", itemHash: 2 }] },
    },
    characterInventories: {
      data: { guardian: { items: [{ itemInstanceId: "c", itemHash: 3 }] } },
    },
    itemComponents: {
      sockets: { data: components({ sockets }) },
      reusablePlugs: { data: components({ plugs }) },
    },
  };
}

it("matches the former inventory response, including order, empty sockets and installed plugs", () => {
  const profile = makeProfile();
  const full = normalizeDestinyInventory(profile, definitions);
  const expected = structuredClone(full);
  for (const item of expected.items)
    for (const s of item.sockets)
      if (
        !s.isVisible ||
        /shader|ornament|skin|tracker|memento/i.test(s.category ?? "") ||
        (item.kind === "armor" && !s.category?.match(/tuning.mods|v2_general/))
      ) {
        s.reusablePlugs = [];
        s.reusablePlugHashes = [];
      }
  const actual = normalizeDestinyInventory(profile, definitions, "planner");
  expect(actual).toStrictEqual(expected);
  expect(JSON.stringify(actual) === JSON.stringify(expected)).toBe(true);
  expect(full.items[0].sockets[0].reusablePlugHashes).toEqual([4, 4, 55]);
  const kept = actual.items[0].sockets[6];
  expect(kept.reusablePlugHashes).toEqual([4, 4, 55]);
  expect(kept.reusablePlugs[0]).toMatchObject({
    isEnabled: false,
    canInsert: false,
    enhanced: true,
    changes: { Health: 0, Class: -5 },
    investments: { 1943323491: -5 },
  });
  expect(kept.reusablePlugs[1].canInsert).toBe(true);
  expect(kept.reusablePlugs[2].name).toBe("Plug 55");
  expect(actual.items.find((i) => i.id === "c")?.sockets[0].isEnabled).toBe(
    false,
  );
});

it("excludes cosmetic-only pools before manifest lookup without losing shared or unknown alternatives", () => {
  const profile = makeProfile();
  const plugs = profile.itemComponents!.reusablePlugs!.data!.b.plugs!;
  for (let i = 0; i < 5; i++) {
    plugs[i] = Array.from({ length: 200 }, (_, j) => ({
      plugItemHash: 1000 + i * 200 + j,
    }));
  }
  // One cosmetic option is also needed by a perk socket. Keep the
  // definition even when another reference to it has been skipped.
  plugs[8] = [{ plugItemHash: 1001 }, { plugItemHash: 16 }];
  plugs[9] = [{ plugItemHash: 3000 }];
  plugs[12] = [{ plugItemHash: 3001 }];
  const all = collectInventoryDefinitionHashes(profile, "planner");
  const request = plannerDefinitionRequest(profile);
  const select = (ids: number[]) =>
    Object.fromEntries(
      ids.filter((id) => definitions[id]).map((id) => [id, definitions[id]]),
    );
  const initial = select(request.base);
  const more = request.additional(initial);
  expect(more).toEqual([4, 55, 1001, 3000, 3001]);
  expect(request.hashes.size).toBe(all.length - 999);
  expect([...request.hashes]).toEqual([...request.base, ...more]);
  const available = Object.fromEntries(
    all.map((id) => [
      id,
      definitions[id] ?? { displayProperties: { name: "Plug #" + id } },
    ]),
  );
  const filtered = Object.fromEntries(
    [...request.hashes].map((id) => [id, available[id]]),
  );
  expect(normalizeDestinyInventory(profile, filtered, "planner")).toStrictEqual(
    normalizeDestinyInventory(profile, available, "planner"),
  );
  delete initial[10];
  expect(plannerDefinitionRequest(profile).additional(initial)).toContain(1000);
});

it("never looks up unused cosmetic alternatives in a planner response", () => {
  const profile = makeProfile();
  const plugs = profile.itemComponents!.reusablePlugs!.data!.a.plugs!;
  plugs["0"] = Array.from({ length: 500 }, () => ({ plugItemHash: 100 }));
  let reads = 0;
  const defs = {
    ...definitions,
    get 100() {
      reads++;
      return {};
    },
  };
  normalizeDestinyInventory(profile, defs, "planner");
  expect(reads).toBe(0);
  const full = normalizeDestinyInventory(profile, defs);
  expect(full.items[0].sockets[0].reusablePlugs).toHaveLength(500);
  expect(reads).toBe(1);
});

it("reads each reusable definition once per sync and keeps placement state per copy", () => {
  const profile = makeProfile();
  let reads = 0;
  let name = "Original";
  const defs = {
    ...definitions,
    get 4() {
      reads++;
      return { ...definitions[4], displayProperties: { name } };
    },
  };
  const sync = () => normalizeDestinyInventory(profile, defs, "planner").items;
  const first = sync();
  expect(reads).toBe(1);
  const [disabled, enabled] = first[0].sockets[6].reusablePlugs;
  expect(disabled).toMatchObject({
    index: 6,
    isEnabled: false,
    canInsert: false,
  });
  expect(enabled).toMatchObject({ index: 6, isEnabled: true, canInsert: true });
  expect(Object.isFrozen(enabled.changes)).toBe(true);
  expect(Object.isFrozen(enabled.investments)).toBe(true);
  expect(first[1].sockets[5].reusablePlugs[1]).toMatchObject({
    index: 5,
    canInsert: true,
  });
  expect(first[0].sockets[5].reusablePlugs[1]).not.toBe(
    first[1].sockets[5].reusablePlugs[1],
  );
  name = "Updated";
  expect(sync()[0].sockets[6].reusablePlugs[1].name).toBe("Updated");
  expect(reads).toBe(2);
  expect(enabled.name).toBe("Original");
});

it("resolves a set once and counts distinct equipped slots separately per Guardian", () => {
  let reads = 0;
  const make = (itemHash: number, itemInstanceId: string) => ({
    itemHash,
    itemInstanceId,
  });
  const profile = {
    characterEquipment: {
      data: {
        one: { items: [make(1, "a"), make(2, "b")] },
        two: { items: [make(1, "c"), make(3, "d")] },
      },
    },
    profileInventory: { data: { items: [make(3, "vault")] } },
  };
  const helmet = { itemType: 2, inventory: { bucketTypeHash: 3448274439 } };
  const definitions = {
    inventoryItems: {
      1: helmet,
      2: helmet,
      3: { itemType: 2, inventory: { bucketTypeHash: 3551918588 } },
    },
    equipableItemSets: {
      17: {
        setItems: [1, 1, 2, 3],
        setPerks: [
          { requiredSetCount: 2, sandboxPerkHash: 18 },
          { sandboxPerkHash: 19 },
          { requiredSetCount: 0 },
        ],
      },
    },
    sandboxPerks: {
      get 18() {
        reads++;
        return { displayProperties: { name: "Pair" } };
      },
    },
  };
  const result = normalizeDestinyInventory(profile, definitions, "planner");
  expect(reads).toBe(1);
  const bonuses = result.items.map((i) => i.inspector!.setBonus!);
  expect(bonuses.map((s) => s.equippedCount)).toEqual([1, 1, 2, 2, 0]);
  expect(bonuses.map((s) => s.perks.map((p) => p.active))).toEqual([
    [false],
    [false],
    [true],
    [true],
    [false],
  ]);
  expect(bonuses[0].perks[0]).not.toBe(bonuses[1].perks[0]);
});

it("reads stat metadata once per kind, group and refresh while keeping independent values", () => {
  let reads = 0;
  const scale = {
    statHash: 392767087,
    maximumValue: 100,
    displayAsNumeric: false,
    displayInterpolation: [
      { value: 0, weight: 40 },
      { value: 100, weight: 140 },
    ],
  };
  const defs = {
    inventoryItems: {
      1: { ...definitions[1], stats: { statGroupHash: 7 } },
      2: { ...definitions[2], stats: { statGroupHash: 7 } },
      3: { ...definitions[2], stats: { statGroupHash: 8 } },
    },
    statGroups: {
      7: {
        get scaledStats() {
          reads++;
          return [scale];
        },
      },
      8: {
        scaledStats: [{ ...scale, maximumValue: 75, displayAsNumeric: true }],
      },
    },
    stats: { 392767087: { displayProperties: { name: "Test stat" } } },
  };
  const items = [1, 2, 2, 3].map((itemHash, i) => ({
    itemHash,
    itemInstanceId: String(i + 1),
  }));
  const profile = {
    profileInventory: { data: { items } },
    itemComponents: {
      stats: {
        data: Object.fromEntries(
          items.map(({ itemInstanceId }, i) => [
            itemInstanceId,
            { stats: { 392767087: { value: 41 + i } } },
          ]),
        ),
      },
    },
  };
  const sync = () =>
    normalizeDestinyInventory(profile, defs, "planner").items.map(
      (i) => i.stats[0],
    );
  const stats = sync();
  expect(reads).toBe(2);
  expect(stats.map((s) => [s.value, s.name, s.maximum, s.display])).toEqual([
    [41, "Health", 100, "bar"],
    [42, "Test stat", 140, "bar"],
    [43, "Test stat", 140, "bar"],
    [44, "Test stat", 75, "number"],
  ]);
  expect(stats[1]).not.toBe(stats[2]);
  defs.stats[392767087].displayProperties.name = "Revised";
  expect(sync()[1].name).toBe("Revised");
  expect(reads).toBe(4);
  expect(stats[1].name).toBe("Test stat");
});
