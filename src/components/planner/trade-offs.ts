import { order } from "@/lib/planner/gear";
import {
  SLOTS,
  STATS,
  bonuses,
  type ArmorGoals,
  type Item,
} from "@/lib/planner/model";
import { rankedOrder } from "./stat-ranks";
import { listed } from "./stat-check";

const count = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");

// Active set bonuses. Short tells options apart, full says what the bonus is.
export const activeBonuses = (items: Item[]) =>
  bonuses(items).flatMap((s) =>
    s.perks
      .filter((p) => p.requiredCount <= s.count)
      .map((p) => {
        const short = s.name + " ×" + p.requiredCount;
        return { short, full: short + " · " + p.name };
      }),
  );
// A slot without its details could still count towards a set.
export const bonusesKnown = (items: Item[]) =>
  SLOTS.every((slot) => items.some((i) => i.slotName === slot && i.inspector));

export type Option = {
  exotic?: string;
  stats: number[];
  // Per stat, whether the total is only an estimate.
  estimate: boolean[];
  // Left out when a piece could still change them.
  sets?: string[];
  mods: number;
  fetch: number;
  acquire: number;
  energy: number | null;
};
// What sets each option apart from the others, most meaningful difference first.
// Options that still match after one difference are split by the next.
export function headlines(
  options: Option[],
  goals: ArmorGoals,
  drafted: string[],
): string[][] {
  const said = options.map((): string[] => []);
  const proven = (i: number) => options.every((o) => !o.estimate[i]);
  const stats = [
    ...new Set([
      ...rankedOrder(goals),
      ...order.filter((i) => goals.targets[i] > 0),
      ...order,
    ]),
  ].filter(proven);
  const sets = [
    ...new Set([...drafted, ...options.flatMap((o) => o.sets ?? [])]),
  ];
  const features: ((o: Option) => string)[] = [
    (o) => o.exotic ?? "No Exotic",
    ...stats.map((i) => (o: Option) => o.stats[i] + "\u00a0" + STATS[i]),
    ...sets.map((set) => (o: Option) => {
      const had = drafted.includes(set);
      return !o.sets
        ? "Set bonuses unknown"
        : (o.sets.includes(set)
            ? had
              ? "Keeps "
              : "Adds "
            : had
              ? "Loses "
              : "Without ") + set;
    }),
    (o) => (o.mods ? count(o.mods, "mod change") : "No mod changes"),
    (o) =>
      o.acquire
        ? o.acquire + " to get from Collections"
        : o.fetch
          ? count(o.fetch, "item") + " to fetch"
          : "Nothing to fetch",
    (o) => (o.energy === null ? "Energy unknown" : o.energy + " energy free"),
  ];
  function split(group: number[], from: number) {
    if (group.length < 2) return;
    for (let k = from; k < features.length; k++) {
      const labels = group.map((n) => features[k](options[n]));
      const kinds = [...new Set(labels)];
      if (kinds.length < 2) continue;
      group.forEach((n, at) => said[n].push(labels[at]));
      for (const kind of kinds)
        split(
          group.filter((_, at) => labels[at] === kind),
          k + 1,
        );
      return;
    }
    const same = STATS.every((_, i) => proven(i)) ? "Same" : "Same known";
    for (const n of group) {
      const twins = group.filter((m) => m !== n).map((m) => String(m + 1));
      said[n].push(
        same +
          " stats" +
          // With all of them alike there is nobody else to mean.
          (group.length < options.length ? " as Option " + listed(twins) : "") +
          ", different pieces",
      );
    }
  }
  split(
    options.map((_, n) => n),
    0,
  );
  return said;
}

export type Side = {
  // Undefined when a piece that isn't available could be the Exotic.
  exotic?: string | null;
  stats: number[];
  sets: string[];
  setsKnown: boolean;
};
export type TradeOffs = ReturnType<typeof tradeOffs>;
// What using a result does to the draft. `choices` counts the pins, mods and
// unavailable gear of the draft that would go.
export function tradeOffs(
  from: Side,
  to: Side,
  known: boolean[],
  choices: number,
) {
  const changes = order
    .filter((i) => known[i] && to.stats[i] !== from.stats[i])
    .map((i) => ({ i, by: to.stats[i] - from.stats[i] }))
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
  const down = changes.filter((c) => c.by < 0);
  const up = changes.filter((c) => c.by > 0);
  const lost = to.setsKnown
    ? from.sets.filter((s) => !to.sets.includes(s))
    : [];
  const gained = from.setsKnown
    ? to.sets.filter((s) => !from.sets.includes(s))
    : [];
  const unknown = order.filter((i) => !known[i]);
  const setsKnown = from.setsKnown && to.setsKnown;
  const exoticKnown = from.exotic !== undefined && to.exotic !== undefined;
  const exotic =
    exoticKnown && from.exotic !== to.exotic
      ? { from: from.exotic, to: to.exotic }
      : undefined;
  const proven = !unknown.length && setsKnown && exoticKnown;
  return {
    down,
    up,
    lost,
    gained,
    unknown,
    setsKnown,
    exotic,
    exoticKnown,
    // Stats and bonuses alone.
    keepsNumbers: !unknown.length && setsKnown && !down.length && !lost.length,
    nothingGained: !unknown.length && setsKnown && !up.length && !gained.length,
    losesNothing:
      proven && !down.length && !lost.length && !exotic?.from && !choices,
  };
}
