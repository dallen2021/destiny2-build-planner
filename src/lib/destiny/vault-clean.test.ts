import { describe, expect, it } from "vitest";

import {
  ARMOR_3_STAT_NAME_BY_HASH,
  type NormalizedDestinyItem,
} from "./inventory";
import { evaluateVaultItems, reviewVault } from "./vault-clean";

function makeItem(
  overrides: Partial<NormalizedDestinyItem>,
): NormalizedDestinyItem {
  return {
    bucket: { hash: 3448274439, name: "Helmet", scope: "character" },
    bucketHash: 3448274439,
    characterId: null,
    className: "Hunter",
    classType: 1,
    damageType: { color: null, hash: null, icon: null, name: null },
    description: null,
    gearTier: 2,
    icon: null,
    iconLayers: {
      background: null,
      featuredWatermark: null,
      ornamentWatermark: null,
      overlay: null,
      shelvedWatermark: null,
      watermark: null,
    },
    id: "item-1",
    isEquipped: false,
    itemHash: 1001,
    itemInstanceId: "item-1",
    kind: "armor",
    location: "vault",
    masterwork: null,
    name: "Test Item",
    ornament: null,
    perks: [],
    power: 320,
    quantity: 1,
    rarity: "Legendary",
    setData: null,
    slot: { hash: 3448274439, name: "Helmet", order: 10 },
    slotName: "Helmet",
    sockets: [],
    statTotal: 55,
    stats: [
      {
        display: "bar",
        hash: 2996146975,
        name: "Weapons",
        sortOrder: 1,
        value: 10,
      },
    ],
    state: {
      adept: false,
      canEquip: true,
      canTransfer: true,
      crafted: false,
      enhanced: false,
      locked: false,
      masterworked: false,
      tracked: false,
    },
    tier: "Legendary",
    weaponTier: null,
    ...overrides,
  };
}

describe("evaluateVaultItems", () => {
  it("protects keep and peak tags", () => {
    const [recommendation] = evaluateVaultItems([makeItem({})], {
      "item-1": ["peak"],
    });

    expect(recommendation.action).toBe("save");
    expect(recommendation.reasons).toContain("Protected by a save tag.");
  });

  it("marks manually tagged slop as a delete candidate", () => {
    const [recommendation] = evaluateVaultItems([makeItem({})], {
      "item-1": ["slop"],
    });

    expect(recommendation.action).toBe("delete-candidate");
    expect(recommendation.reasons).toContain("Manually tagged as slop.");
  });

  it("keeps exotics and equipped gear", () => {
    const recommendations = evaluateVaultItems([
      makeItem({ id: "exotic", tier: "Exotic" }),
      makeItem({ id: "equipped", isEquipped: true }),
    ]);

    expect(
      recommendations.map((recommendation) => recommendation.action),
    ).toEqual(["save", "save"]);
  });

  it("flags lower-scoring duplicate low-tier armor conservatively", () => {
    const recommendations = evaluateVaultItems([
      makeItem({ gearTier: 5, id: "best", statTotal: 75 }),
      makeItem({ gearTier: 1, id: "dupe", statTotal: 54 }),
    ]);

    expect(
      recommendations.find((item) => item.itemId === "dupe"),
    ).toMatchObject({
      action: "delete-candidate",
      confidence: "low",
    });
  });
});

describe("Vault Clean protection by instance", () => {
  const armor = makeItem({
    gearTier: 3,
    stats: Object.entries(ARMOR_3_STAT_NAME_BY_HASH).map(([hash, name], i) => ({
      hash: Number(hash),
      name,
      display: "bar",
      sortOrder: i,
      value: [0, 10, 10, 10, 10, 20][i],
    })),
    statTotal: 60,
  });
  const id = armor.id;
  function review(...items: NormalizedDestinyItem[]) {
    return reviewVault(items, { [id]: ["slop"] }, new Map(), false).get(id);
  }
  it("distinguishes a reported zero from a missing or duplicated armor stat", () => {
    expect(review(armor)?.group).toBe("Review");
    const missing = armor.stats.slice(1);
    expect(review({ ...armor, stats: missing })?.group).toBe("Verify");
    expect(review({ ...armor, stats: [...missing, missing[0]] })?.group).toBe(
      "Verify",
    );
  });
  it("protects the equipped copy without using its location to downgrade a better one", () => {
    const worn = {
      ...armor,
      id: "worn",
      itemInstanceId: "worn",
      isEquipped: true,
      location: "equipped" as const,
    };
    const better = { ...armor, power: 480 };
    for (const items of [
      [worn, better],
      [better, worn],
    ]) {
      const report = reviewVault(items, {}, new Map(), false);
      expect(report.get("worn")?.group).toBe("Protected");
      expect(report.get(id)?.group).toBe("Keep");
      expect(
        evaluateVaultItems(items).find((r) => r.itemId === id)?.action,
      ).toBe("save");
    }
  });
  it("withholds advice for unknown identities or unavailable stats", () => {
    const variants: Partial<NormalizedDestinyItem>[] = [
      { name: "Unknown item " + armor.itemHash },
      { tier: null, rarity: null },
      { itemInstanceId: "0" },
      { power: null },
      { power: 0 },
      { power: Number.NaN },
      { location: "catalog" },
      { location: "account" },
      { itemInstanceId: "different-copy" },
      { kind: "weapon", stats: [] },
    ];
    for (const changes of variants) {
      expect(review({ ...armor, ...changes })?.group).toBe("Verify");
    }
  });
  it("combines protective evidence across conflicting rows regardless of order", () => {
    const locked = { ...armor, state: { ...armor.state, locked: true } };
    const worn = { ...armor, isEquipped: true };
    for (const rows of [
      [locked, worn, armor],
      [armor, worn, locked],
    ]) {
      expect(review(...rows)).toEqual({
        group: "Protected",
        reasons: expect.arrayContaining(["Locked", "Equipped"]),
      });
    }
    expect(review(armor, { ...armor })?.group).toBe("Verify");
    expect(review(armor, { ...armor, id: "conflict" })?.group).toBe("Verify");
  });
  it("never downgrades a copy based solely on unreliable duplicate data", () => {
    const other = {
      ...armor,
      id: "other",
      itemInstanceId: "other",
      gearTier: 5,
    };
    const withDuplicate = (item: NormalizedDestinyItem) =>
      reviewVault([armor, item], {}, new Map(), false).get(id)?.group;
    expect(withDuplicate(other)).toBe("Review");
    expect(withDuplicate({ ...other, missingState: true })).toBe("Keep");
    expect(withDuplicate({ ...other, location: "postmaster" })).toBe("Keep");
    expect(withDuplicate({ ...other, stats: [] })).toBe("Keep");
  });
});
