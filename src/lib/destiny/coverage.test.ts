import { expect, it } from "vitest";
import {
  collectInventoryDefinitionHashes,
  normalizeDestinyInventory as normalize,
  type DestinyDefinitionBundle,
  type DestinyItemDefinition,
  type DestinyProfileResponse,
} from "./inventory";
import { materialCounts } from "./materials";
import { itemSpace } from "./item-space";
import { gearPower } from "./power";
import { SAMPLE } from "../planner/sample";
import { armorHashes, equippedFonts } from "../planner/gear";
import { armorPool } from "../planner/armor-pool";
import { baseDraft, SLOTS, WEAPONS } from "../planner/model";

const vault = 138197802,
  account = 1469714392;
const item = (
  name: string,
  bucketTypeHash: number,
  itemType: number,
  cap = 1,
  kind = "Material",
): DestinyItemDefinition => ({
  displayProperties: { name },
  inventory: { bucketTypeHash, maxStackSize: cap },
  itemType,
  itemTypeDisplayName: kind,
});
it("counts physical vault slots from the General bucket, preserves currencies and splits real stack locations", () => {
  const defs: DestinyDefinitionBundle = {
    buckets: {
      [vault]: { hash: vault, location: 2, scope: 1, itemCount: 1300 },
      [account]: { hash: account, location: 0, scope: 1 },
      3313201758: { hash: 3313201758, location: 0, scope: 1 },
    },
    inventoryItems: {
      1: item("Gun", 1498876634, 3),
      1633854071: item("Dark Fragment", account, 0, 200, "Currency"),
      3702027555: item("Spoils of Conquest", account, 0, 240, "Currency"),
      3853748946: item("Enhancement Core", account, 0, 9999),
      1277677855: item("Scout Report: EDZ", account, 9, 250, "Consumable"),
      353704689: item("Ascendant Alloy", account, 0, 50),
      1409366784: item("Burning Red", 3313201758, 19),
      3298761640: item("Drop Pod Payback", 3683254069, 29),
    },
  };
  const stack = (itemHash: number, quantity: number, bucketHash = account) => ({
    itemHash,
    quantity,
    bucketHash,
  });
  const profile: DestinyProfileResponse = {
    characters: { data: { one: { characterId: "one", classType: 2 } } },
    characterInventories: {
      data: {
        one: {
          items: [
            { ...stack(3853748946, 3, 215593132), location: 4 },
            stack(3298761640, 1, 3683254069),
          ],
        },
      },
    },
    profileInventory: {
      data: {
        items: [
          ...Array.from({ length: 1000 }, (_, n) => ({
            ...stack(1, 1, vault),
            itemInstanceId: String(n + 10),
          })),
          ...Array.from({ length: 4 }, () => stack(1277677855, 1, vault)),
          ...Array.from({ length: 7 }, () => stack(1409366784, 1, 3313201758)),
          stack(1633854071, 85),
          stack(3702027555, 240),
          stack(3853748946, 1200),
          stack(353704689, 17),
        ],
      },
    },
    profileCurrencies: { data: { items: [stack(3702027555, 240)] } },
  };
  const data = normalize(profile, defs);
  expect(data.vaultSummary).toEqual({ itemCount: 1004, capacity: 1300 });
  expect(itemSpace(profile, defs.buckets).vault).toBe(296);
  expect(data.items.filter((i) => i.location === "vault")).toHaveLength(1004);
  expect(data.items.find((i) => i.name === "Burning Red")).toMatchObject({
    kind: "mod",
    location: "account",
  });
  expect(data.items.find((i) => i.name === "Drop Pod Payback")).toMatchObject({
    kind: "finisher",
    location: "carried",
  });
  const materials = materialCounts(data.items, data.characters);
  expect(materials.map((i) => [i.item.name, i.quantity])).toEqual([
    ["Ascendant Alloy", 17],
    ["Dark Fragment", 85],
    ["Enhancement Core", 1203],
    ["Scout Report: EDZ", 4],
    ["Spoils of Conquest", 240],
  ]);
  expect([...materials[2].locations]).toEqual([
    ["Warlock Postmaster", 3],
    ["Account", 1200],
  ]);
  expect(materials[3].item).toMatchObject({
    location: "vault",
    stackLimit: 250,
  });
  expect(materials[0].item.location).toBe("account");
});
it("explains Health and Grenade only when the three intrinsic rolls corroborate conditional tuning and armor masterwork", () => {
  const hp = 392767087,
    grenade = 1735777505,
    melee = 4244567218,
    w = 2996146975;
  const plug = (
    category: string,
    statTypeHash: number,
    value: number,
    isConditionallyActive = false,
  ) => ({
    plug: { plugCategoryIdentifier: category },
    investmentStats: [{ statTypeHash, value, isConditionallyActive }],
  });
  const defs: DestinyDefinitionBundle = {
    inventoryItems: {
      1: item("Luminopotent Cover", 3448274439, 2),
      2: plug("armor_stats", w, 26),
      3: plug("armor_stats", grenade, 25),
      4: plug("armor_stats", melee, 20),
      3122197216: plug(
        "core.gear_systems.armor_tiering.plugs.tuning.mods",
        hp,
        1,
        true,
      ),
      788990510: plug("v460.plugs.armor.masterworks", hp, 5, true),
      5: plug("enhancements.v2_general", grenade, 5),
    },
  };
  const rows = [hp, grenade, melee, w, 144602215, 1943323491];
  const profile: DestinyProfileResponse = {
    profileInventory: {
      data: { items: [{ itemHash: 1, itemInstanceId: "11", state: 4 }] },
    },
    itemComponents: {
      instances: {
        data: { 11: { energy: { energyCapacity: 11, energyUsed: 10 } } },
      },
      sockets: {
        data: {
          11: {
            sockets: [2, 3, 4, 3122197216, 788990510, 5].map((plugHash) => ({
              plugHash,
              isEnabled: true,
              isVisible: plugHash > 4,
            })),
          },
        },
      },
      stats: {
        data: {
          11: {
            stats: Object.fromEntries(
              [6, 30, 20, 26, 8, 8].map((value, n) => [rows[n], { value }]),
            ),
          },
        },
      },
    },
  };
  const piece = () => normalize(profile, defs).armor[0];
  expect(piece()).toMatchObject({
    statTotal: 98,
    inspector: { energy: { capacity: 11, used: 10 } },
  });
  expect(piece().stats.find((s) => s.hash === hp)).toMatchObject({
    base: 0,
    value: 6,
    sources: [
      [3, 1],
      [4, 5],
    ],
  });
  expect(piece().stats.find((s) => s.hash === grenade)).toMatchObject({
    base: 25,
    value: 30,
    sources: [[5, 5]],
  });
  profile.itemComponents!.sockets!.disabled = true;
  expect(piece().stats.find((s) => s.hash === hp)?.base).toBeUndefined();
  expect(
    piece().stats.find((s) => s.hash === grenade)?.sources,
  ).toBeUndefined();
  expect(piece().statTotal).toBe(98);
  profile.itemComponents!.sockets!.disabled = false;
  delete defs.inventoryItems[4];
  expect(piece().stats.find((s) => s.hash === hp)?.sources).toBeUndefined();
  expect(piece().statTotal).toBe(98);
});
it("reads only the installed tracker's exact objective per copy, and marks only an installed ornament", () => {
  const defs: DestinyDefinitionBundle = {
    inventoryItems: {
      1: item("Mint Retrograde", 1498876634, 3),
      2302094943: {
        plug: {
          plugCategoryIdentifier: "v400.plugs.weapons.masterworks.trackers",
        },
      },
      2: { plug: { plugCategoryIdentifier: "weapon_tiering_tier5_skins" } },
      833451310: {
        itemCategoryHashes: [3124752623],
        displayProperties: { name: "Achronal Mint Retrograde" },
      },
    },
  };
  const tracker = { plugHash: 2302094943, isEnabled: true, isVisible: true };
  const p: DestinyProfileResponse = {
    profileInventory: {
      data: {
        items: ["1", "2"].map((itemInstanceId) => ({
          itemInstanceId,
          itemHash: 1,
        })),
      },
    },
    itemComponents: {
      sockets: {
        data: {
          1: { sockets: [tracker, { plugHash: 2 }] },
          2: { sockets: [tracker, { plugHash: 833451310 }] },
        },
      },
      reusablePlugs: {
        data: { 1: { plugs: { 1: [{ plugItemHash: 833451310 }] } } },
      },
      plugObjectives: {
        data: {
          1: {
            objectivesPerPlug: {
              2302094943: [{ objectiveHash: 2579044636, progress: 12345 }],
            },
          },
          2: {
            objectivesPerPlug: {
              2302094943: [{ objectiveHash: 74070459, progress: 123 }],
            },
          },
        },
      },
    },
  };
  const [one, two] = normalize(p, defs).items;
  expect(one.tracker).toEqual({
    label: "Enemies Defeated",
    index: 0,
    count: 12345,
  });
  expect(one.masterwork).toBeNull();
  expect(one.ornament).toBeNull();
  expect(two.tracker).toBeUndefined();
  expect(two.ornament?.name).toBe("Achronal Mint Retrograde");
  const disabled = normalize(
    {
      ...p,
      itemComponents: {
        ...p.itemComponents,
        sockets: { ...p.itemComponents!.sockets, disabled: true },
      },
    },
    defs,
    "planner",
  );
  for (const copy of disabled.items) {
    expect(copy.sockets).toEqual([]);
    expect(copy.perks).toEqual([]);
    expect(copy.masterwork).toBeNull();
    expect(copy.tracker).toBeUndefined();
    expect(copy.ornament).toBeNull();
  }
  p.itemComponents!.plugObjectives!.disabled = true;
  expect(normalize(p, defs).items[0].tracker).toBeUndefined();
});
it("keeps game loads scoped to each Guardian, with slot gaps, and drops disabled components", () => {
  const profile: DestinyProfileResponse = {
    characters: { data: { a: { characterId: "a" }, b: { characterId: "b" } } },
    characterLoadouts: {
      data: {
        a: {
          loadouts: [
            { items: [] },
            {
              nameHash: 1,
              items: [
                { itemInstanceId: "0" },
                { itemInstanceId: "9007199254740995" },
              ],
            },
          ],
        },
      },
    },
  };
  const read = () =>
    normalize(profile, {
      inventoryItems: {},
      loadoutNames: { 1: { name: "Support" } },
    }).characters;
  expect(read()[0].gameLoadouts).toEqual([
    { slot: 2, name: "Support", gear: ["9007199254740995"], missing: 1 },
  ]);
  expect(read()[1].gameLoadouts).toBeUndefined();
  profile.characterLoadouts!.disabled = true;
  expect(read()[0].gameLoadouts).toBeUndefined();
});
it("maximizes a simultaneous outfit independently of reward power and floors the unequal eight-slot average", () => {
  const hero = SAMPLE.characters[0];
  let next = 0;
  const make = (slot: number, power: number, exotic = false, other = false) => {
    const id = String(++next);
    return {
      ...SAMPLE.items[0],
      id,
      itemInstanceId: id,
      slotName: [...WEAPONS, ...SLOTS][slot],
      kind: slot < 3 ? ("weapon" as const) : ("armor" as const),
      power,
      classType: other
        ? (((hero.classType! + 1) % 3) as 0 | 1 | 2)
        : hero.classType,
      location: "vault" as const,
      characterId: null,
      isEquipped: false,
      rarity: exotic ? "Exotic" : "Legendary",
      state: { ...SAMPLE.items[0].state, canTransfer: true, canEquip: true },
    };
  };
  const gear = [499, 490, 500, 500, 490, 500, 500, 500].map((p, s) =>
    make(s, p),
  );
  gear.push(
    make(0, 501, true),
    make(1, 500, true),
    make(3, 502, true),
    make(4, 500, true),
    make(5, 510, false, true),
  );
  const account = gearPower(gear),
    user = gearPower(gear, hero);
  expect([account.power, account.eighths, account.slots[5].delta]).toEqual([
    501, 5, 9,
  ]);
  expect([user.power, user.eighths, user.slots[0].item?.power]).toEqual([
    499, 7, 499,
  ]);
  expect(user.slots.map((s) => s.item?.power)).toEqual([
    499, 500, 500, 500, 500, 500, 500, 500,
  ]);
  expect(gearPower(gear.slice(0, 7)).power).toBeNull();
  const mail = {
    ...make(6, 520),
    location: "postmaster" as const,
    characterId: hero.id,
  };
  expect(gearPower([...gear, mail], hero).slots[6].item).toBe(mail);
  mail.state.missingEquipUnlock = true;
  expect(gearPower([...gear, mail], hero).slots[6].item?.power).toBe(500);
});

it("keeps Witherhoard's tracker separate from its installed catalyst", () => {
  const defs = {
    inventoryItems: {
      1: item("Witherhoard", 1498876634, 3),
      2302094943: {
        plug: {
          plugCategoryIdentifier: "v400.plugs.weapons.masterworks.trackers",
        },
      },
      2: { plug: { plugCategoryIdentifier: "v400.empty.exotic.masterwork" } },
      2888418988: {
        plug: {
          plugCategoryIdentifier: "v490.new.grenade_launcher0.masterwork",
        },
      },
    },
  };
  const read = (plugHash: number, isEnabled = true) =>
    normalize(
      {
        profileInventory: {
          data: { items: [{ itemHash: 1, itemInstanceId: "copy" }] },
        },
        itemComponents: {
          sockets: {
            data: {
              copy: {
                sockets: [{ plugHash: 2302094943 }, { plugHash, isEnabled }],
              },
            },
          },
          plugObjectives: {
            data: {
              copy: {
                objectivesPerPlug: {
                  2302094943: [{ objectiveHash: 2579044636, progress: 42 }],
                },
              },
            },
          },
        },
      },
      defs,
      "planner",
    ).weapons[0];
  expect(read(2888418988).masterwork).toMatchObject({
    plugHash: 2888418988,
    index: 1,
  });
  expect(read(2888418988).tracker).toMatchObject({ count: 42, index: 0 });
  expect(read(2888418988, false).masterwork).toBeNull();
  expect(read(2).masterwork).toBeNull();
});

it("omits unavailable plug pools from the planner lookup without dropping installed plugs", () => {
  const profile: DestinyProfileResponse = {
    profileInventory: {
      data: { items: [{ itemHash: 1, itemInstanceId: "copy" }] },
    },
    itemComponents: {
      sockets: {
        data: {
          copy: {
            sockets: [
              { plugHash: 2, isVisible: false },
              { plugHash: 3, isVisible: true },
            ],
          },
        },
      },
      reusablePlugs: {
        data: {
          copy: {
            plugs: {
              0: [{ plugItemHash: 4 }],
              1: [{ plugItemHash: 5 }],
              2: [{ plugItemHash: 6 }],
            },
          },
        },
      },
    },
  };
  const defs = { inventoryItems: { 1: item("Weapon", 1498876634, 3) } };
  const lookup = () => collectInventoryDefinitionHashes(profile, "planner");
  expect(collectInventoryDefinitionHashes(profile)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(lookup()).toEqual([1, 2, 3, 5]);
  const read = () => normalize(profile, defs, "planner").weapons[0].sockets;
  expect(read().map((s) => s.reusablePlugHashes)).toEqual([[], [5]]);
  profile.itemComponents!.reusablePlugs!.disabled = true;
  expect(lookup()).toEqual([1, 2, 3]);
  expect(read().map((s) => s.reusablePlugHashes)).toEqual([[], []]);
  profile.itemComponents!.sockets!.disabled = true;
  expect(lookup()).toEqual([1]);
  expect(read()).toEqual([]);
});

it.each([0, 1, 2] as const)(
  "keeps worn gear and eligible alternatives for class %i without granting live equip",
  (classType) => {
    const hero = { ...SAMPLE.characters[0], classType };
    const slots = [
      1498876634, 2465295065, 953998645, 3448274439, 3551918588, 14239492,
      20886954, 1585787867,
    ];
    const definitions = slots.map((slot, i) => ({
      ...item("Gear", slot, i < 3 ? 3 : 2),
      classType: i < 3 ? (3 as const) : classType,
      equippable: true,
    }));
    const gear = (prefix: string) =>
      slots.map((bucketHash, i) => ({
        itemInstanceId: prefix + i,
        itemHash: i + 1,
        bucketHash: prefix === "vault" ? vault : bucketHash,
        isWrapper: false,
      }));
    const worn = gear("worn"),
      carried = gear("bag"),
      stored = gear("vault");
    const copies = [...worn, ...carried, ...stored];
    const stats = Object.fromEntries(
      armorHashes.map((h) => [h, { value: 12 }]),
    );
    const { items } = normalize(
      {
        characterEquipment: { data: { [hero.id]: { items: worn } } },
        characterInventories: { data: { [hero.id]: { items: carried } } },
        profileInventory: { data: { items: stored } },
        itemComponents: {
          instances: {
            data: Object.fromEntries(
              copies.map(({ itemInstanceId: id }) => [
                id,
                {
                  canEquip: id.startsWith("bag"),
                  cannotEquipReason: id.startsWith("worn")
                    ? 4
                    : id.startsWith("vault")
                      ? 16
                      : 0,
                  unlockHashesRequiredToEquip: [123],
                  primaryStat: { value: id.startsWith("vault") ? 550 : 500 },
                },
              ]),
            ),
          },
          stats: {
            data: Object.fromEntries(
              copies.map(({ itemInstanceId: id }) => [id, { stats }]),
            ),
          },
        },
      },
      {
        inventoryItems: Object.fromEntries(
          definitions.map((d, i) => [i + 1, d]),
        ),
      },
      "planner",
    );
    expect(
      gearPower(
        items.filter((i) => i.isEquipped),
        hero,
      ).power,
    ).toBe(500);
    expect(gearPower(items, hero).power).toBe(550);
    expect(gearPower(items).power).toBe(550);
    expect(items.find((i) => i.location === "vault")?.state).toMatchObject({
      canEquip: false,
      cannotEquipReason: 16,
      isWrapper: false,
    });
    const pool = armorPool({
      items,
      character: hero.id,
      cls: classType,
      draft: baseDraft(items, hero),
      excluded: [],
      offset: armorHashes.map(() => 0),
    });
    expect(pool.rows.filter((row) => !row.reason)).toHaveLength(15);
  },
);

it("distinguishes item and template wrappers from a missing wrapper reading", () => {
  const armor = item("Helmet", 3448274439, 2);
  const copies = [
    { itemHash: 1, isWrapper: true },
    { itemHash: 2, isWrapper: false },
    { itemHash: 1 },
    { itemHash: 1, isWrapper: false },
  ].map((raw, i) => ({
    ...raw,
    itemInstanceId: String(i + 1),
    bucketHash: vault,
  }));
  const { items } = normalize(
    {
      profileInventory: { data: { items: copies } },
      itemComponents: {
        instances: {
          data: Object.fromEntries(
            copies.map((c) => [
              c.itemInstanceId,
              { canEquip: false, cannotEquipReason: 16 },
            ]),
          ),
        },
      },
    },
    { inventoryItems: { 1: armor, 2: { ...armor, isWrapper: true } } },
    "planner",
  );
  expect(items.map((i) => i.state.isWrapper)).toEqual([
    true,
    true,
    undefined,
    false,
  ]);
  expect(
    items.every((i) => !i.state.canEquip && i.state.cannotEquipReason === 16),
  ).toBe(true);
});

it("places type-None wearable masks in Helmets, keeps ornaments separate and refuses actions on newly listed copies", async () => {
  const { planGearAction } = await import("./item-actions");
  const hero = { ...SAMPLE.characters[0], id: "1" };
  const helmet = 3448274439;
  const mask = {
    ...item("Mask", helmet, 0),
    equippable: true,
    equippingBlock: { equipmentSlotTypeHash: helmet },
  };
  const { items } = normalize(
    {
      profileInventory: {
        data: {
          items: Array.from({ length: 12 }, (_, n) => ({
            itemHash: n === 11 ? 2 : 1,
            itemInstanceId: String(n + 15),
            bucketHash: vault,
          })),
        },
      },
    },
    { inventoryItems: { 1: mask, 2: item("Mask ornament", 3313201758, 19) } },
    "planner",
  );
  expect(
    items.filter((i) => i.kind === "armor" && i.slotName === "Helmet"),
  ).toHaveLength(11);
  expect(items.at(-1)?.kind).toBe("mod");
  expect(
    planGearAction({
      data: {
        characters: [hero],
        items,
        itemActions: "ready",
        membershipId: "9",
        partial: false,
      },
      itemId: "15",
      target: { location: "carried", characterId: hero.id },
    }).ok,
  ).toBe(false);
});

it("uses the installed weapon shader and definition text, and flags disabled resource buckets", () => {
  const profile: DestinyProfileResponse = {
    profileCurrencies: { data: { items: [{ itemHash: 4, quantity: 20 }] } },
    profileInventory: {
      data: {
        items: [
          { itemHash: 1, itemInstanceId: "1", bucketHash: vault },
          { itemHash: 3, bucketHash: 2422292810 },
        ],
      },
    },
    itemComponents: {
      sockets: { data: { 1: { sockets: [{ plugHash: 2, isEnabled: true }] } } },
    },
  };
  const data = normalize(
    profile,
    {
      buckets: { 2422292810: { scope: 1, enabled: false } },
      inventoryItems: {
        1: item("Gun", 1498876634, 3),
        2: {
          displayProperties: { name: "Becquerelled" },
          plug: { plugCategoryIdentifier: "shader" },
        },
        3: item("Resource", 2422292810, 9),
        4: {
          displayProperties: {
            name: "Glimmer",
            description: "Upgrade equipment.",
          },
        },
      },
    },
    "planner",
  );
  expect(data.weapons[0].inspector?.shader?.name).toBe("Becquerelled");
  expect(data.items.find((i) => i.itemHash === 3)?.bucket.disabled).toBe(true);
  expect(data.currencies[0].description).toBe("Upgrade equipment.");
});

it("previews Armor Charge using only enabled Fonts on worn armor", () => {
  const armor = SAMPLE.items.find((i) => i.kind === "armor" && i.isEquipped)!;
  const sockets = [
    1781551382, 1255614814, 1130820873, 1130820873, 1130820873, 686455429,
  ].map((plugHash, index) => ({
    ...armor.sockets[0],
    index,
    plugHash,
    isEnabled: index !== 5,
  }));
  expect(
    equippedFonts([
      { ...armor, sockets },
      { ...armor, sockets, isEquipped: false },
    ]).map((s) => s.bonus),
  ).toEqual([0, 0, 0, 40, 50, 0]);
});
