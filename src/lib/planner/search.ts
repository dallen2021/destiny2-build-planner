import { indexItemCopies } from "../destiny/item-copies";
import {
  abilitySearchStatus,
  type AbilitySource,
} from "./abilities/search-status";
import {
  SLOTS,
  STATS,
  eligible,
  options,
  reportedStat,
  setName,
  type Draft,
  type Item,
  type Mod,
} from "./model";

export type Request = {
  items: Item[];
  draft: Draft;
  cls: number | null;
  offset: number[];
  excluded: string[];
  character?: string;
  /** Same-refresh observations, required only for a draft with an ability plan. */
  abilitySource?: AbilitySource;
  tryId?: string;
};
export type Match = {
  ids: string[];
  mods: Record<string, Mod[]>;
  stats: number[];
  missing: number;
  overflow: number;
  edits: number;
  moves: number;
  energy: number | null;
};
export type Result = {
  matches: Match[];
  complete: boolean;
  error?: string;
  visited: number;
};

const noCombination =
  "No legal combination. Check your set requirements, pins and Exotic slots.";

// A proof that the constraints cannot be met can happen before the first
// visit. Keep that outcome distinct from validation errors on the same wire.
export function searchBlocked(result: Result) {
  return !!result.error && result.error !== noCombination;
}

type Score = Omit<Match, "ids" | "mods">;
type Choice = Pick<Match, "stats" | "energy" | "edits" | "moves"> & {
  item: Item;
  mods: Mod[];
  setIndex: number;
  exotic: boolean;
};

// Six stats give 64 subsets, indexed by a bit per stat. A slot may offer
// either +10 Health or +10 Grenade, but cannot necessarily supply both.
const subsets = STATS.reduce<number[][]>(
  (all, _, i) => [...all, ...all.map((indices) => [...indices, i])],
  [[]],
);

const MAX_MATCHES = 3;
type Plan = {
  matchLimit: number;
  choices: { row: Choice; next: Plan }[];
  maxPoints: number[];
  minStats: number[];
  minEdits: number;
  minMoves: number;
  maxEnergy: number | null;
};

// At a given slot, the outstanding set counts and the Exotic flag determine
// which suffixes are legal. Compute this once per state, keeping the original
// row order for ties. Each bound may come from a different legal completion.
function buildPlan(groups: { rows: Choice[] }[], need: number[]) {
  const end: Plan = {
    matchLimit: 1,
    choices: [],
    maxPoints: subsets.map(() => 0),
    minStats: STATS.map(() => 0),
    minEdits: 0,
    minMoves: 0,
    maxEnergy: 0,
  };
  const cache = groups.map(() => new Map<string, Plan | null>());
  function suffix(depth: number, exotic: boolean): Plan | null {
    if (need.reduce((sum, n) => sum + n, 0) > groups.length - depth)
      return null;
    if (depth === groups.length) return end;
    const key = Number(exotic) + ":" + need.join(",");
    const cached = cache[depth].get(key);
    if (cached !== undefined) return cached;

    const plan: Plan = {
      matchLimit: 0,
      choices: [],
      maxPoints: subsets.map((_, mask) => (mask ? -Infinity : 0)),
      minStats: STATS.map(() => Infinity),
      minEdits: Infinity,
      minMoves: Infinity,
      maxEnergy: null,
    };
    for (const row of groups[depth].rows) {
      if (exotic && row.exotic) continue;
      const i = row.setIndex;
      const required = i >= 0 && need[i] > 0;
      if (required) need[i]--;
      const next = suffix(depth + 1, exotic || row.exotic);
      if (required) need[i]++;
      if (!next) continue;

      plan.choices.push({ row, next });
      // options() always emits one unchanged row per item. Count each gear
      // combination once so even fully pinned searches can prune mod variants.
      if (!row.mods.length)
        plan.matchLimit = Math.min(
          MAX_MATCHES,
          plan.matchLimit + next.matchLimit,
        );
      plan.minEdits = Math.min(plan.minEdits, row.edits + next.minEdits);
      plan.minMoves = Math.min(plan.minMoves, row.moves + next.minMoves);
      // A single unknown energy value makes the whole loadout unknown.
      // Zero is an optimistic floor because the final tiebreak uses null as 0.
      if (row.energy != null && next.maxEnergy != null)
        plan.maxEnergy = Math.max(
          plan.maxEnergy ?? 0,
          row.energy + next.maxEnergy,
        );
      for (let j = 0; j < STATS.length; j++) {
        plan.minStats[j] = Math.min(
          plan.minStats[j],
          row.stats[j] + next.minStats[j],
        );
      }
      for (let mask = 1; mask < subsets.length; mask++) {
        let sum = next.maxPoints[mask];
        for (const j of subsets[mask]) sum += row.stats[j];
        plan.maxPoints[mask] = Math.max(plan.maxPoints[mask], sum);
      }
    }
    const result = plan.choices.length ? plan : null;
    cache[depth].set(key, result);
    return result;
  }
  return suffix(0, false);
}

export function solve(request: Request, budgetMs = 1600): Result {
  const { items, draft, cls, excluded, character } = request;
  const start = performance.now();
  const result: Result = { matches: [], complete: true, visited: 0 };
  const fail = (error: string) => ({ ...result, error });
  const projection = abilitySearchStatus(request);
  if ("error" in projection) return fail(projection.error);
  const skips = new Set([...draft.excluded, ...excluded]);
  const copies = character ? indexItemCopies(items) : null;
  const eligibleItems = items.filter(
    (i) =>
      i.kind === "armor" &&
      (!copies ||
        (i.id !== "0" &&
          i.id === i.itemInstanceId &&
          copies.get(i.id) === i)) &&
      eligible(i, cls) &&
      !skips.has(i.id),
  );
  const pins = eligibleItems.filter((i) => draft.pins.includes(i.id));
  if (pins.length !== draft.pins.length)
    return fail(
      "A pinned item is missing, unverified or excluded. Check your inventory, pins and Slop tags.",
    );
  if (new Set(pins.map((i) => i.slotName)).size !== pins.length)
    return fail("Two pieces are pinned to the same slot.");
  if (pins.filter((i) => i.rarity === "Exotic").length > 1)
    return fail("Only one Exotic armor piece can be equipped.");
  const sets = Object.entries(draft.sets).filter(([, count]) => count > 0);
  const { targets, priority, ranking = "stat" } = draft;
  // Character-bound searches require real readings for each objective.
  // The standalone summary ranker also accepts legacy, name-only stats.
  const required = STATS.map((_, i) => i).filter(
    (i) => targets[i] > 0 || priority === i,
  );
  const valid = character
    ? eligibleItems.filter((item) =>
        required.every((i) => reportedStat(item, i) !== null),
      )
    : eligibleItems;
  const unchecked = pins.find((item) => !valid.includes(item));
  if (unchecked) {
    const missing = required
      .filter((i) => reportedStat(unchecked, i) === null)
      .map((i) => STATS[i]);
    return fail(
      `Refresh inventory to verify ${missing.join(", ")} on the pinned ${unchecked.slotName}.`,
    );
  }
  type Cost = Pick<Score, "edits" | "energy">;
  const rank = (a: Cost, b: Cost) =>
    ranking === "edits"
      ? a.edits - b.edits
      : ranking === "energy"
        ? (b.energy ?? -1) - (a.energy ?? -1)
        : 0;

  function preference(v: Choice) {
    return (
      Math.min(200, v.stats[priority]) +
      v.stats.reduce((s, n, j) => s + Math.min(n, targets[j] / 5) * 2, 0)
    );
  }
  const groups = SLOTS.map((slot) => {
    const pin = pins.find((i) => i.slotName === slot);
    const pool = pin ? [pin] : valid.filter((i) => i.slotName === slot);
    const rows = pool.flatMap((item) =>
      options(item, draft.allowMods).map(({ stats, mods, free }) => ({
        stats,
        mods,
        energy: free,
        item,
        setIndex: sets.findIndex(([name]) => name === setName(item)),
        exotic: item.rarity === "Exotic",
        edits: mods.length + Number(draft.selected[slot] !== item.id),
        moves: Number(
          item.location === "vault" || item.characterId !== character,
        ),
      })),
    );
    rows.sort(
      (a, b) =>
        rank(a, b) ||
        preference(b) - preference(a) ||
        a.mods.length - b.mods.length ||
        a.item.id.localeCompare(b.item.id),
    );
    return { slot, rows };
  }).sort((a, b) => a.rows.length - b.rows.length);
  const empty = groups.filter((g) => !g.rows.length);
  const incomplete = empty.filter((g) =>
    eligibleItems.some((i) => i.slotName === g.slot),
  );
  if (incomplete.length)
    return fail(
      "Refresh inventory to verify the required stats for " +
        incomplete.map((g) => g.slot).join(", ") +
        ".",
    );
  if (empty.length)
    return fail(
      "No eligible gear for " + empty.map((g) => g.slot).join(", ") + ".",
    );
  const plan = buildPlan(
    groups,
    sets.map(([, n]) => Math.ceil(n)),
  );
  if (!plan) return fail(noCombination);
  const limit = plan.matchLimit;
  const stack: Choice[] = [];
  const stats = projection.offset.slice();
  const matches = result.matches;
  const compareScore = (a: Score, b: Score) =>
    a.missing - b.missing ||
    rank(a, b) ||
    Math.min(200, b.stats[priority]) - Math.min(200, a.stats[priority]) ||
    a.overflow - b.overflow ||
    a.edits - b.edits ||
    a.moves - b.moves ||
    (b.energy ?? 0) - (a.energy ?? 0);
  const compare = (a: Match, b: Match) =>
    compareScore(a, b) || a.ids.join(",").localeCompare(b.ids.join(","));

  // Only use this scratch vector during comparison. Accepted matches take
  // their own copy of the actual stats and preserve the original tiebreakers.
  const bestStats = stats.slice();
  function visit(
    left: Plan,
    edits: number,
    moves: number,
    energy: number | null,
  ) {
    if (
      (result.visited++ & 1023) === 0 &&
      performance.now() - start >= budgetMs
    ) {
      result.complete = false;
      return;
    }
    const last = matches.length === limit ? matches[limit - 1] : null;
    // Once the cutoff meets every target, a stat-ranked build must at least
    // tie its capped priority stat. Check this before scanning other subsets.
    const minPriority =
      last && last.missing === 0 && ranking === "stat"
        ? Math.min(200, last.stats[priority])
        : -Infinity;
    if (stats[priority] + left.maxPoints[1 << priority] < minPriority) return;
    const leaf = !left.choices.length;
    let missing = 0;
    let overflow = 0;
    let mask = 0;

    for (let j = 0; j < STATS.length; j++) {
      const low = stats[j] + left.minStats[j];
      const high = stats[j] + left.maxPoints[1 << j];
      bestStats[j] = high;
      if (targets[j] > 0) missing += Math.max(0, targets[j] - high);
      if (last && missing > last.missing) return;
      overflow += Math.max(0, low - 200);
      if (j !== priority && targets[j] > 0 && targets[j] > low) mask |= 1 << j;
    }
    // Different goals can compete for the same stat socket. Every subset of
    // outstanding goals gives a lower bound on how many points must be missed.
    // Use the largest bound, since adding overlapping deficits double-counts them.
    if (last && !leaf) {
      for (let subset = mask; subset; subset = (subset - 1) & mask) {
        let required = 0;
        for (const j of subsets[subset]) required += targets[j] - stats[j];
        missing = Math.max(missing, required - left.maxPoints[subset]);
        if (missing > last.missing) return;

        // The priority competes for the same points. Calculate its ceiling
        // with and without the allowed shortfall. An unset minimum must
        // never create a deficit, even for a negative projected priority.
        const priorityAtTarget =
          stats[priority] + left.maxPoints[subset | (1 << priority)] - required;
        if (targets[priority] > 0) {
          missing = Math.max(missing, targets[priority] - priorityAtTarget);
          if (missing > last.missing) return;
        }
        bestStats[priority] = Math.min(
          bestStats[priority],
          priorityAtTarget + last.missing,
        );
        if (bestStats[priority] < minPriority) return;
      }
    }
    // Keep equal scores in play until we can compare the actual item IDs.
    if (
      last &&
      compareScore(
        {
          missing,
          stats: bestStats,
          overflow,
          edits: edits + left.minEdits,
          moves: moves + left.minMoves,
          energy:
            energy == null || left.maxEnergy == null
              ? null
              : Math.max(0, energy + left.maxEnergy),
        },
        last,
      ) > 0
    )
      return;

    if (leaf) {
      const ids = stack.map((r) => r.item.id);
      const match: Match = {
        ids,
        stats: stats.slice(),
        missing,
        overflow,
        edits,
        moves,
        energy,
        mods: Object.fromEntries(
          stack.filter((r) => r.mods.length).map((r) => [r.item.id, r.mods]),
        ),
      };
      const prior = matches.findIndex((m) =>
        m.ids.every((id, i) => id === ids[i]),
      );
      if (prior !== -1) {
        if (compare(match, matches[prior]) >= 0) return;
        matches.splice(prior, 1);
      }
      matches.push(match);
      matches.sort(compare);
      if (matches.length > limit) matches.pop();
      return;
    }
    for (const { row, next } of left.choices) {
      for (let j = 0; j < STATS.length; j++) stats[j] += row.stats[j];
      stack.push(row);
      visit(
        next,
        edits + row.edits,
        moves + row.moves,
        energy == null || row.energy == null ? null : energy + row.energy,
      );
      stack.pop();
      for (let j = 0; j < STATS.length; j++) stats[j] -= row.stats[j];
      if (!result.complete) break;
    }
  }
  visit(plan, 0, 0, 0);
  return result;
}

export function search(req: Request) {
  const piece = req.items.find((i) => i.id === req.tryId);
  if (!piece) return { withItem: solve(req) };
  const draft = req.draft;
  const pins = draft.pins.filter((id) => id !== piece.id);
  const withItem = solve(
    { ...req, draft: { ...draft, pins: [...pins, piece.id] } },
    1100,
  );
  const without = solve(
    {
      ...req,
      excluded: [...req.excluded, piece.id],
      draft: { ...draft, pins },
    },
    1100,
  );
  return { withItem, without };
}
