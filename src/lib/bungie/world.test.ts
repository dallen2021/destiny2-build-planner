import { DatabaseSync } from "node:sqlite";
import { it, expect, vi } from "vitest";
import {
  createBundleReader,
  lookupBundle,
  readWorld,
  currentWorld,
} from "./world";
import * as database from "./manifest-database";
import * as catalog from "./manifest";
import { normalizeDestinyInventory } from "../destiny/inventory";

function manifest() {
  const db = new DatabaseSync(":memory:");
  for (const table of [
    "InventoryItem",
    "EquipableItemSet",
    "Stat",
    "InventoryBucket",
    "DamageType",
    "SandboxPerk",
    "StatGroup",
  ])
    db.exec(
      "CREATE TABLE Destiny" +
        table +
        "Definition(id INTEGER PRIMARY KEY,json TEXT)",
    );
  return db;
}

it("reuses only requested public definitions and isolates different manifest handles", () => {
  const first = manifest(),
    second = manifest();
  try {
    const hash = 0xffffffff;
    const insert = (db: DatabaseSync, name: string) =>
      db.prepare("INSERT INTO DestinyInventoryItemDefinition VALUES(-1,?)").run(
        JSON.stringify({
          displayProperties: { name },
          stats: { statGroupHash: 22 },
        }),
      );
    insert(first, "Before");
    insert(second, "After");
    first.exec(
      `INSERT INTO DestinyStatGroupDefinition VALUES (22,'{"scaledStats":[]}')`,
    );
    const read = createBundleReader(first);
    first.exec("INSERT INTO DestinyStatDefinition VALUES (33,'{}')");
    const cold = read([hash, 1001]);
    const warm = read([hash, hash]);
    expect(warm).toEqual(cold);
    expect(warm.stats).toBe(cold.stats);
    expect(warm.stats?.[33]).toBeUndefined();
    expect(createBundleReader(first)([]).stats?.[33]).toEqual({});
    expect(warm.inventoryItems[hash]).toBe(cold.inventoryItems[hash]);
    expect(warm.statGroups?.[22]).toEqual({ scaledStats: [] });
    delete cold.inventoryItems[hash];
    expect(read([hash]).inventoryItems[hash]?.displayProperties?.name).toBe(
      "Before",
    );
    expect(read([1001])).toMatchObject({ inventoryItems: {} });
    expect(read([]).statGroups).toBeUndefined();
    expect(
      createBundleReader(second)([hash]).inventoryItems[hash].displayProperties
        ?.name,
    ).toBe("After");
  } finally {
    first.close();
    second.close();
  }
});

it("loads dependent definitions from the same index before assembling stat groups", () => {
  const db = manifest();
  try {
    db.exec(`INSERT INTO DestinyInventoryItemDefinition VALUES
      (1, '{"plug":{"plugCategoryIdentifier":"shader"}}'),
      (2, 'unused invalid json'),
      (-1, '{"stats":{"statGroupHash":22}}');
      INSERT INTO DestinyStatGroupDefinition VALUES (22,'{"scaledStats":[]}');`);
    const read = createBundleReader(db);
    const result = read([1], (items) => {
      expect(Object.keys(items)).toEqual(["1"]);
      return items[1].plug?.plugCategoryIdentifier === "shader"
        ? [0xffffffff]
        : [2, 0xffffffff];
    });
    expect(Object.keys(result.inventoryItems)).toEqual(["1", "4294967295"]);
    expect(result.statGroups?.[22]).toEqual({ scaledStats: [] });
    expect(read([1]).statGroups).toBeUndefined();
  } finally {
    db.close();
  }
});

it("evicts cold definitions without losing requested rows or a recent hit", () => {
  const db = manifest();
  try {
    const add = db.prepare(
      "INSERT INTO DestinyInventoryItemDefinition VALUES (?,?)",
    );
    const ids = Array.from({ length: 8192 }, (_, i) => i + 1);
    for (const i of [...ids, 8193]) add.run(i, JSON.stringify({ itemType: i }));
    const read = createBundleReader(db);
    const { inventoryItems: items } = read(ids);
    expect(Object.keys(items)).toHaveLength(ids.length);
    read([1, 8193]);
    const next = read([1, 2]);
    expect(next.inventoryItems[1]).toBe(items[1]);
    expect(next.inventoryItems[2]).not.toBe(items[2]);
    expect(next.inventoryItems[2]).toEqual(items[2]);
  } finally {
    db.close();
  }
});

it("looks up signed manifest IDs, resolves set perks and keeps vault slots separate from physical buckets", () => {
  const db = manifest();
  try {
    const hash = 4294967295;
    db.prepare("INSERT INTO DestinyInventoryItemDefinition VALUES(-1,?)").run(
      JSON.stringify({
        displayProperties: { name: "Example" },
        itemType: 2,
        inventory: { bucketTypeHash: 3448274439 },
      }),
    );
    db.prepare("INSERT INTO DestinyEquipableItemSetDefinition VALUES(2,?)").run(
      JSON.stringify({
        displayProperties: { name: "Test" },
        setItems: [hash],
        setPerks: [{ requiredSetCount: 2, sandboxPerkHash: 55 }],
      }),
    );
    db.prepare("INSERT INTO DestinySandboxPerkDefinition VALUES(55,?)").run(
      JSON.stringify({ displayProperties: { name: "Perk" } }),
    );
    const bundle = lookupBundle(db, [hash, 1010]);
    expect(Object.keys(bundle.inventoryItems)).toEqual([String(hash)]);
    expect(bundle.sandboxPerks?.["55"]?.displayProperties?.name).toBe("Perk");
    const item = { itemHash: hash, bucketHash: 138197802, itemInstanceId: "1" };
    const inventory = normalizeDestinyInventory(
      {
        profileInventory: { data: { items: [item] } },
        characterEquipment: {
          data: {
            guardian: {
              items: [
                {
                  ...item,
                  bucketHash: 3448274439,
                  itemInstanceId: "2",
                  overrideStyleItemHash: 11,
                },
              ],
            },
          },
        },
        characterRenderData: {
          data: {
            guardian: {
              peerView: {
                equipment: [{ itemHash: 11, dyes: [{ dyeHash: 9 }] }],
              },
            },
          },
        },
      },
      bundle,
    );
    expect(inventory.items[0].appliedDyes).toEqual([9]);
    expect(inventory.items[1]).toMatchObject({
      location: "vault",
      slotName: "Helmet",
      inspector: { setBonus: { name: "Test" } },
    });
    expect(inventory.items[1].appliedDyes).toBeUndefined();
  } finally {
    db.close();
  }
});

it("times cold, joined, warm and stale lookups without sharing request measurements", async () => {
  const db = manifest();
  for (const table of [
    "InventoryItem",
    "EquipableItemSet",
    "Stat",
    "InventoryBucket",
    "DamageType",
    "SandboxPerk",
  ])
    db.exec("INSERT INTO Destiny" + table + "Definition VALUES(1,'{}')");
  const versions = vi.spyOn(catalog, "getDestinyManifest").mockResolvedValue({
    version: "first",
    mobileWorldContentPaths: {
      en: "/common/destiny2_content/sqlite/en/example",
    },
  });
  const open = vi.spyOn(database, "openManifestDatabase").mockResolvedValue(db);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("fixture")));
  const owner = vi.fn(),
    joined = vi.fn(),
    warm = vi.fn(),
    stale = vi.fn();
  const phases = (observer: typeof owner) =>
    observer.mock.calls.map(([phase]) => phase);
  try {
    const [first, second] = await Promise.all([
      readWorld("key", [1], undefined, owner),
      readWorld("key", [1], undefined, joined),
    ]);
    expect(first).toEqual(second);
    expect(phases(owner)).toEqual([
      "manifest_version",
      "manifest_headers",
      "manifest_open",
      "manifest_prepare",
      "definitions",
    ]);
    expect(phases(joined)).toEqual(["manifest_wait", "definitions"]);
    await readWorld("key", [1], undefined, warm);
    expect(phases(warm)).toEqual(["manifest_hit", "definitions"]);
    expect(open).toHaveBeenCalledOnce();
    versions.mockRejectedValue(new Error("offline"));
    expect((await readWorld("key", [1], undefined, stale)).stale).toBe(true);
    expect(phases(stale)).toEqual(["manifest_stale", "definitions"]);
    await expect(currentWorld("key", "first")).rejects.toThrow("offline");
    for (const observer of [owner, joined, warm, stale])
      for (const [, duration] of observer.mock.calls)
        expect(duration).toBeGreaterThanOrEqual(0);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    db.close();
  }
});
