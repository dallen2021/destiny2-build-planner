import { STATS, type ArmorGoals, type Draft } from "./model";

export function goalError({
  priority,
  priorities,
  targets,
  exoticHash,
}: ArmorGoals & Pick<Draft, "exoticHash">) {
  const vector = (values: number[], max: number) =>
    Array.isArray(values) &&
    values.length === STATS.length &&
    STATS.every(
      (_, i) =>
        Number.isInteger(values[i]) && values[i] >= 0 && values[i] <= max,
    );
  if (
    !Number.isInteger(priority) ||
    priority < 0 ||
    priority >= STATS.length ||
    !vector(targets, 200) ||
    (priorities !== undefined && !vector(priorities, STATS.length))
  )
    return "Check the six armor targets and priority ranks.";
  if (
    exoticHash !== undefined &&
    (!Number.isInteger(exoticHash) ||
      exoticHash <= 0 ||
      exoticHash > 0xffffffff)
  )
    return "Check the required Exotic armor.";
}

// Ranked zeroes mean maximize. A positive target stops consuming points once
// reached. Unranked minimums come last. The legacy single-priority comparator
// is still used when no stat has a positive rank.
export function rankedGoals({ priorities, targets }: ArmorGoals) {
  if (!priorities?.some(Boolean)) return;
  const desired = targets.map((n, i) => n || (priorities[i] ? 200 : 0));
  const tiers = [1, 2, 3, 4, 5, 6, 0]
    .map((rank) => {
      const indices = priorities.flatMap((p, i) =>
        p === rank && desired[i] ? [i] : [],
      );
      return { indices, mask: indices.reduce((mask, i) => mask | (1 << i), 0) };
    })
    .filter((t) => t.indices.length);

  // Reuse scratch space in the search hot path. Within a rank, compare
  // largest shortfall first, then the next largest, independent of stat order.
  const lhs: number[] = [],
    rhs: number[] = [];
  function fill(out: number[], indices: number[], stats: number[]) {
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k],
        gap = Math.max(0, desired[i] - stats[i]);
      let pos = k;
      while (pos > 0 && gap > out[pos - 1]) {
        out[pos] = out[pos - 1];
        pos--;
      }
      out[pos] = gap;
    }
  }
  function compare(a: number[], b: number[]) {
    for (const { indices } of tiers) {
      fill(lhs, indices, a);
      fill(rhs, indices, b);
      for (let k = 0; k < indices.length; k++)
        if (lhs[k] !== rhs[k]) return lhs[k] - rhs[k];
    }
    return 0;
  }
  // Necessary (not sufficient) stat floors for matching a ranked cutoff.
  // A better earlier tier can win regardless of the later ones, so stop at
  // the first tier where the current cutoff still has room to improve.
  function floors(cutoff: number[], integral: boolean) {
    let active = 0;
    for (const { indices, mask } of tiers) {
      active |= mask;
      fill(lhs, indices, cutoff);
      if (!lhs[0]) continue;
      // A contender can tie the k worst gaps, or improve the first
      // differing gap and tie all remaining gaps at that smaller value.
      // For fractional inputs keep the conservative worst-gap bound.
      const allowed = [0];
      for (let k = 1; k <= indices.length; k++) {
        let sum = 0,
          largest = 0;
        for (let j = 0; j < k; j++) {
          largest = Math.max(
            largest,
            sum + (k - j) * (lhs[j] - (integral ? 1 : 0)),
          );
          sum += lhs[j];
        }
        allowed.push(Math.max(sum, largest));
      }
      return { active, mask, allowed };
    }
    return { active, mask: 0, allowed: [0] };
  }
  // A single mod cannot be spent on two stats. Check the total points
  // available for each prefix of ranks. Only extend the prefix when no
  // earlier rank can improve on the cutoff. Otherwise a better high rank
  // could win even with a much worse low rank.
  function cannotCatch(
    current: number[],
    maxPoints: number[],
    cutoff: number[],
  ) {
    let prefix = 0,
      need = 0;
    for (const { indices, mask } of tiers) {
      prefix |= mask;
      let worst = 0,
        allowed = 0,
        tierNeed = 0,
        individual = 0;
      for (const i of indices) {
        const gap = Math.max(0, desired[i] - cutoff[i]);
        worst = Math.max(worst, gap);
        allowed += gap;
        const wanted = desired[i] - current[i];
        tierNeed += wanted;
        individual = Math.max(individual, wanted - maxPoints[1 << i]);
      }
      if (individual > worst) return true;
      need += tierNeed;
      const deficit = Math.max(
        need - maxPoints[prefix],
        tierNeed - maxPoints[mask],
      );
      if (deficit > indices.length * worst) return true;
      if (worst > 0 && deficit < indices.length * worst) return false;
      if (deficit > allowed) return true;
      need -= allowed;
    }
    return false;
  }
  function preference(stats: number[]) {
    let score = 0;
    for (const { indices } of tiers) {
      let scoreHere = 0;
      for (const i of indices) scoreHere += Math.min(stats[i], desired[i] / 5);
      score = score * 1000 + scoreHere;
    }
    return score;
  }
  return { desired, compare, cannotCatch, preference, floors };
}
