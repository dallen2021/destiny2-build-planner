import { armorHashes } from "../gear";
import type { ArmorGoals } from "../model";
import { goalError, rankedGoals } from "../goals";
import { abilityCatalog } from "./catalog";
import { evaluatePlan } from "./evaluate";
import type { AbilityContext, AbilityPlan, Edit } from "./types";

type Goals = ArmorGoals & {
  /** Raw preview totals, including the current plan's selected fragments. */
  totals: number[];
};

type Suggestion = {
  edits: Extract<Edit, { kind: "socket" }>[];
  delta: number[];
  /** Remaining deficits in planner stat order. */
  gaps: number[];
};

// Exact search over additions only. The indexed fragment sockets share a
// pool for each subclass. Nine positive, unconditional options at most in
// the reviewed manifest. Preserve free capacity when another pick adds no benefit.
export function suggestFragments(
  plan: AbilityPlan,
  goals: Goals,
  context: AbilityContext = {},
): Suggestion | null {
  const { targets, priority, totals } = goals;
  if (
    goalError(goals) ||
    totals.length !== armorHashes.length ||
    armorHashes.some((_, i) => !Number.isSafeInteger(totals[i]))
  )
    return null;
  const ranks = rankedGoals(goals);
  const desired = ranks?.desired ?? targets;
  const { issues, selected, fragments, recommendations } = evaluatePlan(
    plan,
    context,
  );
  if (issues.length || !selected || !fragments || fragments.remaining <= 0)
    return null;
  const sub = abilityCatalog.subclasses[plan.subclassHash];
  const free = sub.sockets.filter(
    (s) => s.role === "fragment" && !selected[s.index],
  );
  if (!free.length) return null;
  const matches = new Set(
    recommendations.flatMap((r) =>
      r.edit?.kind === "socket" ? [r.edit.plugHash] : [],
    ),
  );
  const existing = new Set(Object.values(plan.sockets));
  const candidates = free[0].choices
    .flatMap((hash) => {
      if (existing.has(hash) || free.some((s) => !s.choices.includes(hash)))
        return [];
      const plug = abilityCatalog.plugs[hash];
      if (plug.investments.some((i) => i.conditional || i.value < 0)) return [];
      const delta = armorHashes.map(
        (h) => plug.investments.find((i) => i.statHash === h)?.value ?? 0,
      );
      if (
        !delta.some((n, i) => n > 0 && desired[i] > 0 && totals[i] < desired[i])
      )
        return [];
      return [{ hash, delta, cost: plug.cost! }];
    })
    .sort((a, b) => a.hash - b.hash);
  let best: Suggestion = { edits: [], gaps: [], delta: [] };
  let bestStats: number[] = [],
    bestCost: number[] = [];
  function visit(
    start: number,
    left: number,
    picks: number[],
    delta: number[],
    synergies: number,
  ) {
    const stats = totals.map((n, i) => n + delta[i]);
    const gaps = desired.map((target, i) =>
      target > 0 ? Math.max(0, target - stats[i]) : 0,
    );
    const missing = gaps.reduce((sum, g) => sum + g, 0);
    const cost = ranks
      ? [picks.length, -synergies]
      : [missing, gaps[priority], picks.length, -synergies];
    const difference = cost.findIndex((v, i) => v !== bestCost[i]);
    const comparison = bestStats.length
      ? ranks?.compare(stats, bestStats) ||
        (difference < 0 ? 0 : cost[difference] - bestCost[difference])
      : -1;
    if (comparison < 0) {
      bestStats = stats;
      bestCost = cost;
      best = {
        edits: picks.map((plugHash, i) => ({
          kind: "socket",
          index: free[i].index,
          plugHash,
        })),
        delta,
        gaps: gaps.map((n, i) => (targets[i] ? n : 0)),
      };
    }
    if (!missing || picks.length === free.length) return;
    for (let i = start; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.cost > left || !c.delta.some((n, j) => n > 0 && gaps[j] > 0))
        continue;
      visit(
        i + 1,
        left - c.cost,
        [...picks, c.hash],
        delta.map((n, j) => n + c.delta[j]),
        synergies + Number(matches.has(c.hash)),
      );
    }
  }
  visit(
    0,
    fragments.remaining,
    [],
    armorHashes.map(() => 0),
    0,
  );
  return best.edits.length ? best : null;
}
