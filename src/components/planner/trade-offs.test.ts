import { describe, expect, it } from "vitest";
import { STATS, type ArmorGoals } from "@/lib/planner/model";
import { goalMeaning } from "./stat-ranks";
import { headlines, tradeOffs, type Option, type Side } from "./trade-offs";

const [Weapons, Health, Class, Grenade, Super] = STATS.keys();
const stats = (change: Record<number, number> = {}) =>
  STATS.map((_, i) => change[i] ?? 100);
const goals = (change: Partial<ArmorGoals> = {}): ArmorGoals => ({
  targets: stats().map(() => 0),
  priority: Grenade,
  ...change,
});
const worn = (name: string, id = name, perks = [name + " perk"]) => ({
  id,
  name,
  perks,
});
const option = (change: Partial<Option> = {}): Option => ({
  exotic: worn("Wormhusk Crown"),
  stats: stats(),
  estimate: STATS.map(() => false),
  sets: [],
  mods: 0,
  fetch: 0,
  acquire: 0,
  energy: 5,
  ...change,
});
const heads = (options: Option[], g = goals(), drafted?: string[]) =>
  headlines(options, g, drafted).map((h) => h.join(" | ").replace(/\s/g, " "));

describe("headlines", () => {
  it("names the Exotic, then the next stat only where it is needed", () => {
    expect(
      heads([
        option({
          exotic: worn("Lucky Pants"),
          stats: stats({ [Grenade]: 152 }),
        }),
        option({ stats: stats({ [Grenade]: 152, [Health]: 90 }) }),
        option({ stats: stats({ [Grenade]: 152, [Health]: 80 }) }),
      ]),
    ).toEqual([
      "Lucky Pants",
      "Wormhusk Crown | 90 Health",
      "Wormhusk Crown | 80 Health",
    ]);
    expect(heads([option({ exotic: undefined }), option()])[0]).toBe(
      "No Exotic",
    );
  });
  it("puts ranked stats first, then targets", () => {
    const pair = [
      option({ stats: stats({ [Health]: 90, [Super]: 70, [Weapons]: 60 }) }),
      option({ stats: stats({ [Health]: 80, [Super]: 75, [Weapons]: 65 }) }),
    ];
    const priorities = stats().map((_, i) => Number(i === Super));
    const targets = stats().map((_, i) => (i === Weapons ? 100 : 0));
    expect(heads(pair, goals({ priorities, targets }))[0]).toBe("70 Super");
    expect(heads(pair, goals({ targets }))[0]).toBe("60 Weapons");
    expect(heads(pair)[0]).toBe("90 Health");
  });
  it("goes on to set bonuses, mods, items to fetch and energy", () => {
    expect(
      heads([option({ sets: ["Techsec ×2"] }), option()], goals(), [
        "Techsec ×2",
      ]),
    ).toEqual(["Keeps Techsec ×2", "Loses Techsec ×2"]);
    expect(
      heads([option({ sets: ["Bushido ×2"] }), option()], goals(), []),
    ).toEqual(["Adds Bushido ×2", "Without Bushido ×2"]);
    expect(heads([option({ mods: 1, fetch: 2 }), option()])).toEqual([
      "1 mod change",
      "No mod changes",
    ]);
    expect(
      heads([
        option({ fetch: 2, energy: 1 }),
        option(),
        option({ acquire: 1 }),
      ]),
    ).toEqual([
      "2 items to fetch",
      "Nothing to fetch",
      "1 to get from Collections",
    ]);
    expect(heads([option({ energy: null }), option()])).toEqual([
      "Energy unknown",
      "5 energy free",
    ]);
  });
  it("says when nothing it can show is different", () => {
    expect(heads([option(), option()])).toEqual([
      "Same stats, different pieces",
      "Same stats, different pieces",
    ]);
    expect(heads([option({ exotic: worn("A") }), option(), option()])).toEqual([
      "A",
      "Wormhusk Crown | Same stats as Option 3, different pieces",
      "Wormhusk Crown | Same stats as Option 2, different pieces",
    ]);
  });
  it("only says what an option has when the draft's bonuses aren't known", () => {
    expect(heads([option({ sets: ["Bushido ×2"] }), option()])).toEqual([
      "Has Bushido ×2",
      "No Bushido ×2",
    ]);
  });
  it("tells copies of one Exotic apart by their perks", () => {
    const copy = (...perks: string[]) =>
      option({ exotic: worn("Relativism", perks.join(), perks) });
    const unread = option({ exotic: { name: "Relativism" } });
    expect(heads([copy("A", "B"), copy("A", "C"), unread])).toEqual([
      "With A and B",
      "With A and C",
      "Perks unknown",
    ]);
  });
  it("does not lead with points over 200", () => {
    const high = (n: number, change?: Partial<Option>) =>
      option({ stats: stats({ [Grenade]: n }), ...change });
    expect(heads([high(210, { mods: 1 }), high(205)])).toEqual([
      "1 mod change",
      "No mod changes",
    ]);
    expect(heads([high(210), high(205)])[0]).toBe(
      "Same stats up to 200, different pieces",
    );
    expect(heads([high(210, { mods: 1 }), high(205), high(190)])).toEqual([
      "210 Grenade | 1 mod change",
      "205 Grenade | No mod changes",
      "190 Grenade",
    ]);
  });
  it("does not tell options apart by an estimate", () => {
    const estimate = STATS.map((_, i) => i === Health);
    expect(
      heads([option({ estimate, stats: stats({ [Health]: 40 }) }), option()]),
    ).toEqual([
      "Same known stats, different pieces",
      "Same known stats, different pieces",
    ]);
    expect(
      heads([option({ sets: undefined }), option({ sets: ["A ×2"] })])[0],
    ).toBe("Set bonuses unknown");
  });
});

describe("tradeOffs", () => {
  const side = (change: Partial<Side> = {}): Side => ({
    exotic: worn("Lucky Pants"),
    stats: stats(),
    sets: ["Techsec ×2"],
    setsKnown: true,
    ...change,
  });
  const all = STATS.map(() => true);
  const noHealth = STATS.map((_, i) => i !== Health);
  it("puts the biggest change first", () => {
    const trade = tradeOffs(
      side(),
      side({
        exotic: null,
        stats: stats({ [Health]: 95, [Class]: 70, [Grenade]: 130 }),
        sets: ["Bushido ×2"],
      }),
      all,
      0,
    );
    expect(trade.down).toEqual([
      { i: Class, by: -30 },
      { i: Health, by: -5 },
    ]);
    expect(trade.up).toEqual([{ i: Grenade, by: 30 }]);
    expect([trade.lost, trade.gained]).toEqual([
      ["Techsec ×2"],
      ["Bushido ×2"],
    ]);
    expect(trade.exotic).toEqual({ from: "Lucky Pants", to: undefined });
    expect(trade.losesNothing).toBe(false);
  });
  it("promises no loss only when everything is known and kept", () => {
    const better = side({ stats: stats({ [Grenade]: 120 }) });
    const free = (to = better, known = all, choices = 0, from = side()) =>
      tradeOffs(from, to, known, choices).losesNothing;
    expect(free()).toBe(true);
    expect(free(better, all, 1)).toBe(false);
    expect(free(better, noHealth)).toBe(false);
    expect(free({ ...better, setsKnown: false })).toBe(false);
    expect(free(better, all, 0, side({ setsKnown: false }))).toBe(false);
    expect(free(better, all, 0, side({ exotic: undefined }))).toBe(false);
    expect(free({ ...better, exotic: worn("Wormhusk Crown") })).toBe(false);
    expect(free(better, all, 0, side({ exotic: null }))).toBe(true);
  });
  it("compares the perks of two copies of one Exotic", () => {
    const swap = (perks?: string[]) =>
      tradeOffs(
        side(),
        side({ exotic: { id: "2", name: "Lucky Pants", perks } }),
        all,
        0,
      );
    expect(swap(["Lucky Pants perk"]).losesNothing).toBe(true);
    expect(swap(["Other"])).toMatchObject({
      perks: { name: "Lucky Pants", from: "Lucky Pants perk", to: "Other" },
      loses: true,
      losesNothing: false,
    });
    expect(swap()).toMatchObject({ perksKnown: false, losesNothing: false });
  });
  it("does not count points over 200 as lost or gained", () => {
    const at = (n: number) => side({ stats: stats({ [Grenade]: n }) });
    const trade = tradeOffs(at(210), at(200), all, 0);
    expect(trade).toMatchObject({ down: [], over: [Grenade] });
    expect(trade.losesNothing).toBe(true);
    // The table shows the same number.
    expect(tradeOffs(at(210), at(190), all, 0).down).toEqual([
      { i: Grenade, by: -20 },
    ]);
  });
  it("leaves out what it can't tell", () => {
    const trade = tradeOffs(
      side(),
      side({ stats: stats({ [Health]: 10 }), sets: [], setsKnown: false }),
      noHealth,
      0,
    );
    expect(trade.down).toEqual([]);
    expect(trade.lost).toEqual([]);
    expect(trade.unknown).toEqual([Health]);
    expect(trade.keepsNumbers).toBe(false);
  });
});

it("says what each target and rank means to the solver", () => {
  const ranked = goals({
    targets: stats().map((_, i) => ({ [Health]: 90, [Super]: 60 })[i] ?? 0),
    priorities: stats().map((_, i) => ({ [Weapons]: 2, [Health]: 2 })[i] ?? 0),
  });
  const say = (g: ArmorGoals, i: number) => goalMeaning(g, i);
  expect(say(ranked, Weapons)).toBe(
    "Goes as high as possible, up to 200. Equal with Health.",
  );
  expect(say(ranked, Health)).toBe("Stops counting at 90. Equal with Weapons.");
  expect(say(ranked, Super)).toBe("Counts last. Stops counting at 60.");
  expect(say(ranked, Class)).toBe("Not counted.");
  // Without ranks one stat is raised after the targets.
  expect(say(goals(), Grenade)).toBe("Goes as high as possible, up to 200.");
  const old = goals({ targets: ranked.targets });
  expect(say(old, Grenade)).toContain("after your targets");
  expect(say(old, Health)).toBe("Stops counting at 90.");
  const both = { ...old, priority: Health };
  expect(say(both, Health)).toBe(
    "Reaching 90 comes first. Points above 90 still count, after your other targets.",
  );
  expect(goalMeaning({ ...both, ranking: "energy" }, Health)).toContain(
    "only decide between results that tie.",
  );
  expect(goalMeaning({ ...old, ranking: "edits" }, Grenade)).toContain("tie");
});
