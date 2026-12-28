import { describe, expect, it } from "vitest";
import {
  normalizeDestinyInventory,
  type DestinyDefinitionBundle,
  type DestinyProfileResponse,
} from "./inventory";
import {
  planGearAction,
  planItemDropTransaction,
  type GearActionTarget,
} from "./item-actions";
import { itemSpace } from "./item-space";
import { parseAction } from "../bungie/item-actions";

const membershipId = "101";
const itemId = "6917529450000000000";
const slot = 1498876634;
const vault = 501;
const lost = 502;
const itemHash = 404;
const definitions: DestinyDefinitionBundle = {
  inventoryItems: {
    [itemHash]: {
      displayProperties: { name: "Test exotic" },
      itemType: 3,
      classType: 3,
      inventory: { tierTypeName: "Exotic", bucketTypeHash: slot },
      equippingBlock: { equipmentSlotTypeHash: slot },
    },
  },
  buckets: {
    [slot]: { hash: slot, scope: 0, location: 1, itemCount: 2 },
    [vault]: { hash: vault, scope: 1, location: 2, itemCount: 2 },
    [lost]: {
      hash: lost,
      scope: 0,
      location: 4,
      itemCount: 1,
      displayProperties: { name: "Lost Items" },
    },
  },
};
const gear = {
  itemHash,
  itemInstanceId: itemId,
  lockable: true,
  state: 0,
  transferStatus: 0,
};
function profile(): DestinyProfileResponse {
  // Unknown definitions must still count towards space. Stack size does not.
  return {
    characters: {
      data: {
        "11": { characterId: "11", classType: 1 },
        "22": { characterId: "22", classType: 2 },
      },
    },
    characterInventories: {
      data: {
        "11": { items: [{ ...gear, bucketHash: lost }] },
        "22": { items: [] },
      },
    },
    characterEquipment: {
      data: {
        "11": { items: [{ itemHash: 1, bucketHash: slot }] },
        "22": { items: [{ itemHash: 2, bucketHash: slot }] },
      },
    },
    profileInventory: {
      data: {
        items: [
          { itemHash: 11, bucketHash: vault, quantity: 999 },
          { itemHash: 12, bucketHash: 989 },
        ],
      },
    },
  };
}
function snapshot(
  input = profile(),
): Parameters<typeof planGearAction>[0]["data"] {
  const { characters, items } = normalizeDestinyInventory(input, definitions);
  return {
    itemActions: "ready",
    membershipId,
    characters,
    items,
    partial: false,
    itemSpace: itemSpace(input, definitions.buckets),
  };
}
const equip = { location: "equipped", characterId: "22" } as const;
const store = { location: "vault", characterId: "22" } as const;
const lock = { location: "lock", characterId: "22", locked: true } as const;
const plan = (data = snapshot(), target: GearActionTarget = equip) =>
  planGearAction({ data, itemId, target });

describe("single-copy popup plan", () => {
  it("pulls Lost Items onto the owner before a vault or cross-Guardian transfer", () => {
    const data = snapshot();
    expect(data.items[0]).toMatchObject({
      location: "postmaster",
      characterId: "11",
      slot: { hash: slot },
      state: { canLock: true, transferStatus: 0 },
    });
    const move = {
      membershipId,
      itemId,
      itemReferenceHash: itemHash,
      stackSize: 1,
    };
    const toVault = [
      { ...move, action: "pull-postmaster", characterId: "11" },
      { ...move, action: "transfer-to-vault", characterId: "11" },
    ];
    expect(plan(data, store)).toEqual({ ok: true, steps: toVault });
    const result = plan(data);
    expect(result).toEqual({
      ok: true,
      steps: [
        ...toVault,
        { ...move, action: "transfer-to-character", characterId: "22" },
        { action: "equip", characterId: "22", membershipId, itemId },
      ],
    });
    if (result.ok) expect(result.steps.map(parseAction)).toEqual(result.steps);
    expect(data.items[0].location).toBe("postmaster");
  });
  it("plans no redundant moves and allows direct equip even in a full slot", () => {
    const data = snapshot();
    const item = data.items[0];
    item.location = "vault";
    item.characterId = null;
    expect(plan(data, store)).toEqual({ ok: true, steps: [] });
    expect(
      plan(data, { location: "carried", characterId: "22" }),
    ).toMatchObject({
      ok: true,
      steps: [{ action: "transfer-to-character", characterId: "22" }],
    });
    item.location = "carried";
    item.characterId = "22";
    data.itemSpace!.carried["22"][slot] = 0;
    expect(plan(data)).toEqual({
      ok: true,
      steps: [{ action: "equip", itemId, membershipId, characterId: "22" }],
    });
  });
  it("blocks equipped moves including inconsistent flags, but permits an explicit lock on the owner", () => {
    for (const flags of [
      { location: "equipped" as const },
      { isEquipped: true },
    ]) {
      const data = snapshot();
      const item = Object.assign(data.items[0], { location: "carried" }, flags);
      expect(
        planItemDropTransaction({ item, target: store, membershipType: 3 }),
      ).toEqual([]);
      expect(plan(data, store)).toMatchObject({ ok: false, code: "equipped" });
      expect(plan(data)).toMatchObject({ ok: false, code: "equipped" });
      expect(plan(data, lock)).toEqual({
        ok: true,
        steps: [
          {
            action: "set-lock",
            characterId: "11",
            locked: true,
            itemId,
            membershipId,
          },
        ],
      });
    }
  });
  it("uses the selected Guardian for vault locks, requiring a known lockable state", () => {
    const data = snapshot();
    const item = data.items[0];
    item.location = "vault";
    item.characterId = null;
    expect(plan(data, lock)).toMatchObject({
      ok: true,
      steps: [{ characterId: "22", locked: true }],
    });
    item.state.locked = true;
    expect(plan(data, lock)).toEqual({ ok: true, steps: [] });
    item.missingState = true;
    expect(plan(data, lock)).toMatchObject({ code: "refused" });
    item.missingState = false;
    item.state.canLock = undefined;
    expect(plan(data, lock)).toMatchObject({ code: "refused" });
  });
  it("names only an equipped Exotic of the same kind in another slot on the destination Guardian", () => {
    const data = snapshot();
    const item = data.items[0];
    const other = {
      ...item,
      id: "9",
      itemInstanceId: "9",
      name: "Blocking weapon",
      location: "equipped" as const,
      isEquipped: true,
      characterId: "22",
      slot: { ...item.slot, hash: 2465295065 },
    };
    data.items.push(other);
    expect(plan(data)).toMatchObject({
      ok: false,
      code: "exotic",
      message: expect.stringContaining(other.name),
    });
    for (const change of [
      { characterId: "11" },
      { slot: item.slot },
      { kind: "armor" as const },
      { isEquipped: false },
    ]) {
      data.items[1] = { ...other, ...change };
      expect(plan(data).ok).toBe(true);
    }
    item.classType = 1;
    expect(plan(data)).toMatchObject({ code: "refused" });
    item.classType = 3;
    item.state.canEquip = false;
    expect(plan(data)).toMatchObject({ code: "refused" });
  });
  it("rejects disabled, ambiguous, synthetic, orphaned and unverified inputs", () => {
    const data = snapshot();
    const [item] = data.items;
    for (const state of ["off", "reauth"] as const)
      expect(plan({ ...data, itemActions: state })).toMatchObject({
        ok: false,
        code: state,
      });
    expect(plan({ ...data, partial: true })).toMatchObject({
      code: "unverified",
    });
    expect(plan({ ...data, items: [item, item] })).toMatchObject({
      code: "missing",
    });
    expect(
      plan({ ...data, items: [{ ...item, itemInstanceId: null }] }),
    ).toMatchObject({ code: "missing" });
    expect(
      planItemDropTransaction({
        item: { ...item, itemInstanceId: null },
        membershipType: 3,
        target: equip,
      }),
    ).toEqual([]);
    expect(
      plan({ ...data, items: [{ ...item, characterId: null }] }),
    ).toMatchObject({ code: "unverified" });
    expect(
      plan({ ...data, characters: data.characters.slice(0, 1) }),
    ).toMatchObject({ code: "invalid" });
    item.state.canTransfer = false;
    item.state.transferStatus = 2;
    expect(plan(data)).toMatchObject({ code: "refused" });
    item.state.transferStatus = 4;
    expect(plan(data)).toMatchObject({ code: "full" });
  });
});

describe("never shuffle gear to make room", () => {
  it("counts actual storage buckets including equipped gear, not stack sizes or Postmaster items", () => {
    expect(snapshot().itemSpace).toEqual({
      vault: 1,
      carried: { "11": { [slot]: 1 }, "22": { [slot]: 1 } },
    });
  });
  it.each(["11", "vault", "22"])(
    "stops before pulling when %s is full",
    (where) => {
      const input = profile();
      if (where === "vault")
        input.profileInventory!.data!.items!.push({
          itemHash: 12,
          bucketHash: vault,
        });
      else
        input.characterInventories!.data![where].items!.push({
          itemHash: 13,
          bucketHash: slot,
        });
      const data = snapshot(input);
      const before = structuredClone(data);
      const result = plan(data);
      expect(result).toMatchObject({
        ok: false,
        code: "full",
        message: expect.stringMatching(/room/),
      });
      expect(result).not.toHaveProperty("steps");
      if (!result.ok)
        expect(result.message).toContain(
          where === "vault" ? "vault" : where === "11" ? "Hunter" : "Warlock",
        );
      expect(data).toEqual(before);
    },
  );
  it("does not guess capacity for missing data, disabled components or an ambiguous vault", () => {
    const input = profile();
    input.characterEquipment = undefined;
    expect(plan(snapshot(input))).toMatchObject({ code: "unverified" });
    const disabled = profile();
    Object.assign(disabled.profileInventory!, { disabled: true });
    expect(plan(snapshot(disabled))).toMatchObject({ code: "unverified" });
    const extra = {
      ...definitions.buckets,
      999: { scope: 1, location: 2, itemCount: 3, hash: 999 },
    };
    expect(itemSpace(profile(), extra).vault).toBeNull();
    expect(itemSpace(profile(), undefined)).toMatchObject({ vault: null });
  });
});
