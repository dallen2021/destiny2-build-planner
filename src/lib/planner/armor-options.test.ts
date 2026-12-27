import { describe, expect, it } from "vitest";
import {
  normalizeDestinyInventory,
  type DestinyDefinitionBundle,
} from "../destiny/inventory";
import { game } from "./gear";
import {
  bonuses,
  eligible,
  options,
  selectedOption,
  totals,
  baseDraft,
  values,
  type Item,
} from "./model";
import { SAMPLE } from "./sample";
import { solve } from "./search";

const hunter = SAMPLE.characters[0];
const helmet = SAMPLE.items.find((i) => i.itemHash === 3960926756)!;
const empty = 1980618587,
  minor = 2532323436,
  full = 1180408010;
const general = "enhancements.v2_general";

// Mirror the relevant fields of the English definition. The empty plug has
// no cost property. The instance component supplies the actual available plugs.
function instance(installed = empty, used = 9) {
  const inventoryItems: DestinyDefinitionBundle["inventoryItems"] = {
    [helmet.itemHash]: {
      itemType: 2,
      classType: 1,
      inventory: { bucketTypeHash: 3448274439, tierTypeName: "Exotic" },
      displayProperties: { name: helmet.name },
    },
  };
  for (const h of [empty, minor, full]) {
    const p = game.plugs[h];
    inventoryItems[h] = {
      displayProperties: { name: p.name },
      plug: {
        plugCategoryIdentifier: general,
        energyCost: p.cost == null ? undefined : { energyCost: p.cost },
      },
      investmentStats: Object.entries(p.investments ?? {}).map(
        ([stat, value]) => ({ statTypeHash: Number(stat), value }),
      ),
    };
  }
  const stats = Object.fromEntries(
    helmet.stats.map((s) => [s.hash, { value: s.value }]),
  );
  return normalizeDestinyInventory(
    {
      profileInventory: {
        data: {
          items: [
            { itemHash: helmet.itemHash, itemInstanceId: "123", state: 0 },
          ],
        },
      },
      itemComponents: {
        instances: {
          data: {
            "123": {
              canEquip: true,
              energy: { energyCapacity: 10, energyUsed: used },
            },
          },
        },
        stats: { data: { "123": { stats } } },
        sockets: {
          data: {
            "123": {
              sockets: [
                { isVisible: true, isEnabled: true, plugHash: installed },
              ],
            },
          },
        },
        reusablePlugs: {
          data: {
            "123": {
              plugs: {
                "0": [empty, minor, full].map((plugItemHash) => ({
                  plugItemHash,
                  enabled: true,
                  canInsert: true,
                })),
              },
            },
          },
        },
      },
    },
    { inventoryItems },
  ).items[0];
}

describe("Owned armor planning", () => {
  it("plans an affordable mod on a live-style empty socket without inventing alternatives", () => {
    const item = instance();
    expect(item.sockets[0].cost).toBeUndefined();
    const before = structuredClone(item);
    expect(options(item, true).map((v) => [v.stats[1], v.free])).toEqual([
      [5, 1],
      [10, 0],
    ]);
    expect(selectedOption(item, [{ index: 0, hash: full }])).toBeUndefined();
    const others = SAMPLE.items
      .filter(
        (i) =>
          i.kind === "armor" &&
          i.isEquipped &&
          i.characterId === hunter.id &&
          i.slotName !== item.slotName,
      )
      .map((i) => ({ ...i, sockets: [] }));
    const items = [item, ...others];
    const draft = baseDraft(items, hunter);
    draft.allowMods = true;
    draft.priority = 1;
    draft.pins = [item.id];
    const offset = [0, 0, 0, 0, 0, 0];
    const [best] = solve({
      items,
      draft,
      offset,
      cls: 1,
      excluded: [],
    }).matches;
    expect(best.mods[item.id]).toEqual([{ index: 0, hash: minor }]);
    expect(totals(items, { ...draft, mods: best.mods }, offset)).toEqual(
      best.stats,
    );
    expect(item).toEqual(before);
  });
  it("only refunds installed investments that the instance can replace", () => {
    const item = instance(minor, 10);
    const clear = [{ index: 0, hash: empty }];
    expect(selectedOption(item, clear)).toMatchObject({
      free: 1,
      stats: [34, 0, 5, 23, 17, 5],
    });
    item.sockets[0].reusablePlugs.find((p) => p.plugHash === empty)!.canInsert =
      false;
    expect(selectedOption(item, clear)).toBeUndefined();
    item.sockets[0].cost = undefined;
    expect(options(item, true)).toHaveLength(1);
  });
  it("keeps hidden, unaffordable, wrong-index and unknown-cost alternatives out", () => {
    const item = instance();
    const mod = { index: 0, hash: minor };
    for (const change of [
      { isVisible: false },
      { canInsert: false },
      { index: 9 },
      { cost: undefined },
      { cost: -1 },
      { cost: 2 },
    ]) {
      const copy = structuredClone(item);
      Object.assign(
        copy.sockets[0].reusablePlugs.find((p) => p.plugHash === minor)!,
        change,
      );
      expect(selectedOption(copy, [mod])).toBeUndefined();
      expect(options(copy, true)).toHaveLength(1);
    }
    expect(selectedOption(item, [mod, mod])).toBeUndefined();
    item.sockets[0].plugHash = 123;
    expect(selectedOption(item, [mod])).toBeUndefined();
  });
  it("preserves partial armor for ranking but requires complete stats for mod simulation", () => {
    const item = instance();
    item.stats[0].value = 0;
    expect(eligible(item, 1)).toBe(true);
    expect(options(item, true)).toHaveLength(2);
    item.stats.shift();
    expect(eligible(item, 1)).toBe(true);
    expect(options(item, true)).toHaveLength(1);
    expect(selectedOption(item, [{ index: 0, hash: minor }])).toBeUndefined();
  });
  it("evaluates a whole socket assignment independent of energy refund order", () => {
    // Synthetic enabled socket pair. One edit alone would be over budget.
    const cheap = instance(minor, 10).sockets[0];
    const expensive = instance(full, 10).sockets[0];
    expensive.index = 1;
    expensive.reusablePlugs = expensive.reusablePlugs.map((p) => ({
      ...p,
      index: 1,
    }));
    const item: Item = {
      ...helmet,
      inspector: { energy: { used: 10, capacity: 10 } },
      sockets: [cheap, expensive],
    };
    const edits = [
      { index: 0, hash: full },
      { index: 1, hash: minor },
    ];
    for (const sockets of [
      [cheap, expensive],
      [expensive, cheap],
    ]) {
      const copy = { ...item, sockets };
      expect(selectedOption(copy, [edits[0]])).toBeUndefined();
      expect(selectedOption(copy, edits)).toMatchObject({
        stats: values(item),
        free: 0,
      });
      const variants = options(copy, true);
      for (const variant of variants)
        expect(selectedOption(copy, variant.mods.slice().reverse())).toEqual(
          variant,
        );
      expect(variants).toContainEqual(selectedOption(copy, edits));
    }
  });
});

it("recomputes draft set thresholds from distinct slots without mutating equipped flags", () => {
  const pieces = SAMPLE.items.filter(
    (i) =>
      i.classType === hunter.classType &&
      i.inspector?.setBonus?.name === "AION Renewal",
  );
  const flags = (items: Item[]) => bonuses(items)[0].perks.map((p) => p.active);
  const original = structuredClone(pieces);
  expect(flags([pieces[0], { ...pieces[0], id: "copy" }])).toEqual([
    false,
    false,
  ]);
  expect(flags(pieces.slice(0, 2))).toEqual([true, false]);
  expect(flags(pieces.slice(0, 4))).toEqual([true, true]);
  expect(pieces).toEqual(original);
});
