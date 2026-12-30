import type { rankedGoals } from "./goals";
import { STATS, type Draft } from "./model";
import type { Match, Plan } from "./search";

// Six stats give 64 subsets, indexed by a bit per stat. A slot may offer
// either +10 Health or +10 Grenade, but cannot necessarily supply both.
export const subsets = STATS.reduce<number[][]>(
  (all, _, i) => [...all, ...all.map((indices) => [...indices, i])],
  [[]],
);

export const highestBit = subsets.map((_, mask) => 31 - Math.clz32(mask));

const WIDTH = subsets.length;
const ALL = WIDTH - 1;
const LEVELS = 64;
const SLACK_LEVELS = 12;

type Screen = { bits: Uint32Array; levels: number };
export type RowCache = {
  visits: number;
  candidates?: Uint32Array;
  screens?: Screen[];
  constrained?: Float64Array;
  loss?: Float64Array;
};

// Build the nested acceptance masks in one pass over the rows. Level d
// admits choices within d points of the best legal sum for this subset.
// Beyond the last useful or affordable level we simply skip this filter.
function buildScreen(
  plan: Plan,
  mask: number,
  words: number,
  levels: number,
): Screen {
  const bits = new Uint32Array(words * levels);
  let maxDistance = 0;
  for (let k = 0; k < plan.choices.length; k++) {
    const { row, next } = plan.choices[k];
    let high = next.maxPoints[mask];
    for (const i of subsets[mask]) high += row.stats[i];
    const distance = plan.maxPoints[mask] - high;
    maxDistance = Math.max(maxDistance, distance);
    if (distance < levels) bits[distance * words + (k >>> 5)] |= 1 << (k & 31);
  }
  // At the largest distance every row qualifies, so omit that level.
  const used = Math.min(levels, maxDistance);
  for (let i = words; i < used * words; i++) bits[i] |= bits[i - words];
  return {
    bits: used === levels ? bits : bits.slice(0, used * words),
    levels: used,
  };
}

// A large slot can have thousands of alternatives, revisited with different
// partial builds. Index the rows that can still supply a given number of
// points, including the best legal suffix after each row. A bit represents
// one row in the original order. Intersections can only discard losers.
export function createRowScreen(
  { targets, priority, ranking = "stat" }: Draft,
  ranked: ReturnType<typeof rankedGoals>,
  integral: boolean,
) {
  let wordsLeft = 1 << 20; // At most 4 MiB of cached masks and ceilings per solve.
  const sums = new Float64Array(WIDTH);
  const points = new Float64Array(WIDTH);

  // A high total and a high Grenade ceiling can require different pieces.
  // For each suffix, compute the maximum attainable subset sum when at
  // most d points of its best six-stat total can be given up. Spending c
  // on this row leaves at most d-c for its legal child. Small d is where
  // this matters. Larger allowances use the ordinary optimistic ceilings.
  function constrained(plan: Plan): Float64Array | undefined {
    if (plan.constrained) return plan.constrained;
    const size = SLACK_LEVELS * WIDTH;
    if (wordsLeft < 2 * size) return;
    wordsLeft -= 2 * size;
    const high = new Float64Array(size).fill(-Infinity);
    for (const { row, next } of plan.choices) {
      let cost = plan.maxPoints[ALL] - next.maxPoints[ALL];
      for (const n of row.stats) cost -= n;
      if (cost >= SLACK_LEVELS) continue;
      const child = next.choices.length ? constrained(next) : undefined;
      // The child returns before any scratch sums are written.
      const start = cost * WIDTH;
      for (let mask = 1; mask < WIDTH; mask++) {
        const j = highestBit[mask];
        points[mask] = points[mask ^ (1 << j)] + row.stats[j];
        const first = start + mask;
        if (child) {
          for (let i = first; i < size; i += WIDTH)
            high[i] = Math.max(high[i], points[mask] + child[i - start]);
        } else {
          high[first] = Math.max(
            high[first],
            points[mask] + next.maxPoints[mask],
          );
        }
      }
    }
    for (let i = WIDTH; i < size; i++)
      high[i] = Math.max(high[i], high[i - WIDTH]);
    return (plan.constrained = high);
  }

  // The same row index serves every partial build. Every child has at
  // most the parent's entire allowance. Only deduct the loss common to
  // ALL legal children, even when Exotic or set restrictions differ.
  function minimumLoss(plan: Plan) {
    const size = SLACK_LEVELS * WIDTH;
    if (wordsLeft < 2 * size) return;
    wordsLeft -= 2 * size;
    const loss = new Float64Array(size).fill(Infinity);
    for (const next of new Set(plan.choices.map((c) => c.next))) {
      const high = constrained(next);
      if (!high) return;
      for (let i = 0; i < size; i++)
        loss[i] = Math.min(loss[i], next.maxPoints[i & ALL] - high[i]);
    }
    return loss;
  }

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
    // With six goals, try the total and each individual floor first.
    const order = (mask: number) =>
      mask === active
        ? WIDTH
        : subsets[mask].length === 1
          ? STATS.length
          : subsets[mask].length;
    requirements.sort((a, b) => order(b.mask) - order(a.mask));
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
    if (!integral || plan.choices.length < 32 || (!ranked && ++plan.visits < 4))
      return;
    if (previous !== last) thresholds(last);
    const count = Math.ceil(plan.choices.length / 32);
    const screens = (plan.screens ??= []);
    let candidates: Uint32Array | undefined;
    const finalSlot = !plan.choices[0].next.choices.length;
    const tests = finalSlot ? finalRequirements : requirements;
    const full = tests.length === ALL;
    let loss: Float64Array | undefined;
    let at = 0;
    if (full) {
      // Two groups of three stats need only 14 additions to prepare all
      // 63 subset queries. Each query then combines two partial sums.
      for (let i = 0; i < 3; i++) {
        const bit = 1 << i;
        for (let k = 0; k < bit; k++) {
          sums[k + bit] = sums[k] + stats[i];
          sums[(k + bit) << 3] = sums[k << 3] + stats[i + 3];
        }
      }
      const slack = plan.maxPoints[ALL] + sums[7] + sums[56] - tests[0].min;
      if (slack < 0) return null;
      if (slack < SLACK_LEVELS) {
        loss = plan.loss ??= minimumLoss(plan);
        at = slack * WIDTH;
      }
    }
    let length = count;
    for (let t = 0; t < tests.length; t++) {
      const { mask, min } = tests[t];
      let need = min;
      if (full) need -= sums[mask & 7] + sums[mask & 56];
      else for (const i of subsets[mask]) need -= stats[i];
      if (loss) {
        if (plan.constrained && plan.constrained[at + mask] < need) return null;
        need += loss[at + mask];
      }
      const gap = plan.maxPoints[mask] - need;
      if (gap < 0) return null;
      if (gap >= LEVELS) continue;
      let index = screens[mask];
      if (!index) {
        const levels = Math.min(LEVELS, Math.floor(wordsLeft / count));
        if (!levels) continue;
        index = screens[mask] = buildScreen(plan, mask, count, levels);
        wordsLeft -= index.bits.length;
      }
      if (gap >= index.levels) continue;
      const from = gap * count;
      const allowed = index.bits;
      if (!candidates) {
        // Children always have a different plan, so this buffer is safe to
        // reuse for the next partial build at the same depth.
        candidates = plan.candidates ??= new Uint32Array(count);
        for (let j = 0; j < count; j++) candidates[j] = allowed[from + j];
      } else {
        for (let j = 0; j < length; j++) candidates[j] &= allowed[from + j];
      }
      // Later intersections cannot restore rows already eliminated.
      while (length && !candidates[length - 1]) length--;
      if (!length) return null;
    }
    return candidates;
  };
}
