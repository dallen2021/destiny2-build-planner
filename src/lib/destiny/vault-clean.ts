import { indexItemCopies } from "./item-copies";
import { ARMOR_3_STAT_NAME_BY_HASH } from "./inventory";
import type { NormalizedDestinyItem } from "./inventory";
import {
  ARMOR_STAT_TOTAL_RULES,
  getArmorTierScore,
  isArmorTierSaveCandidate,
  isLowArmorTierCleanupSignal,
} from "./live-rules";
import type { ItemTag, ItemTagMap } from "./tags";

export type VaultRecommendationAction = "save" | "review" | "delete-candidate";

export type VaultRecommendation = {
  action: VaultRecommendationAction;
  confidence: "high" | "medium" | "low";
  itemId: string;
  reasons: string[];
  score: number;
};

const PROTECTIVE_TAGS: ItemTag[] = ["peak", "keep", "build"];

function hasAnyTag(tags: readonly ItemTag[], checkedTags: readonly ItemTag[]) {
  return checkedTags.some((tag) => tags.includes(tag));
}

export function scoreVaultItem(item: NormalizedDestinyItem): number {
  const gearTierScore = getArmorTierScore(item.gearTier);
  const statScore = item.kind === "armor" ? item.statTotal : 0;
  const powerScore = item.power == null ? 0 : Math.min(item.power / 10, 70);
  const perkScore = item.perks.length * 5;
  const setScore = item.setData ? 20 : 0;
  // Equipped status protects that copy on its own. It cannot make a
  // second piece of equal quality a weaker roll.
  const exoticScore =
    item.tier === "Exotic" || item.rarity === "Exotic" ? 250 : 0;

  return Math.round(
    gearTierScore + statScore + powerScore + perkScore + setScore + exoticScore,
  );
}

function getDuplicateKey(item: NormalizedDestinyItem): string {
  return `${item.kind}:${item.itemHash}:${item.slot.name}:${item.classType ?? "any"}`;
}

function scoreDuplicate(
  scores: Map<string, number>,
  item: NormalizedDestinyItem,
) {
  const key = getDuplicateKey(item);
  scores.set(key, Math.max(scores.get(key) ?? 0, scoreVaultItem(item)));
}

export function evaluateVaultItem({
  bestDuplicateScores,
  item,
  tags,
}: {
  bestDuplicateScores: Map<string, number>;
  item: NormalizedDestinyItem;
  tags: readonly ItemTag[];
}): VaultRecommendation {
  const reasons: string[] = [];
  const score = scoreVaultItem(item);

  if (hasAnyTag(tags, PROTECTIVE_TAGS)) {
    return {
      action: "save",
      confidence: "high",
      itemId: item.id,
      reasons: ["Protected by a save tag."],
      score,
    };
  }

  if (item.isEquipped || item.location === "equipped") {
    return {
      action: "save",
      confidence: "high",
      itemId: item.id,
      reasons: ["Currently equipped."],
      score,
    };
  }

  if (item.tier === "Exotic" || item.rarity === "Exotic") {
    return {
      action: "save",
      confidence: "high",
      itemId: item.id,
      reasons: ["Exotic item; keep unless you manually mark it."],
      score,
    };
  }

  if (item.state.locked)
    return {
      action: "save",
      confidence: "high",
      itemId: item.id,
      reasons: ["Locked in game."],
      score,
    };

  if (tags.includes("slop")) {
    return {
      action: "delete-candidate",
      confidence: "medium",
      itemId: item.id,
      reasons: ["Manually tagged as slop."],
      score,
    };
  }

  if (isArmorTierSaveCandidate(item.gearTier)) {
    return {
      action: "save",
      confidence: "high",
      itemId: item.id,
      reasons: ["Tier 5 gear is currently a chase-quality drop."],
      score,
    };
  }

  if (item.kind === "armor") {
    if (item.statTotal >= ARMOR_STAT_TOTAL_RULES.highArmorStatTotal) {
      return {
        action: "save",
        confidence: "high",
        itemId: item.id,
        reasons: ["High Armor 3.0 stat total."],
        score,
      };
    }

    if (
      item.statTotal > 0 &&
      item.statTotal < ARMOR_STAT_TOTAL_RULES.lowArmorStatTotal
    ) {
      reasons.push("Low stat total.");
    }
  }

  const bestDuplicateScore = bestDuplicateScores.get(getDuplicateKey(item));
  if (bestDuplicateScore != null && bestDuplicateScore - score >= 45) {
    reasons.push("Lower-scoring duplicate of the same item.");
  }

  if (isLowArmorTierCleanupSignal(item.gearTier)) {
    reasons.push("Lower gear tier than current chase gear.");
  }

  if (reasons.length >= 2) {
    return {
      action: "delete-candidate",
      confidence: "low",
      itemId: item.id,
      reasons,
      score,
    };
  }

  return {
    action: reasons.length > 0 ? "review" : "save",
    confidence: reasons.length > 0 ? "medium" : "low",
    itemId: item.id,
    reasons: reasons.length > 0 ? reasons : ["No cleanup risk detected."],
    score,
  };
}

export function evaluateVaultItems(
  items: readonly NormalizedDestinyItem[],
  tagMap: ItemTagMap = {},
): VaultRecommendation[] {
  const bestDuplicateScores = new Map<string, number>();
  for (const item of items) scoreDuplicate(bestDuplicateScores, item);

  return items.map((item) =>
    evaluateVaultItem({
      bestDuplicateScores,
      item,
      tags: tagMap[item.id] ?? [],
    }),
  );
}

const armorStats = new Map(
  Object.keys(ARMOR_3_STAT_NAME_BY_HASH).map((hash, i) => [
    Number(hash),
    1 << i,
  ]),
);

function canAssess(item: NormalizedDestinyItem) {
  if (
    item.missingState ||
    !Number.isSafeInteger(item.power) ||
    item.power! <= 0 ||
    item.location === "catalog" ||
    item.location === "account" ||
    typeof item.itemInstanceId !== "string" ||
    !item.itemInstanceId.trim() ||
    item.itemInstanceId === "0" ||
    item.itemInstanceId !== item.id ||
    !item.name?.trim() ||
    item.name === `Unknown item ${item.itemHash}` ||
    !(item.tier || item.rarity) ||
    item.location === "postmaster"
  )
    return false;

  if (item.kind === "weapon")
    return item.stats.some((s) => Number.isFinite(s.value));
  if (item.kind !== "armor") return false;
  // A zero is valid. Missing or repeated stat rows make the sum unreliable.
  let seen = 0;
  for (const { hash, value } of item.stats) {
    const bit = armorStats.get(hash);
    if (!bit) continue;
    if (seen & bit || !Number.isFinite(value)) return false;
    seen |= bit;
  }
  return seen === (1 << armorStats.size) - 1;
}

type Advice = {
  readonly group: "Protected" | "Verify" | "Keep" | "Review";
  readonly reasons: string[];
};

// Tags and draft protection change independently of the inventory. Only
// repeat the identity, stat and duplicate checks on a new snapshot.
export function prepareVaultReview(
  items: readonly NormalizedDestinyItem[],
  incomplete: boolean,
) {
  const identities = indexItemCopies(items);
  const bestDuplicateScores = new Map<string, number>();
  const copies = new Map<
    string,
    {
      item: NormalizedDestinyItem;
      reasons: Set<string>;
      tagIndex: number;
      reliable: boolean;
    }
  >();
  for (const item of items) {
    // Retain protections from every sighting in the original order.
    const prior = copies.get(item.id);
    const reasons = prior?.reasons ?? new Set<string>();
    if (item.isEquipped || item.location === "equipped")
      reasons.add("Equipped");
    if (item.state.locked) reasons.add("Locked");
    if (item.tier === "Exotic" || item.rarity === "Exotic")
      reasons.add("Exotic");
    // A tag belongs after the first sighting's lock and Exotic evidence.
    const tagIndex = prior?.tagIndex ?? reasons.size;
    if (item.state.crafted) reasons.add("Crafted");
    if (item.state.masterworked) reasons.add("Masterwork");
    const reliable =
      identities.get(item.id) === item && !incomplete && canAssess(item);
    if (reliable) scoreDuplicate(bestDuplicateScores, item);
    copies.set(item.id, { item, reasons, tagIndex, reliable });
  }

  const baseline = new Map<
    string,
    { item: NormalizedDestinyItem; tagIndex: number; original: Advice }
  >();
  function advice(
    item: NormalizedDestinyItem,
    tags: readonly ItemTag[],
  ): Advice {
    const signal = evaluateVaultItem({ item, tags, bestDuplicateScores });
    return {
      group: signal.action === "save" ? "Keep" : "Review",
      reasons: signal.reasons,
    };
  }
  for (const [id, { item, reasons, reliable, tagIndex }] of copies) {
    const original: Advice = reasons.size
      ? { group: "Protected", reasons: Array.from(reasons) }
      : reliable
        ? advice(item, [])
        : { group: "Verify", reasons: ["Incomplete data · verify in game"] };
    baseline.set(id, { item, tagIndex, original });
  }

  return (tags: ItemTagMap, protectedBy: Map<string, string[]>) => {
    const report = new Map<string, Advice>();
    for (const [id, { item, tagIndex, original }] of baseline) {
      const extra = protectedBy.get(id);
      const labels = tags[id];
      if (
        extra?.length ||
        (labels?.length && hasAnyTag(labels, PROTECTIVE_TAGS))
      ) {
        const reasons =
          original.group === "Protected" ? original.reasons.slice() : [];
        let at = tagIndex;
        for (const tag of labels ?? [])
          if (PROTECTIVE_TAGS.includes(tag))
            reasons.splice(at++, 0, "Tag · " + tag);
        const combined = new Set([...(extra ?? []), ...reasons]);
        report.set(id, { group: "Protected", reasons: Array.from(combined) });
      } else if (
        labels?.includes("slop") &&
        original.group !== "Protected" &&
        original.group !== "Verify"
      ) {
        report.set(id, advice(item, labels));
      } else {
        report.set(id, { ...original, reasons: original.reasons.slice() });
      }
    }
    return report;
  };
}

export function reviewVault(
  items: NormalizedDestinyItem[],
  tags: ItemTagMap,
  protectedBy: Map<string, string[]>,
  incomplete: boolean,
) {
  return prepareVaultReview(items, incomplete)(tags, protectedBy);
}
