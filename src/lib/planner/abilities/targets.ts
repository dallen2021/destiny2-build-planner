import { armorHashes } from "../gear";
import type { Draft } from "../model";
import { abilityCatalog } from "./catalog";
import { evaluatePlan } from "./evaluate";
import type { AbilityContext, AbilityPlan, Edit } from "./types";

type Goals = Pick<Draft, "targets" | "priority"> & {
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
  { targets, priority, totals }: Goals,
  context: AbilityContext = {},
): Suggestion | null {
  if (
    !Number.isInteger(priority) ||
    priority < 0 ||
    priority >= armorHashes.length
  )
    return null;
  if (
    [targets, totals].some(
      (row) =>
        row.length !== armorHashes.length ||
        armorHashes.some((_, i) => !Number.isSafeInteger(row[i])),
    ) ||
    targets.some((n) => n < 0 || n > 200)
  )
    return null;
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
        !delta.some((n, i) => n > 0 && targets[i] > 0 && totals[i] < targets[i])
      )
        return [];
      return [{ hash, delta, cost: plug.cost! }];
    })
    .sort((a, b) => a.hash - b.hash);
  let best: Suggestion = { edits: [], gaps: [], delta: [] };
  let bestScore: number[] = [];
  function visit(
    start: number,
    left: number,
    picks: number[],
    delta: number[],
    synergies: number,
  ) {
    const gaps = targets.map((target, i) =>
      target > 0 ? Math.max(0, target - totals[i] - delta[i]) : 0,
    );
    const score = [
      gaps.reduce((sum, g) => sum + g, 0),
      gaps[priority],
      picks.length,
      -synergies,
    ];
    const difference = score.findIndex((v, i) => v !== bestScore[i]);
    if (
      !bestScore.length ||
      (difference !== -1 && score[difference] < bestScore[difference])
    ) {
      bestScore = score;
      best = {
        edits: picks.map((plugHash, i) => ({
          kind: "socket",
          index: free[i].index,
          plugHash,
        })),
        delta,
        gaps,
      };
    }
    if (!score[0] || picks.length === free.length) return;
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
