import type {
  DestinyClassType,
  NormalizedArmorItem,
  NormalizedDestinyItem,
} from "./inventory";
import { getItemStatTotals } from "./inventory";
import { SLOTS, STATS, eligible } from "../planner/model";
import { solve } from "../planner/search";
import type { ItemTagMap } from "./tags";

export type OptimizerGoal = {
  classType: DestinyClassType;
  minimumStats?: Partial<Record<string, number>>;
  preferredStats: string[];
};

export type OptimizerResult = {
  items: NormalizedArmorItem[];
  missingSlots: string[];
  score: number;
  statTotals: Record<string, number>;
};

export function rankArmorForGoal({
  goal,
  items,
  tagMap = {},
}: {
  goal: OptimizerGoal;
  items: readonly NormalizedDestinyItem[];
  tagMap?: ItemTagMap;
}): OptimizerResult {
  // Retain the old summary API, delegating every complete search to the
  // same whole-set solver as the planner. Partial inventory is diagnostic.
  const pool = items.filter(
    (i): i is NormalizedArmorItem =>
      i.kind === "armor" &&
      eligible(i, goal.classType) &&
      !tagMap[i.id]?.includes("slop"),
  );
  const missingSlots = SLOTS.filter(
    (slot) => !pool.some((i) => i.slotName === slot),
  );
  const priority = Math.max(
    0,
    STATS.findIndex((s) => s === goal.preferredStats[0]),
  );
  const best = solve({
    items: pool,
    cls: goal.classType,
    offset: STATS.map(() => 0),
    excluded: [],
    draft: {
      name: "",
      selected: {},
      pins: [],
      excluded: [],
      targets: STATS.map((s) => goal.minimumStats?.[s] ?? 0),
      priority,
      sets: {},
      allowMods: false,
      mods: {},
    },
  }).matches[0];
  const chosen: NormalizedArmorItem[] = [];
  for (const slot of SLOTS) {
    const candidate = pool.find(
      (i) =>
        i.slotName === slot &&
        (best
          ? best.ids.includes(i.id)
          : missingSlots.length &&
            (i.rarity !== "Exotic" ||
              !chosen.some((v) => v.rarity === "Exotic"))),
    );
    if (candidate) chosen.push(candidate);
  }
  return {
    items: chosen,
    missingSlots,
    score: best ? best.stats[priority] - best.missing : 0,
    statTotals: getItemStatTotals(chosen),
  };
}
