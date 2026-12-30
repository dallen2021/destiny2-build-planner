import { expect, it } from "vitest";
import {
  normalizeDestinyInventory,
  type DestinyProfileResponse,
} from "./inventory";
import { decodeInventory, encodeInventory } from "./inventory-wire";

const a = "9007199254740992",
  b = "9007199254740993";
function fixture(name = "Enhanced trait") {
  const items = [a, b].map((itemInstanceId) => ({
    itemHash: 100,
    itemInstanceId,
    state: 0,
  }));
  const piece = (active: boolean) => ({
    sockets: [
      {}, // Skipped by normalization. The first socket is at index 1.
      { plugHash: 12, isEnabled: active, isVisible: true },
      { plugHash: 13, isEnabled: true, isVisible: true },
      { plugHash: 14, isEnabled: true, isVisible: true },
      { plugHash: 12, isEnabled: true, isVisible: false },
      { isVisible: true },
    ],
  });
  const alternatives = (insert: boolean) => ({
    plugs: {
      1: [
        { plugItemHash: 12, enabled: true, canInsert: insert },
        { plugItemHash: 12, enabled: false, canInsert: true },
        { plugItemHash: 0xffffffff, enabled: true, canInsert: true },
      ],
    },
  });
  const profile: DestinyProfileResponse = {
    characters: { data: { x: { characterId: "x" } } },
    profileInventory: { data: { items } },
    itemComponents: {
      sockets: { data: { [a]: piece(true), [b]: piece(false) } },
      reusablePlugs: {
        data: { [a]: alternatives(true), [b]: alternatives(false) },
      },
    },
  };
  const data = normalizeDestinyInventory(
    profile,
    {
      100: { itemType: 3, inventory: { bucketTypeHash: 1498876634 } },
      12: {
        displayProperties: {
          name,
          description: "This changes the equipped roll.",
        },
        itemTypeDisplayName: "Enhanced Trait",
        investmentStats: [{ statTypeHash: 392767087, value: 10 }],
        plug: { energyCost: { energyCost: 0 } },
      },
      13: { plug: { plugCategoryIdentifier: "masterwork" } },
      14: {
        itemCategoryHashes: [3124752623],
        plug: { plugCategoryIdentifier: "v900_pinnacle_pulse_rifle0_skins" },
      },
    },
    "planner",
  );
  return {
    ...data,
    armor: undefined,
    weapons: undefined,
    postmasterItems: undefined,
    definitionSource: "manifest" as const,
    fetchedAt: "now",
    manifestDefinitionCount: 4,
    manifestMissingDefinitionCount: 1,
    manifestVersion: "one",
    manifestLanguage: "en",
    membershipId: "1",
    membershipType: 3,
    itemActions: "off" as const,
    mintedAt: null,
    loadoutItems: [b],
    partial: true,
  };
}

it("round trips sparse sockets, flags, missing definitions and instance IDs", () => {
  const data = fixture(),
    raw = JSON.stringify(data);
  const packed = JSON.stringify(encodeInventory(data));
  const restored = decodeInventory(JSON.parse(packed));
  expect(packed.length).toBeLessThan(raw.length);
  expect(restored).toEqual(JSON.parse(raw));
  expect(restored.items.map((i) => i.id)).toEqual([a, b]);
  expect(
    restored.items.map((i) =>
      i.sockets[0].reusablePlugs.map((p) => p.canInsert),
    ),
  ).toEqual([
    [true, false, true],
    [false, false, true],
  ]);
  expect(restored.items.map((i) => i.perks.length)).toEqual([2, 1]);
  expect(restored.items[0].masterwork?.index).toBe(2);
  expect(restored.items[0].ornament?.index).toBe(3);
  expect(restored.items[0].sockets[4].name).toBe("Empty socket");
  expect(JSON.stringify(data)).toBe(raw);
});

it("shares the installed variant without sharing that socket's alternatives", () => {
  const data = fixture();
  const [a, b] = data.items.map((item) => item.sockets[0]);
  b.isEnabled = a.isEnabled;
  b.reusablePlugs.pop();
  b.reusablePlugHashes.pop();
  const wire = encodeInventory(data);
  const [first, second] = wire.items.map((item) => item.sockets[0]);
  expect(first[0]).toBe(second[0]);
  expect(first).toHaveLength(4);
  expect(second).toHaveLength(3);
  for (const plug of wire.plugTable) {
    expect(plug).not.toHaveProperty("reusablePlugs");
    expect(plug).not.toHaveProperty("reusablePlugHashes");
  }
  const decoded = decodeInventory(JSON.parse(JSON.stringify(wire)));
  expect(decoded.items.map((item) => item.sockets[0])).toEqual(
    JSON.parse(JSON.stringify([a, b])),
  );
});

it("keeps every response self-contained across concurrent memberships and versions", () => {
  const original = encodeInventory(fixture());
  const updated = encodeInventory({
    ...fixture("New label"),
    manifestVersion: "two",
    membershipId: "2",
  });
  expect(decodeInventory(updated).items[0].sockets[0].name).toBe("New label");
  expect(decodeInventory(original).items[0].sockets[0].name).toBe(
    "Enhanced trait",
  );
  const legacy = fixture();
  expect(decodeInventory(legacy)).toBe(legacy);
});

it.each([-1, 1.5, 10000])(
  "rejects invalid plug and socket references (%s) before accepting a partial result",
  (bad) => {
    const packed = encodeInventory(fixture());
    packed.items[1].sockets[0][1] = bad;
    expect(() => decodeInventory(packed)).toThrow("Incomplete inventory");
    const next = encodeInventory(fixture());
    next.items[0].perks[0] = bad;
    expect(() => decodeInventory(next)).toThrow("Incomplete inventory");
  },
);

it("preserves per-copy tuning even when plug hashes and socket flags match", () => {
  const data = fixture();
  const [a, b] = data.items.map((i) => i.sockets[0]);
  b.isEnabled = a.isEnabled;
  for (const socket of [a, b]) socket.plugHash = 3122197216;
  a.changes = { Health: 1, Class: 1, Super: 1 };
  b.changes = { Weapons: 1, Class: 1, Super: 1 };
  const one = a.reusablePlugs[1],
    two = b.reusablePlugs[1];
  one.changes = a.changes;
  two.changes = undefined;
  const wire = encodeInventory(data);
  const [first, second] = wire.items.map((i) => i.sockets[0]);
  expect(first[0]).not.toBe(second[0]);
  expect(first[2]).not.toBe(second[2]);
  expect(decodeInventory(JSON.parse(JSON.stringify(wire)))).toEqual(
    JSON.parse(JSON.stringify(data)),
  );
});

it("shares a frozen alternative per table entry without sharing the socket arrays", () => {
  const wire = encodeInventory(fixture());
  const decoded = decodeInventory(wire);
  const [a, b] = decoded.items.map((i) => i.sockets[0]);
  expect(a.reusablePlugs).not.toBe(b.reusablePlugs);
  expect(a.reusablePlugHashes).not.toBe(b.reusablePlugHashes);
  expect(a.reusablePlugs[0]).not.toBe(b.reusablePlugs[0]);
  expect(a.reusablePlugs[1]).toBe(b.reusablePlugs[1]);
  expect(Object.isFrozen(a.reusablePlugs[1])).toBe(true);
  expect(a.reusablePlugs[1]).not.toBe(
    wire.plugTable[wire.items[0].sockets[0][2]],
  );
  expect(a.reusablePlugs[1]).not.toBe(
    decodeInventory(wire).items[0].sockets[0].reusablePlugs[1],
  );
});
