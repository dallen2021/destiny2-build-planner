import { it, expect } from "vitest";
import {
  normalizeDestinyInventory,
  type DestinyItemDefinition,
  type DestinyDefinitionBundle,
} from "../destiny/inventory";

// Reduced public manifest rows. The profile side is synthetic and carries
// only the readings needed to exercise the verified examples.
const [
  blast,
  velocity,
  stability,
  handling,
  reload,
  range,
  cooling,
  impact,
  heat,
  aim,
  accuracy,
  draw,
  ammo,
  magazine,
] = [
  3614673599, 2523465841, 155624089, 943549884, 4188031367, 1240592695,
  4006394725, 4043523819, 3481294762, 1345609583, 1591432999, 447667954,
  1931675084, 3871231066,
];
const stats = (obj: Record<number, number>, conditional = false) =>
  Object.entries(obj).map(([hash, value]) => ({
    statTypeHash: +hash,
    value,
    isConditionallyActive: conditional,
  }));
function plug(
  name: string,
  obj: Record<number, number>,
  category = "tubes",
  conditions: Record<number, number> = {},
): DestinyItemDefinition {
  return {
    displayProperties: { name },
    plug: {
      plugCategoryIdentifier: category,
      uiPlugLabel: category.includes(".stat.") ? "masterwork" : "",
    },
    investmentStats: [...stats(obj), ...stats(conditions, true)],
  };
}
function mw(h: number, other = 0) {
  const extra = [
    stability,
    range,
    handling,
    reload,
    blast,
    velocity,
    accuracy,
    draw,
    ...(h === cooling ? [cooling] : []),
  ];
  return plug(
    "Masterworked",
    { [h]: 10 },
    "v400.plugs.weapons.masterworks.stat.test",
    Object.fromEntries(extra.map((n) => [n, other])),
  );
}
function read(
  base: Record<number, number>,
  reported: Record<number, number>,
  plugs: DestinyItemDefinition[],
  tier: number | null = 5,
  state = 4,
  disabled: boolean | "component" = false,
  isAdept = false,
  progress?: number,
) {
  const definitions: DestinyDefinitionBundle = {
    inventoryItems: {
      1: {
        itemType: 3,
        isAdept,
        stats: { statGroupHash: 8 },
        investmentStats: stats(base),
      },
    },
    statGroups: {
      8: {
        scaledStats: Object.keys(reported).map((key) => {
          const hash = +key;
          const [low, high] =
            hash === cooling
              ? [40, 140]
              : hash === draw
                ? [867, 533]
                : [0, 100];
          return {
            statHash: hash,
            maximumValue: 100,
            displayAsNumeric: hash === draw,
            displayInterpolation: [
              { value: 0, weight: low },
              { value: 100, weight: high },
            ],
          };
        }),
      },
    },
  };
  plugs.forEach((p, i) => (definitions.inventoryItems[10 + i] = p));
  if (progress)
    definitions.inventoryItems[progress] = plug(
      "Enhancement",
      {},
      "crafting.plugs.weapons.mods.enhancers",
      { [range]: 10 },
    );
  const item = normalizeDestinyInventory(
    {
      profileInventory: {
        data: {
          items: [
            { itemHash: 1, itemInstanceId: "7", state, bucketHash: 138197802 },
          ],
        },
      },
      itemComponents: {
        instances: { data: { 7: { gearTier: tier ?? undefined } } },
        stats: {
          data: {
            7: {
              stats: Object.fromEntries(
                Object.entries(reported).map(([key, value]) => [
                  key,
                  { value },
                ]),
              ),
            },
          },
        },
        sockets: {
          disabled: disabled === "component",
          data: {
            7: {
              sockets: [
                ...(progress
                  ? [{ plugHash: progress, isVisible: false, isEnabled: true }]
                  : []),
                ...plugs.map((_, i) => ({
                  plugHash: 10 + i,
                  isEnabled: disabled !== true,
                  isVisible: true,
                })),
              ],
            },
          },
        },
      },
    },
    definitions,
    "planner",
  ).weapons[0];
  return {
    state: item.state,
    values: Object.fromEntries(item.stats.map((s) => [s.hash, s.value])),
    stat: (h: number) => item.stats.find((s) => s.hash === h)!,
  };
}
const mintBase = {
  [velocity]: 59,
  [blast]: 72,
  [stability]: 42,
  [handling]: 20,
  [reload]: 25,
};
const mintReport = {
  [velocity]: 86,
  [blast]: 67,
  [stability]: 33,
  [handling]: 30,
  [reload]: 36,
};
const mintPlugs = [
  plug("Hard Launch", { [velocity]: 16, [stability]: -9, [blast]: -5 }),
  plug(
    "High-Velocity Rounds",
    { [velocity]: 11, [reload]: 11 },
    "magazines_gl",
  ),
  mw(handling),
];
it("reconciles Mint Retrograde, including the duplicated Handling entry, exactly once", () => {
  const { values, stat } = read(mintBase, mintReport, mintPlugs);
  expect(values).toEqual({
    [velocity]: 91,
    [blast]: 72,
    [stability]: 38,
    [handling]: 35,
    [reload]: 41,
  });
  expect(stat(velocity).sources).toEqual([
    [0, 16],
    [1, 11],
    [2, 5],
  ]);
  expect(stat(handling).sources).toEqual([[2, 15]]);
  expect(read(mintBase, values, mintPlugs).values).toEqual(values);
  expect(read(mintBase, mintReport, mintPlugs, 3).stat(velocity).value).toBe(
    89,
  );
});
it("Modified B-7 uses the Cooling Efficiency scale and leaves unlisted readings alone", () => {
  const base = {
    [range]: 32,
    [stability]: 59,
    [handling]: 35,
    [reload]: 70,
    [cooling]: 40,
    [aim]: 70,
  };
  const reported = {
    [range]: 43,
    [stability]: 59,
    [handling]: 26,
    [reload]: 72,
    [cooling]: 115,
    [impact]: 78,
    [heat]: 90,
    [aim]: 70,
  };
  // Aggregate the other perks' net investments. This isn't a claim about that copy's roll.
  const { values, stat } = read(base, reported, [
    plug("Other installed perks", {
      [range]: 11,
      [handling]: -9,
      [reload]: 2,
      [cooling]: 25,
    }),
    mw(cooling),
  ]);
  expect(stat(cooling).maximum).toBe(140);
  expect(values).toEqual({
    ...reported,
    [range]: 48,
    [stability]: 64,
    [handling]: 31,
    [reload]: 77,
    [cooling]: 120,
  });
});
it("leaves locked non-masterworked Tier 5 Hushed Whisper untouched", () => {
  const reported = {
    [impact]: 76,
    [accuracy]: 72,
    [stability]: 60,
    [handling]: 66,
    [reload]: 42,
    [aim]: 62,
    [draw]: 667,
  };
  expect(
    read({ ...reported, [draw]: 60 }, reported, [mw(handling)], 5, 1).values,
  ).toEqual(reported);
});
it("Witherhoard keeps its catalyst total, signed plugs and capped marginal gains", () => {
  const reported = {
    [stability]: 68,
    [handling]: 100,
    [velocity]: 12,
    [blast]: 5,
    [reload]: 33,
    [aim]: 84,
    [ammo]: 46,
    [magazine]: 6,
  };
  const { values, stat } = read(
    { [stability]: 63, [handling]: 48 },
    reported,
    [
      plug("Countermass", { [stability]: 10, [handling]: 10 }),
      plug("Black Powder", { [stability]: -10, [blast]: 5 }),
      plug("Composite Stock", { [stability]: 5, [handling]: 5 }),
      plug(
        "Catalyst",
        { [handling]: 40 },
        "v490.new.grenade_launcher0.masterwork",
      ),
    ],
    null,
    5,
  );
  expect(values).toEqual(reported);
  expect(stat(stability).sources).toEqual([
    [0, 10],
    [1, -10],
    [2, 5],
  ]);
  expect(stat(handling)).toMatchObject({
    capped: true,
    sources: [
      [0, 7],
      [2, 2],
      [3, 37],
    ],
  });
});
it("doesn't infer tier bonuses for disabled, legacy, unknown, partial or contradictory data", () => {
  for (const tier of [0, 6, 2.5, null])
    expect(read(mintBase, mintReport, mintPlugs, tier).values).toEqual(
      mintReport,
    );
  const disabled = read(mintBase, mintReport, mintPlugs, 5, 4, "component");
  expect(disabled.values).toEqual(mintReport);
  expect(disabled.stat(velocity).sources).toBeUndefined();
  expect(read(mintBase, mintReport, mintPlugs, 5, 4, true).values).toEqual(
    mintReport,
  );
  expect(
    read(mintBase, mintReport, [...mintPlugs.slice(0, 2), mw(handling, 3)])
      .values,
  ).toEqual(mintReport);
  expect(
    read(mintBase, mintReport, [mw(handling)]).stat(velocity),
  ).toMatchObject({ value: 86 });
  expect(
    read(mintBase, { [velocity]: 88 }, mintPlugs).stat(velocity).sources,
  ).toBeUndefined();
});

it("recovers Cold Front's clamped Stability without creating unreported stats", () => {
  const plugs = [plug("Full Bore", { [stability]: -9 }), mw(range)];
  const base = { [stability]: 7, [range]: 40 };
  const zero = read(base, { [stability]: 0, [blast]: 0 }, plugs);
  expect(zero.values).toEqual({ [stability]: 3 });
  expect(zero.stat(stability)).toMatchObject({ reported: 0, tierBonus: 5 });
  expect(read(base, { [stability]: 3 }, plugs).values).toEqual(zero.values);
  expect(read(base, { [stability]: 0 }, plugs, 2).values).toEqual({});
  expect(read(base, {}, plugs).values).toEqual({});
});

it("explains a tiered crafted intrinsic only when the reported stats corroborate it", () => {
  // Adaptive Burst (451371216), reduced to its primary and one secondary.
  const frame = {
    ...plug("Adaptive Burst", { [handling]: 10 }, "intrinsics", { [range]: 2 }),
    itemTypeDisplayName: "Enhanced Intrinsic",
  };
  const base = { [handling]: 20, [range]: 40 };
  const report = { [handling]: 35, [range]: 45 };
  const result = read(base, report, [frame], 5, 8);
  expect(result.values).toEqual(report);
  expect(result.stat(handling).sources).toEqual([[0, 15]]);
  expect(result.stat(range).sources).toEqual([[0, 5]]);
  expect(read(base, { [range]: 42 }, [frame], 5, 8).stat(range)).toMatchObject({
    value: 45,
    reported: 42,
    intrinsicBonus: 3,
  });
  const unresolved = read(base, { [range]: 41 }, [frame], 5, 8);
  expect(unresolved.stat(range).value).toBe(41);
  expect(unresolved.stat(range).sources).toBeUndefined();
  expect(
    read(base, report, [frame], 5, 8, false, true).stat(range).sources,
  ).toBeUndefined();
  expect(read(base, report, [frame], 5, 0).stat(range).sources).toBeUndefined();
});

it("rebuilds tiered frame timing, secondary stats and capped values once", () => {
  const bow = plug("Precision Frame", { [draw]: 10 }, "intrinsics", {
    [accuracy]: 2,
    [stability]: 2,
    [handling]: 2,
    [reload]: 2,
  });
  const base = {
    [draw]: 86,
    [accuracy]: 67,
    [stability]: 43,
    [handling]: 70,
    [reload]: 50,
  };
  const report = {
    [draw]: 546,
    [accuracy]: 69,
    [stability]: 45,
    [handling]: 72,
    [reload]: 52,
  };
  const result = read(base, report, [bow], 4, 8);
  expect(result.values).toEqual({
    [draw]: 533,
    [accuracy]: 71,
    [stability]: 47,
    [handling]: 74,
    [reload]: 54,
  });
  expect(read(base, result.values, [bow], 4, 8).values).toEqual(result.values);
  // Effective investments include the other installed perks. Charge Time
  // and Blast Radius respectively are outside these secondary comparisons.
  for (const [primary, hashes, before, after] of [
    [
      2961396640,
      [range, stability, handling, reload],
      [25, 38, 64, 48],
      [28, 41, 67, 51],
    ],
    [
      blast,
      [velocity, stability, handling, reload],
      [99, 18, 68, 77],
      [100, 21, 71, 80],
    ],
  ] as const) {
    const values = (v: readonly number[]) =>
      Object.fromEntries(hashes.map((h, i) => [h, v[i]]));
    const frame = plug(
      "Frame",
      { [primary]: 10 },
      "intrinsics",
      values([2, 2, 2, 2]),
    );
    expect(
      read(values(before.map((n) => n - 2)), values(before), [frame], 5, 8)
        .values,
    ).toEqual(values(after));
  }
});

// The weapon AND the mod carry isAdept. The mod's +10 is conditional,
// unlike a barrel or magazine. Use the actual investment shapes.
const adeptMod = (hash: number) => ({
  ...plug("Mod", {}, "v400.weapon.mod_guns", { [hash]: 10 }),
  isAdept: true,
});
it("uses installed enhancement progress on Adept secondaries, independent of level", () => {
  const frame = plug("Heavy Burst", { [reload]: 10 }, "intrinsics", {
    [range]: 2,
    [handling]: 2,
    [stability]: 2,
  });
  const plugs = [frame, adeptMod(range)];
  const gun = (progress?: number, tier?: number) =>
    read(
      { [range]: 56, [handling]: 39, [stability]: 39, [reload]: 40 },
      { [range]: 68, [handling]: 41, [stability]: 41, [reload]: 50 },
      plugs,
      tier ?? null,
      8,
      false,
      true,
      progress,
    );
  expect(gun().stat(range).value).toBe(68);
  expect(gun(2728416798).stat(range).value).toBe(69);
  const result = gun(2728416796);
  expect(result.state).toMatchObject({ enhanced: true, enhancementTier: 3 });
  expect(result.stat(range)).toMatchObject({
    value: 70,
    reported: 68,
    intrinsicBonus: 2,
    sources: [
      [1, 4],
      [2, 10],
    ],
  });
  expect(result.values).toEqual({
    [range]: 70,
    [handling]: 43,
    [stability]: 43,
    [reload]: 50,
  });
  expect(gun(2728416796, 5).stat(range).value).toBe(73);
  const glaive = plug("Aggressive Glaive", { [1842278586]: 10 }, "intrinsics", {
    [range]: 2,
    [handling]: 2,
    [reload]: 2,
  });
  expect(
    read(
      { [range]: 81, [handling]: 52, [reload]: 43 },
      {
        [range]: 83,
        [handling]: 54,
        [reload]: 55,
        3555269338: 0,
        2715839340: 0,
      },
      [glaive, adeptMod(reload)],
      null,
      8,
      false,
      true,
      2728416796,
    ).values,
  ).toEqual({
    [range]: 85,
    [handling]: 56,
    [reload]: 57,
    3555269338: 0,
    2715839340: 0,
  });
});

it("requires an enabled Adept weapon mod and corroborated reading for the secondary bonus", () => {
  const frame = plug("Intrinsic", { [handling]: 10 }, "intrinsics", {
    [range]: 2,
  });
  const mod = adeptMod(range);
  const result = (
    reported: number,
    candidate = mod,
    adept = true,
    disabled = false,
  ) =>
    read(
      { [range]: 56 },
      { [range]: reported },
      [frame, candidate],
      null,
      32,
      disabled,
      adept,
      2728416796,
    ).stat(range);
  expect(result(68)).toMatchObject({
    value: 70,
    reported: 68,
    sources: [
      [1, 4],
      [2, 10],
    ],
  });
  expect(result(70).reported).toBeUndefined();
  expect(result(70).value).toBe(70);
  expect(result(69).value).toBe(69);
  expect(result(68, mod, false).sources).toBeUndefined();
  expect(result(68, mod, true, true).value).toBe(68);
  expect(result(68, { ...mod, isAdept: false }).value).toBe(68);
  expect(
    result(68, { ...mod, plug: { plugCategoryIdentifier: "frames" } }).value,
  ).toBe(68);
});
