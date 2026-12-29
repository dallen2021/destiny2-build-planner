import type { SolverItem } from "./solver-input";
import {
  searchPool,
  type CollectionRoll,
  type CollectionSource,
} from "./armor-pool";
import { goalError, rankedGoals } from "./goals";
import {
  abilitySearchStatus,
  type AbilitySource,
} from "./abilities/search-status";
import {
  SLOTS,
  STATS,
  options,
  requiredStats,
  setName,
  type Draft,
  type Item,
  type Mod,
} from "./model";

export type SolverRequest = Request<SolverItem>;
export type Request<T extends SolverItem = Item> = {
  items: T[];
  draft: Draft;
  cls: number | null;
  offset: number[];
  excluded: string[];
  character?: string;
  /** Same-refresh observations, required only for a draft with an ability plan. */
  abilitySource?: AbilitySource;
  tryId?: string;
  manifestVersion?: string;
  /** Explicit opt-in only. Never combine previews with inventory items. */
  collections?: CollectionSource;
};
export type Match = {
  ids: string[];
  /** Acquisition required. Such a result cannot be applied to the draft. */
  collectionRolls?: CollectionRoll[];
  lowTier?: number;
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

type Score = Omit<Match, "ids" | "mods" | "collectionRolls"> & {
  acquisitions?: number;
};
type Choice = Pick<Match, "stats" | "energy" | "edits" | "moves"> & {
  id: string;
  preference: number;
  lowTier: number;
  roll?: CollectionRoll;
  mods: Mod[];
  setIndex: number;
  exotic: boolean;
  effect: number;
  earlier: number;
  variants: { offered: number; seen: number };
};

// A swap with an earlier assignment preserves the IDs, stats, energy and
// edit count. Both variants must actually exist on the opposite piece.
// Keep the first assignment in search order, just like the final scorer.
function canSwapEarlier(stack: Choice[], row: Choice) {
  for (let i = 0; i < stack.length; i++) {
    const prior = stack[i];
    if (prior.earlier & row.effect && row.variants.offered & prior.effect)
      return true;
  }
  return false;
}

// Six stats give 64 subsets, indexed by a bit per stat. A slot may offer
// either +10 Health or +10 Grenade, but cannot necessarily supply both.
const subsets = STATS.reduce<number[][]>(
  (all, _, i) => [...all, ...all.map((indices) => [...indices, i])],
  [[]],
);

const highestBit = subsets.map((_, mask) => 31 - Math.clz32(mask));

const MAX_MATCHES = 3;
const BLOCK = 16;
// A search heuristic only. Any positive weight gives a valid upper bound
// because we subtract it per actual edit and refund the full edit allowance.
const EDIT_WEIGHT = 10;
type Plan = {
  matchLimit: number;
  choices: { row: Choice; next: Plan; net: number }[];
  blocks: number[][];
  maxPoints: number[];
  minStats: number[];
  minEdits: number;
  minMoves: number;
  maxEnergy: number | null;
  maxNet: number;
  visits: number;
  candidates?: Uint32Array;
  screens?: { ceilings: Float64Array; byNeed: Map<number, Uint32Array> }[];
};

// At a given slot, the outstanding set counts and the Exotic flag determine
// which suffixes are legal. Compute this once per state, keeping the original
// row order for ties. Each bound may come from a different legal completion.
function buildPlan(
  groups: { rows: Choice[] }[],
  need: number[],
  goals: number[],
  active: number,
) {
  // Scoring uses every individual stat. Joint bounds only ever query
  // subsets of the requested stats, including the legacy priority.
  const masks = subsets.flatMap((indices, mask) =>
    indices.length === 1 || (mask && !(mask & ~active)) ? [mask] : [],
  );
  // The smaller subset is always earlier. This vector is only used after
  // the child plan has returned, so all depths can share it.
  const sums = new Float64Array(subsets.length);
  const end: Plan = {
    visits: 0,
    matchLimit: 1,
    blocks: [],
    choices: [],
    maxPoints: subsets.map(() => 0),
    minStats: STATS.map(() => 0),
    minEdits: 0,
    minMoves: 0,
    maxEnergy: 0,
    maxNet: 0,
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
      visits: 0,
      matchLimit: 0,
      blocks: [],
      choices: [],
      maxPoints: subsets.map((_, mask) => (mask ? -Infinity : 0)),
      minStats: STATS.map(() => Infinity),
      minEdits: Infinity,
      minMoves: Infinity,
      maxEnergy: null,
      maxNet: -Infinity,
    };
    for (const row of groups[depth].rows) {
      if (exotic && row.exotic) continue;
      const i = row.setIndex;
      const required = i >= 0 && need[i] > 0;
      if (required) need[i]--;
      const next = suffix(depth + 1, exotic || row.exotic);
      if (required) need[i]++;
      if (!next) continue;

      // Keep consecutive variants together. On large vaults a single
      // bound can dismiss an entire block before touching the DFS stack.
      if (plan.choices.length % BLOCK === 0)
        plan.blocks.push(subsets.map(() => -Infinity));
      const block = plan.blocks[plan.blocks.length - 1];
      let net = next.maxNet - row.edits * EDIT_WEIGHT;
      for (const j of goals) net += row.stats[j];
      plan.choices.push({ row, next, net });
      plan.maxNet = Math.max(plan.maxNet, net);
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
      for (const mask of masks) {
        const j = highestBit[mask];
        sums[mask] = sums[mask ^ (1 << j)] + row.stats[j];
        const sum = next.maxPoints[mask] + sums[mask];
        plan.maxPoints[mask] = Math.max(plan.maxPoints[mask], sum);
        block[mask] = Math.max(block[mask], sum);
      }
    }
    const result = plan.choices.length ? plan : null;
    cache[depth].set(key, result);
    return result;
  }
  return suffix(0, false);
}

// A tie is settled by the joined item IDs. An unequal decimal digit before
// either ID ends decides the primary order regardless of any remaining
// slots. Keep prefix, mixed-format and locale-sensitive cases in the search.
function losesTie(stack: Choice[], last: Match) {
  for (let j = 0; j < stack.length; j++) {
    const a = stack[j].id,
      b = last.ids[j];
    if (a === b) continue;
    let k = 0;
    while (a[k] === b[k]) k++;
    return (
      /^[0-9]+$/.test(a.slice(k)) &&
      /^[0-9]+$/.test(b.slice(k)) &&
      a.localeCompare(b) > 0
    );
  }
  return false;
}

// A large slot can have thousands of alternatives, revisited with different
// partial builds. Index the rows that can still supply a given number of
// points, including the best legal suffix after each row. A bit represents
// one row in the original order. Intersections can only discard losers.
function createRowScreen(
  { targets, priority, ranking = "stat" }: Draft,
  ranked: ReturnType<typeof rankedGoals>,
  integral: boolean,
) {
  let wordsLeft = 1 << 20; // At most 4 MiB of cached masks and ceilings per solve.
  let previous: Match | undefined;
  let requirements: { mask: number; min: number }[] = [];
  let finalRequirements = requirements;
  function thresholds(last: Match) {
    const tier = ranked?.floors(last.stats, integral);
    const floors =
      ranked?.desired ?? targets.map((n) => (n > 0 ? n : -Infinity));
    if (!ranked && !last.missing && ranking === "stat")
      floors[priority] = Math.max(
        floors[priority],
        Math.min(200, last.stats[priority]),
      );
    const active =
      tier?.active ??
      floors.reduce((m, n, j) => (Number.isFinite(n) ? m | (1 << j) : m), 0);
    requirements = [];
    for (let mask = active; mask; mask = (mask - 1) & active) {
      // Ranked maxima compete even when no positive targets are set.
      // With many legacy targets the scorer already checks every subset.
      if (
        !ranked &&
        subsets[active].length > 3 &&
        mask !== active &&
        subsets[mask].length > 1
      )
        continue;
      let min = tier
        ? -tier.allowed[subsets[tier.mask & mask].length]
        : -last.missing;
      for (const j of subsets[mask]) min += floors[j];
      requirements.push({ mask, min });
    }
    // Large subsets usually reject the most rows when mods compete.
    requirements.sort(
      (a, b) => subsets[b.mask].length - subsets[a.mask].length,
    );
    // On the last slot, test only the total and the individual ranked
    // floors. The scorer will compare each surviving row directly.
    finalRequirements = ranked
      ? requirements.filter(
          ({ mask }) => mask === active || subsets[mask].length === 1,
        )
      : requirements;
    previous = last;
  }
  // undefined means scan normally. null means no row can catch the cutoff.
  return function screen(plan: Plan, last: Match, stats: number[]) {
    if (plan.choices.length < 32 || ++plan.visits < 4) return;
    if (previous !== last) thresholds(last);
    const count = Math.ceil(plan.choices.length / 32);
    const screens = (plan.screens ??= []);
    let candidates: Uint32Array | undefined;
    const finalSlot = !plan.choices[0].next.choices.length;
    let length = count;
    for (const { mask, min } of finalSlot ? finalRequirements : requirements) {
      let need = min;
      for (const i of subsets[mask]) need -= stats[i];
      if (!Number.isSafeInteger(need)) continue;
      if (need > plan.maxPoints[mask]) return null;
      let index = screens[mask];
      if (!index) {
        // A different partial build changes the requirement, but never
        // the most a particular choice and its legal suffix can supply.
        const charge = 2 * plan.choices.length;
        if (wordsLeft < charge) continue;
        wordsLeft -= charge;
        const ceilings = new Float64Array(plan.choices.length);
        for (let k = 0; k < plan.choices.length; k++) {
          const { row, next } = plan.choices[k];
          let high = next.maxPoints[mask];
          for (const j of subsets[mask]) high += row.stats[j];
          ceilings[k] = high;
        }
        index = { ceilings, byNeed: new Map() };
        screens[mask] = index;
      }
      const { byNeed, ceilings } = index;
      let allowed = byNeed.get(need);
      if (!allowed) {
        // Charge a minimum even for short masks to limit map overhead.
        const charge = Math.max(count, 24);
        if (wordsLeft < charge) continue;
        wordsLeft -= charge;
        allowed = new Uint32Array(count);
        for (let k = 0; k < ceilings.length; k++)
          if (ceilings[k] >= need) allowed[k >>> 5] |= 1 << (k & 31);
        byNeed.set(need, allowed);
      }
      if (!candidates) {
        // Children always have a different plan, so this buffer is safe to
        // reuse for the next partial build at the same depth.
        candidates = plan.candidates ??= new Uint32Array(count);
        candidates.set(allowed);
      } else {
        for (let j = 0; j < length; j++) candidates[j] &= allowed[j];
      }
      // Later intersections cannot restore rows already eliminated.
      while (length && !candidates[length - 1]) length--;
      if (!length) return null;
    }
    return candidates;
  };
}

export function solve(request: SolverRequest, budgetMs = 1600): Result {
  const { draft } = request;
  const start = performance.now();
  const result: Result = { matches: [], complete: true, visited: 0 };
  const fail = (error: string) => ({ ...result, error });
  const error = goalError(draft);
  if (error) return fail(error);
  const projection = abilitySearchStatus(request);
  if ("error" in projection) return fail(projection.error);
  const candidates = searchPool(request);
  if (candidates.error) return fail(candidates.error);
  const sets = Object.entries(draft.sets).filter(([, count]) => count > 0);
  const { targets, priority, ranking = "stat" } = draft;
  const ranked = rankedGoals(draft);
  type Cost = Pick<Score, "edits" | "energy">;
  const rank = (a: Cost, b: Cost) =>
    ranking === "edits"
      ? a.edits - b.edits
      : ranking === "energy"
        ? (b.energy ?? -1) - (a.energy ?? -1)
        : 0;

  function preference(stats: number[]) {
    if (ranked) return ranked.preference(stats);
    return (
      Math.min(200, stats[priority]) +
      stats.reduce((s, n, j) => s + Math.min(n, targets[j] / 5) * 2, 0)
    );
  }
  const active = requiredStats(draft).reduce((mask, i) => mask | (1 << i), 0);
  // Equal net changes can be exchanged between items only when both
  // assignments were independently verified by options(). Bound the index
  // to one word. Unindexed variants take the normal exhaustive path.
  const effects = new Map<string, number>();
  function effectOf(stats: number[], energy: number, edits: number) {
    const key = stats.join() + "/" + energy + "/" + edits;
    let bit = effects.get(key);
    if (bit === undefined) {
      if (effects.size >= 32) return 0;
      bit = 1 << effects.size;
      effects.set(key, bit);
    }
    return bit;
  }
  const groups = SLOTS.map((slot) => {
    let size = 0;
    const rows: Choice[] = [];
    for (const candidate of candidates.rows) {
      const { item, id, roll, source, reason } = candidate;
      if (reason || item.slotName !== slot) continue;
      const variants = candidate.roll
        ? [{ stats: candidate.roll.stats, mods: [], free: null }]
        : options(candidate.item, draft.allowMods);
      const setIndex = candidate.roll
        ? -1
        : sets.findIndex(([name]) => name === setName(candidate.item));
      // Keep a levelling piece if it actually improves the requested stats.
      const lowTier = Number(
        ["Basic", "Common", "Uncommon", "Rare"].includes(item.rarity ?? ""),
      );
      // Keep the original slot order for joined-ID ties. The unchanged
      // version strictly beats an edit that only raises unrequested stats
      // (possibly increasing overflow) without freeing any energy.
      size += variants.length;
      const base = variants[0];
      const changes = { offered: 0, seen: 0 };
      for (const { stats, mods, free } of variants) {
        if (
          mods.length &&
          free != null &&
          base.free != null &&
          free <= base.free &&
          stats.every(
            (n, j) =>
              n === base.stats[j] ||
              (!(active & (1 << j)) && n > base.stats[j]),
          )
        )
          continue;
        const effect =
          variants.length > 1 && free != null && base.free != null
            ? effectOf(
                stats.map((value, i) => value - base.stats[i]),
                free - base.free,
                mods.length,
              )
            : 0;
        changes.offered |= effect;
        rows.push({
          id,
          effect,
          variants: changes,
          earlier: 0,
          preference: preference(stats),
          stats,
          mods,
          energy: free,
          setIndex,
          roll,
          lowTier,
          exotic: item.rarity === "Exotic",
          edits: mods.length + Number(draft.selected[slot] !== id),
          moves: Number(source === "vault" || source === "otherGuardian"),
        });
      }
    }
    rows.sort(
      (a, b) =>
        (ranked ? 0 : rank(a, b)) ||
        b.preference - a.preference ||
        Number(!!a.roll) - Number(!!b.roll) ||
        a.lowTier - b.lowTier ||
        a.mods.length - b.mods.length ||
        a.id.localeCompare(b.id),
    );
    for (const row of rows) {
      row.earlier = row.variants.seen;
      row.variants.seen |= row.effect;
    }
    return { slot, rows, size };
  }).sort((a, b) => a.size - b.size);
  const empty = groups.filter((g) => !g.rows.length);
  const incomplete = empty.filter((g) =>
    candidates.rows.some(
      (r) => r.reason === "stats" && r.item.slotName === g.slot,
    ),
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
  const desired = ranked?.desired ?? targets;
  const goals = STATS.flatMap((_, i) => (desired[i] > 0 ? [i] : []));
  const goalTotal = goals.reduce((sum, i) => sum + desired[i], 0);
  const plan = buildPlan(
    groups,
    sets.map(([, n]) => Math.ceil(n)),
    goals,
    active,
  );
  if (!plan) return fail(noCombination);
  const limit = plan.matchLimit;
  const stack: Choice[] = [];
  const stats = projection.offset.slice();
  const matches = result.matches;
  const compareScore = (a: Score, b: Score) =>
    (ranked ? ranked.compare(a.stats, b.stats) : a.missing - b.missing) ||
    rank(a, b) ||
    (ranked
      ? 0
      : Math.min(200, b.stats[priority]) - Math.min(200, a.stats[priority])) ||
    (a.acquisitions ?? 0) - (b.acquisitions ?? 0) ||
    (a.lowTier ?? 0) - (b.lowTier ?? 0) ||
    a.overflow - b.overflow ||
    a.edits - b.edits ||
    a.moves - b.moves ||
    (b.energy ?? 0) - (a.energy ?? 0);
  const score = (m: Match): Score =>
    m.collectionRolls ? { ...m, acquisitions: m.collectionRolls.length } : m;
  const compare = (a: Match, b: Match) =>
    compareScore(score(a), score(b)) ||
    a.ids.join(",").localeCompare(b.ids.join(","));

  // Only use this scratch vector during comparison. Accepted matches take
  // their own copy of the actual stats and preserve the original tiebreakers.
  const bestStats = stats.slice();
  const integral =
    (draft.allowMods || !!ranked) &&
    stats.every(Number.isSafeInteger) &&
    groups.every((g) =>
      g.rows.every((r) => r.stats.every(Number.isSafeInteger)),
    );
  const screen = createRowScreen(draft, ranked, integral);

  function visit(
    left: Plan,
    edits: number,
    moves: number,
    energy: number | null,
    lowTier: number,
    acquisitions: number,
  ) {
    if (
      (result.visited++ & 1023) === 0 &&
      performance.now() - start >= budgetMs
    ) {
      result.complete = false;
      return;
    }
    const last = matches.length === limit ? matches[limit - 1] : null;
    let minNet = -Infinity;
    // If the cutoff has achieved every goal and cannot be beaten on the
    // earlier tiebreakers, a contender must reach them within its edit count.
    if (
      last &&
      (ranked || ranking === "edits") &&
      (ranking === "edits" ||
        (ranking === "stat" &&
          !last.collectionRolls &&
          !last.lowTier &&
          !last.overflow)) &&
      goals.every((i) => last.stats[i] >= desired[i])
    ) {
      const budget = last.edits - edits;
      if (budget < left.minEdits) return;
      minNet = goalTotal - EDIT_WEIGHT * budget;
      for (const i of goals) minNet -= stats[i];
      if (left.maxNet < minNet) return;
    }
    // Once the cutoff meets every target, a stat-ranked build must at least
    // tie its capped priority stat. Check this before scanning other subsets.
    const minPriority =
      !ranked && last && last.missing === 0 && ranking === "stat"
        ? Math.min(200, last.stats[priority])
        : -Infinity;
    if (
      !ranked &&
      stats[priority] + left.maxPoints[1 << priority] < minPriority
    )
      return;
    const leaf = !left.choices.length;
    if (
      last &&
      ranked &&
      !leaf &&
      ranked.cannotCatch(stats, left.maxPoints, last.stats)
    )
      return;
    let missing = 0;
    let overflow = 0;
    let mask = 0;

    for (let j = 0; j < STATS.length; j++) {
      const low = stats[j] + left.minStats[j];
      const high = stats[j] + left.maxPoints[1 << j];
      bestStats[j] = high;
      if (targets[j] > 0) missing += Math.max(0, targets[j] - high);
      if (!ranked && last && missing > last.missing) return;
      overflow += Math.max(0, low - 200);
      if (j !== priority && targets[j] > 0 && targets[j] > low) mask |= 1 << j;
    }
    // Different goals can compete for the same stat socket. Every subset of
    // outstanding goals gives a lower bound on how many points must be missed.
    // Use the largest bound, since adding overlapping deficits double-counts them.
    if (!ranked && last && !leaf) {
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
    if (last) {
      const order = compareScore(
        {
          missing,
          stats: bestStats,
          lowTier,
          acquisitions,
          overflow,
          edits: edits + left.minEdits,
          moves: moves + left.minMoves,
          energy:
            energy == null || left.maxEnergy == null
              ? null
              : Math.max(0, energy + left.maxEnergy),
        },
        score(last),
      );
      if (order > 0 || (order === 0 && losesTie(stack, last))) return;
    }

    if (leaf) {
      const ids = stack.map((r) => r.id);
      const match: Match = {
        ids,
        ...(lowTier ? { lowTier } : {}),
        ...(acquisitions
          ? { collectionRolls: stack.flatMap((r) => (r.roll ? [r.roll] : [])) }
          : {}),
        stats: stats.slice(),
        missing,
        overflow,
        edits,
        moves,
        energy,
        mods: Object.fromEntries(
          stack.filter((r) => r.mods.length).map((r) => [r.id, r.mods]),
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
    const survivors = last ? screen(left, last, stats) : undefined;
    if (survivors === null) return;
    for (let k = 0; k < left.choices.length; k++) {
      if (survivors) {
        const bits = survivors[k >>> 5] & (-1 << (k & 31));
        if (!bits) {
          k |= 31;
          continue;
        }
        // Jump to the first surviving choice without changing tie order.
        k = (k & ~31) + 31 - Math.clz32(bits & -bits);
      }
      if (
        ranked &&
        k % BLOCK === 0 &&
        matches.length === limit &&
        ranked.cannotCatch(
          stats,
          left.blocks[k / BLOCK],
          matches[limit - 1].stats,
        )
      ) {
        k += BLOCK - 1;
        continue;
      }
      const { row, next, net } = left.choices[k];
      if (net < minNet) continue;
      // Only legacy fewest-edits rows are ordered by edit count. A cheaper
      // build can sacrifice priority, and any build can improve a shortfall.
      // Refresh the cutoff after each child, even on the first traversal.
      if (!ranked && ranking === "edits" && matches.length === limit) {
        const cutoff = matches[limit - 1];
        if (!cutoff.missing) {
          const budget = cutoff.edits - edits;
          if (row.edits > budget) break;
          const cost = row.edits + next.minEdits;
          if (cost > budget) continue;
          if (
            cost === budget &&
            stats[priority] +
              row.stats[priority] +
              next.maxPoints[1 << priority] <
              Math.min(200, cutoff.stats[priority])
          )
            continue;
        }
      }
      if (integral && row.effect && canSwapEarlier(stack, row)) continue;
      for (let j = 0; j < STATS.length; j++) stats[j] += row.stats[j];
      stack.push(row);
      visit(
        next,
        edits + row.edits,
        moves + row.moves,
        energy == null || row.energy == null ? null : energy + row.energy,
        lowTier + row.lowTier,
        acquisitions + Number(!!row.roll),
      );
      stack.pop();
      for (let j = 0; j < STATS.length; j++) stats[j] -= row.stats[j];
      if (!result.complete) break;
    }
  }
  visit(plan, 0, 0, 0, 0, 0);
  return result;
}

export function search(req: SolverRequest) {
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
