import { DatabaseSync } from "node:sqlite";
import { it, expect } from "vitest";
import { lookupBundle } from "./world";
import { normalizeDestinyInventory } from "../destiny/inventory";

it("looks up signed manifest IDs, resolves set perks and keeps vault slots separate from physical buckets", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const table of [
      "InventoryItem",
      "EquipableItemSet",
      "Stat",
      "InventoryBucket",
      "DamageType",
      "SandboxPerk",
    ]) {
      db.exec(
        "CREATE TABLE Destiny" +
          table +
          "Definition(id INTEGER PRIMARY KEY,json TEXT)",
      );
    }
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
