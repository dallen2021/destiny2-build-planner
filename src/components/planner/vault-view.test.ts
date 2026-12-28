import { expect, it } from "vitest";
import type { Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import {
  armorGroups,
  defaultView,
  groupItems,
  parseView,
  sortItems,
  sorts,
  weaponGroups,
} from "./vault-view";

const [base] = SAMPLE.items.filter((i) => i.kind === "weapon");
const [piece] = SAMPLE.items.filter((i) => i.kind === "armor");
let next = 0;
const make = (change: Partial<Item>, of = base): Item => ({
  ...of,
  id: "69175290" + String(++next).padStart(4, "0"),
  name: "Item",
  rarity: "Legendary",
  gearTier: 3,
  power: 100,
  ...change,
});
const element = (name: string | null) => ({ ...base.damageType, name });
const ids = (items: Item[]) => items.map((i) => i.id);

it("groups in game order, and what has no value comes last", () => {
  const items = [null, "Void", "Kinetic", "Arc", "Void"].map((n) =>
    make({ damageType: element(n) as Item["damageType"] }),
  );
  const groups = groupItems(items, "element");
  expect(groups.map((g) => [g.name, g.items.length])).toEqual([
    ["Kinetic", 1],
    ["Arc", 1],
    ["Void", 2],
    ["No element", 1],
  ]);
  // The order inside a group stays.
  expect(ids(groups[2].items)).toEqual([items[1].id, items[4].id]);
});

it("groups by the first tag, and in one nameless group by nothing", () => {
  const [a, b] = [make({}), make({})];
  const tagged = groupItems([a, b], "tag", { [b.id]: ["keep"] });
  expect(tagged.map((g) => g.name)).toEqual(["keep", "Untagged"]);
  expect(groupItems([a, b], "none")).toEqual([{ name: "", items: [a, b] }]);
});

it("holds every item once, whatever the grouping", () => {
  const gear = SAMPLE.items.filter((i) => /weapon|armor/.test(i.kind));
  for (const by of new Set([...weaponGroups, ...armorGroups])) {
    const all = groupItems(gear, by).flatMap((g) => g.items);
    expect(all).toHaveLength(gear.length);
    expect(new Set(all).size).toBe(gear.length);
  }
});

it("sorts both ways and keeps items without a value last", () => {
  const [low, none, high] = [
    make({ power: 10 }),
    make({ power: null }),
    make({ power: 550 }),
  ];
  const items = [low, none, high];
  expect(sortItems(items, "power")).toEqual([high, low, none]);
  expect(sortItems(items, "power", true)).toEqual([low, high, none]);
  expect(items).toEqual([low, none, high]);
});

it("breaks ties the same way in every order", () => {
  const items = [
    make({ power: 10, damageType: element("Arc") as Item["damageType"] }),
    make({ power: 550, damageType: element("Arc") as Item["damageType"] }),
    make({ gearTier: 5, damageType: element("Arc") as Item["damageType"] }),
  ];
  const usual = [items[2], items[1], items[0]];
  for (const reverse of [false, true])
    for (const list of [items, [...items].reverse()])
      expect(sortItems(list, "element", reverse)).toEqual(usual);
});

it("tells exact copies apart by age, newest first", () => {
  const [old, young] = [make({}), make({})];
  expect(sortItems([old, young], "name")).toEqual([young, old]);
  expect(sortItems([young, old], "name")).toEqual([young, old]);
});

it("sorts armor by one stat, tagged and masterworked items first", () => {
  const [a, b] = [5, 30].map((value) =>
    make(
      { stats: piece.stats.map((s) => ({ ...s, value })) } as Partial<Item>,
      piece,
    ),
  );
  expect(sortItems([a, b], "stat:Health")).toEqual([b, a]);
  expect(sortItems([a, b], "stat:Health", true)).toEqual([a, b]);
  expect(sortItems([a, b], "tag", false, { [a.id]: ["slop"] })[0]).toBe(a);
  const done = make({ state: { ...base.state, masterworked: true } });
  const plain = make({ state: { ...base.state, masterworked: false } });
  expect(sortItems([plain, done], "masterwork")).toEqual([done, plain]);
});

it("reads any stored view, and falls back for what it does not know", () => {
  for (const raw of [null, "", "no json", "null", "[]", "7", '"x"'])
    expect(parseView(raw)).toEqual(defaultView);
  expect(
    parseView(
      JSON.stringify({
        weapons: "element",
        armor: "element",
        sort: "toString",
        size: "XL",
        reverse: "yes",
        closed: ["Kinetic|type|Shotgun", 4],
      }),
    ),
  ).toEqual({
    ...defaultView,
    weapons: "element",
    closed: ["Kinetic|type|Shotgun"],
  });
  for (const sort of Object.keys(sorts))
    expect(parseView(JSON.stringify({ sort })).sort).toBe(sort);
});
