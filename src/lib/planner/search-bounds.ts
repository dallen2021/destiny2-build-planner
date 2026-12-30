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
  peakPairs?: Uint32Array | null;
  candidates?: Uint32Array;
  screens?: Screen[];
  constrained?: Float64Array;
  loss?: Float64Array;
  reachable?: {
    costs: Uint8Array;
    penalty: Uint8Array;
    distances: Uint8Array;
  } | null;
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

  // A ceiling alone cannot tell whether a roll can supply exactly 12 points
  // or must overshoot to 20. For each stat and distance below its ceiling,
  // record the least six-stat total sacrificed to attain that exact value.
  // The row's loss is relative to its own legal child, so these costs add.
  // Leave unusually wide ranges to the ordinary subset screen.
  const span = 128,
    stride = span * STATS.length;
  function reachable(plan: Plan): RowCache["reachable"] {
    if (plan.reachable !== undefined) return plan.reachable;
    const size = stride * (SLACK_LEVELS + 2);
    if (
      wordsLeft < size / 4 ||
      STATS.some((_, i) => plan.maxPoints[1 << i] - plan.minStats[i] >= span)
    )
      return (plan.reachable = null);
    wordsLeft -= size / 4;
    const costs = new Uint8Array(stride).fill(255);
    for (const { row, next } of plan.choices) {
      let cost = plan.maxPoints[ALL] - next.maxPoints[ALL];
      for (const n of row.stats) cost -= n;
      if (cost >= SLACK_LEVELS) continue;
      const child = next.choices.length ? reachable(next) : null;
      if (next.choices.length && !child) return (plan.reachable = null);
      for (let i = 0; i < STATS.length; i++) {
        const high = next.maxPoints[1 << i];
        const offset = plan.maxPoints[1 << i] - row.stats[i] - high;
        const start = i * span;
        if (!child)
          costs[start + offset] = Math.min(costs[start + offset], cost);
        else {
          const end = start + high - next.minStats[i];
          for (let j = start; j <= end; j++)
            costs[j + offset] = Math.min(
              costs[j + offset],
              cost + child.costs[j],
            );
        }
      }
    }
    // For every loss allowance and floor, find the lowest reachable stat
    // at or above the floor. Store its distance from the ceiling, or 255
    // if the legal suffix cannot even meet that floor.
    const distances = new Uint8Array(stride * SLACK_LEVELS);
    for (let d = 0; d < SLACK_LEVELS; d++)
      for (let i = 0; i < stride; i += span) {
        let distance = 255;
        for (let j = i; j < i + span; j++) {
          if (costs[j] <= d) distance = j - i;
          distances[d * stride + j] = distance;
        }
      }
    // At each floor store the least loss plus overshoot. Lowering the
    // floor one point admits a new exact value and adds one to the
    // overshoot of every previously admissible value.
    const penalty = new Uint8Array(stride);
    for (let i = 0; i < stride; i += span) {
      let loss = 255;
      for (let j = i; j < i + span; j++) {
        loss = Math.min(loss + 1, 255, costs[j]);
        penalty[j] = loss;
      }
    }
    return (plan.reachable = { costs, distances, penalty });
  }

  // When the cutoff needs every remaining point, each row must hit its
  // own legal maximum total. A pair of such rows still has to supply all
  // six stats together. Index their sums with a bounded Bloom filter.
  // The signature is additive modulo 2^32, so sum and difference queries
  // use the same bits. Collisions can only keep an extra branch alive.
  const pairBits = 20;
  const words = 1 << (pairBits - 5);
  const bitMask = words * 32 - 1;
  function signature(vector: number[]) {
    let code = 0;
    for (const n of vector) code = (Math.imul(code, 1009) + n) | 0;
    return code;
  }
  function peak(plan: Plan) {
    const keys: number[] = [];
    for (const { row } of plan.choices) {
      let total = 0;
      for (const n of row.stats) total += n;
      if (total === plan.maxPoints[ALL]) keys.push(signature(row.stats));
    }
    return keys;
  }
  // Only build this on the final two slots. Bound both table space and
  // construction work. A missing table leaves ordinary pruning in place.
  function peakPairs(plan: Plan) {
    if (wordsLeft < words) return null;
    const children = new Map<Plan, number[]>();
    const bits = new Uint32Array(words);
    let remaining = 500_000;
    for (const { row, next } of plan.choices) {
      let total = next.maxPoints[ALL];
      for (const n of row.stats) total += n;
      if (total !== plan.maxPoints[ALL]) continue;
      let keys = children.get(next);
      if (!keys) {
        keys = peak(next);
        children.set(next, keys);
      }
      remaining -= keys.length;
      if (remaining < 0) return null;
      const code = signature(row.stats);
      for (const key of keys) {
        const sum = (code + key) | 0;
        const a = sum & bitMask,
          b = sum >>> (32 - pairBits);
        bits[a >>> 5] |= 1 << (a & 31);
        bits[b >>> 5] |= 1 << (b & 31);
      }
    }
    wordsLeft -= words;
    return bits;
  }
  const targetsAtPeak: number[] = [];
  let minTotal: number | undefined;
  const minimum = new Float64Array(STATS.length),
    otherMinimum = new Float64Array(STATS.length);
  function canComplete(plan: Plan, stats: number[], row: number[]) {
    if (minTotal === undefined || plan.reachable === null) return true;
    let total = plan.maxPoints[ALL];
    for (let i = 0; i < STATS.length; i++) total += stats[i] + row[i];
    const slack = total - minTotal;
    if (slack < 0) return false;
    if (slack >= SLACK_LEVELS) return true;
    const index = reachable(plan);
    if (!index) return true;
    // Meeting one floor can force us to lose total points or overshoot
    // that floor. Both leave less room for the other five stats. Charge
    // only the largest unavoidable loss because the same roll can cause
    // several penalties. Never charge the overshoot twice.
    let left = total,
      loss = 0;
    for (let i = 0; i < STATS.length; i++) {
      const high = stats[i] + row[i] + plan.maxPoints[1 << i];
      const gap = high - minimum[i];
      if (gap < 0) return false;
      const capped = Math.min(gap, span - 1);
      const at = i * span + capped;
      const distance = index.distances[slack * stride + at];
      if (distance === 255) return false;
      const low = high - distance;
      const cost = high - capped + index.penalty[at];
      loss = Math.max(loss, cost - low);
      if (cost + otherMinimum[i] > total || loss > slack) return false;
      left -= low;
    }
    left -= loss;
    if (left < 0) return false;
    if (plan.remaining === 2 && slack === 0 && targetsAtPeak.length) {
      if (plan.peakPairs === undefined) plan.peakPairs = peakPairs(plan);
      const bits = plan.peakPairs;
      if (bits) {
        const used = signature(stats) + signature(row);
        for (const target of targetsAtPeak) {
          const sum = (target - used) | 0;
          const a = sum & bitMask,
            b = sum >>> (32 - pairBits);
          if (
            bits[a >>> 5] & (1 << (a & 31)) &&
            bits[b >>> 5] & (1 << (b & 31))
          )
            return true;
        }
        return false;
      }
    }
    return true;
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
    minTotal = undefined;
    targetsAtPeak.length = 0;
    if (ranked && requirements.length === ALL) {
      const total = requirements[0].min;
      minTotal = total;
      for (const { mask, min } of requirements) {
        if (subsets[mask].length === 1) minimum[highestBit[mask]] = min;
        if (subsets[mask].length === STATS.length - 1)
          otherMinimum[highestBit[ALL ^ mask]] = min;
      }
      // With zero slack the final total must be minTotal. Subtract the
      // other five floors to cap each individual stat. If the caps add
      // up to one point too many, exactly one stat must give up a point.
      const caps = STATS.map((_, i) => total - otherMinimum[i]);
      const extra = caps.reduce((a, b) => a + b, 0) - minTotal;
      if (extra === 0) targetsAtPeak.push(signature(caps));
      if (extra === 1)
        for (let i = 0; i < caps.length; i++) {
          caps[i]--;
          targetsAtPeak.push(signature(caps));
          caps[i]++;
        }
    }
    previous = last;
  }
  // undefined means scan normally. null means no row can catch the cutoff.
  function screen(plan: Plan, last: Match, stats: number[]) {
    if (!integral || plan.choices.length < 32 || (!ranked && ++plan.visits < 4))
      return;
    if (previous !== last) thresholds(last);
    const count = Math.ceil(plan.choices.length / 32);
    const screens = (plan.screens ??= []);
    let candidates: Uint32Array | undefined;
    const finalSlot = plan.remaining === 1;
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
    // On the penultimate slot the per-value test on the last slot
    // handles tight budgets cheaply. Test the total, six individual
    // floors and six complements first and skip wider intersections.
    const narrow = full && loss && plan.remaining === 2;
    const end = narrow ? 1 + 2 * STATS.length : tests.length;
    let length = count;
    for (let t = 0; t < end; t++) {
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
  }
  return { screen, canComplete };
}
