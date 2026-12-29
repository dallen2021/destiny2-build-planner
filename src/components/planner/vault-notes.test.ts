import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { allClear, copyNotes, sharedAdvice } from "./vault-notes";

const weapon = SAMPLE.items.find((i) => i.kind === "weapon")!;
const armor = SAMPLE.items.find((i) => i.kind === "armor")!;
const copy = (from: Item, id: string, change: Partial<Item> = {}): Item => ({
  ...from,
  id,
  itemInstanceId: id,
  ...change,
});
const row = (notes: ReturnType<typeof copyNotes>, label: string) =>
  notes.rows.find((r) => r.label === label)?.values;

describe("what differs between copies", () => {
  it("says nothing about equal copies", () => {
    expect(copyNotes([copy(weapon, "1"), copy(weapon, "2")])).toEqual({
      rows: [],
      unknown: [],
    });
    expect(copyNotes([copy(armor, "1"), copy(armor, "2")]).rows).toEqual([]);
  });

  it("lists Power, tier and state for every copy, in order", () => {
    const notes = copyNotes([
      copy(weapon, "1"),
      copy(weapon, "2", {
        power: 390,
        gearTier: 3,
        state: { ...weapon.state, locked: false, masterworked: false },
      }),
    ]);
    expect(notes.rows).toEqual([
      { label: "Power", values: ["400", "390"] },
      { label: "Tier", values: ["5", "3"] },
      { label: "Locked", values: ["Yes", "No"] },
      { label: "Masterworked", values: ["Yes", "No"] },
    ]);
  });

  it("lists single stats, also when armor totals are equal", () => {
    const [a, b] = armor.stats;
    const stats = armor.stats.map((s) =>
      s === a
        ? { ...s, value: s.value + 5 }
        : s === b
          ? { ...s, value: s.value - 5 }
          : s,
    );
    const notes = copyNotes([copy(armor, "1"), copy(armor, "2", { stats })]);
    expect(notes.rows.map((r) => r.label).sort()).toEqual(
      [a.name, b.name].sort(),
    );
    expect(row(notes, a.name)).toEqual([String(a.value), String(a.value + 5)]);
  });

  it("compares perks by socket, with the ones a copy can switch to", () => {
    const at = weapon.sockets.findIndex((s) => s.category === "frames");
    const s = weapon.sockets[at];
    const swap = (socket: typeof s) =>
      weapon.sockets.map((x) => (x === s ? socket : x));
    const other = { ...s, name: "Outlaw", plugHash: 9, canInsert: true };
    const notes = copyNotes([
      copy(weapon, "1"),
      copy(weapon, "2", { sockets: swap({ ...s, reusablePlugs: [other] }) }),
      copy(weapon, "3", {
        sockets: swap({
          ...s,
          enhanced: true,
          reusablePlugs: [{ ...other, canInsert: false }],
        }),
      }),
    ]);
    expect(notes.rows).toMatchObject([
      {
        label: "Trait",
        values: [
          "Firefly",
          "Firefly (or Outlaw)",
          "Enhanced Firefly (unavailable: Outlaw)",
        ],
      },
    ]);
  });

  describe("the other perks in a socket", () => {
    const s = weapon.sockets.find((s) => s.category === "frames")!;
    const plug = (name: string, change = {}) => ({
      ...s,
      name,
      plugHash: Number(name.match(/\d+/)?.[0] ?? 9),
      canInsert: true,
      ...change,
    });
    const rolled = (id: string, ...reusablePlugs: ReturnType<typeof plug>[]) =>
      copy(weapon, id, {
        sockets: weapon.sockets.map((x) =>
          x === s ? { ...s, reusablePlugs } : x,
        ),
      });

    it("counts the ones without a definition", () => {
      const notes = copyNotes([
        rolled("1"),
        rolled("2", plug("Plug 777")),
        rolled("3", plug("Plug 777"), plug("Outlaw"), plug("Plug 778")),
      ]);
      expect(row(notes, "Trait")).toEqual([
        "Firefly",
        "Firefly (or 1 unknown perk)",
        "Firefly (or Outlaw, 2 unknown perks)",
      ]);
      expect(notes.unknown).toEqual([]);
    });

    it.each(["Plug 777", "Plug 778"])(
      "calls the options unknown when every copy has a nameless one, %s",
      (name) => {
        expect(
          copyNotes([rolled("1", plug("Plug 777")), rolled("2", plug(name))]),
        ).toEqual({ rows: [], unknown: ["Trait options"] });
      },
    );

    it.each([{ canInsert: false }, { isEnabled: false }])(
      "names the ones a copy cannot use %o",
      (change) => {
        const notes = copyNotes([
          rolled("1"),
          rolled("2", plug("Outlaw", change)),
          rolled("3", plug("Rampage"), plug("Outlaw", change)),
        ]);
        expect(row(notes, "Trait")).toEqual([
          "Firefly",
          "Firefly (unavailable: Outlaw)",
          "Firefly (or Rampage; unavailable: Outlaw)",
        ]);
      },
    );
  });

  it("keeps an unknown reading apart from an equal one", () => {
    const notes = copyNotes([
      copy(weapon, "1"),
      copy(weapon, "2", { power: null, missingState: true }),
      copy(weapon, "3", {
        sockets: weapon.sockets.map((s) => ({ ...s, name: "Plug 12" })),
      }),
    ]);
    expect(row(notes, "Power")).toEqual(["400", null, "400"]);
    expect(row(notes, "Locked")).toEqual(["Yes", null, "Yes"]);
    expect(row(notes, "Trait")).toEqual(["Firefly", "Firefly", null]);
    expect(notes.unknown).toEqual([]);
  });

  it("names what no copy has a reading for", () => {
    const bare = { power: null, sockets: [], stats: [], missingState: true };
    const weapons = copyNotes([
      copy(weapon, "1", bare),
      copy(weapon, "2", bare),
    ]);
    expect(weapons.rows).toEqual([]);
    expect(weapons.unknown).toEqual([
      "Power",
      "Locked",
      "Masterworked",
      "Perks",
      "Stats",
    ]);
    const pieces = copyNotes([copy(armor, "1", bare), copy(armor, "2", bare)]);
    expect(pieces.unknown).toContain("Health");
  });

  it("lists the player’s own tags once a copy has one", () => {
    const pair = [copy(weapon, "1"), copy(weapon, "2")];
    expect(row(copyNotes(pair, { "2": ["keep"] }), "Tags")).toEqual([
      "None",
      "keep",
    ]);
  });
});

describe("the all-clear", () => {
  it("needs every item judged and none to look at", () => {
    expect(allClear(["Keep", "Protected"], false)).toContain("2 items");
    expect(allClear(["Keep"], false)).toContain("1 item checked");
    expect(allClear(["Keep", "Review"], false)).toBeUndefined();
    expect(allClear(["Keep", "Verify"], false)).toBeUndefined();
  });
  it("claims nothing for an incomplete sync or no gear", () => {
    expect(allClear(["Protected"], true)).toBeUndefined();
    expect(allClear([], false)).toBeUndefined();
  });
});

it("shares advice only where every copy of an item has it", () => {
  const list = [
    copy(weapon, "a", { itemHash: 1 }),
    copy(weapon, "b", { itemHash: 2 }),
    copy(weapon, "c", { itemHash: 3 }),
    copy(weapon, "d", { itemHash: 1 }),
    copy(weapon, "e", { itemHash: 4 }),
    copy(weapon, "f", { itemHash: 2 }),
  ];
  const why: Record<string, string[]> = {
    a: ["Good"],
    b: ["Good"],
    c: ["Good"],
    d: ["Other"],
    e: ["Alone"],
    f: ["Good"],
  };
  const parts = sharedAdvice(list, (i) => why[i.id]);
  // Nothing is lost, copies stay together, and each part keeps the order.
  expect(
    parts.map((p) => [p.items.map((i) => i.id).join(""), p.reasons]),
  ).toEqual([
    ["ade", []],
    ["bcf", ["Good"]],
  ]);
  expect(sharedAdvice([], () => [])).toEqual([]);
});
