import { order } from "@/lib/planner/gear";
import {
  SLOTS,
  STATS,
  bonuses,
  type ArmorGoals,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { rankedOrder } from "./stat-ranks";
import { socketGroup } from "./socket-board";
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
// A slot without its details could still count towards a set. One that the draft
// leaves empty can't.
export const bonusesKnown = (items: Item[], chosen?: Draft["selected"]) =>
  SLOTS.every(
    (slot) =>
      (chosen && !chosen[slot]) ||
      items.some((i) => i.slotName === slot && i.inspector),
  );

// Copies of one Exotic can have different perks. Left out when any can't be read.
export type Exotic = { id: string; name: string; perks?: string[] };
export function exoticIn(
  pieces: Pick<Item, "id" | "name" | "rarity" | "sockets">[],
): Exotic | undefined {
  const piece = pieces.find((p) => p.rarity === "Exotic");
  if (!piece) return;
  const perks = piece.sockets.filter(
    (s) => s.isVisible && /^(Intrinsic|Perks)$/.test(socketGroup(s)),
  );
  return {
    id: piece.id,
    name: piece.name,
    perks:
      perks.length && perks.every((s) => s.plugHash > 0)
        ? perks.map((s) => s.name)
        : undefined,
  };
}

// Points over 200 do nothing, and a search ignores them as well.
const useful = (n: number) => Math.min(200, n);

export type Option = {
  exotic?: Omit<Exotic, "id">;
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
// Options that still match after one difference are split by the next. Leave
// `drafted` out when the draft's own set bonuses aren't known.
export function headlines(
  options: Option[],
  goals: ArmorGoals,
  drafted?: string[],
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
    ...new Set([...(drafted ?? []), ...options.flatMap((o) => o.sets ?? [])]),
  ];
  // The second text decides what is alike, where that isn't the label.
  const features: ((o: Option) => [string, unknown?])[] = [
    (o) => [o.exotic?.name ?? "No Exotic"],
    ({ exotic }) => [
      exotic?.perks ? "With " + listed(exotic.perks) : "Perks unknown",
    ],
    ...stats.map((i) => (o: Option): [string, unknown] => [
      o.stats[i] + "\u00a0" + STATS[i],
      useful(o.stats[i]),
    ]),
    ...sets.map((set) => (o: Option): [string] => {
      if (!o.sets) return ["Set bonuses unknown"];
      const has = o.sets.includes(set);
      const verb = !drafted
        ? ["No ", "Has "]
        : drafted.includes(set)
          ? ["Loses ", "Keeps "]
          : ["Without ", "Adds "];
      return [verb[Number(has)] + set];
    }),
    (o) => [o.mods ? count(o.mods, "mod change") : "No mod changes"],
    (o) => [
      o.acquire
        ? o.acquire + " to get from Collections"
        : o.fetch
          ? count(o.fetch, "item") + " to fetch"
          : "Nothing to fetch",
    ],
    (o) => [o.energy === null ? "Energy unknown" : o.energy + " energy free"],
  ];
  function split(group: number[], from: number) {
    if (group.length < 2) return;
    for (let k = from; k < features.length; k++) {
      const labels = group.map((n) => features[k](options[n]));
      const alike = labels.map(([label, key]) => key ?? label);
      const kinds = [...new Set(alike)];
      if (kinds.length < 2) continue;
      group.forEach((n, at) => said[n].push(labels[at][0]));
      for (const kind of kinds)
        split(
          group.filter((_, at) => alike[at] === kind),
          k + 1,
        );
      return;
    }
    const same = STATS.every((_, i) => proven(i)) ? "Same" : "Same known";
    const over = stats.some((i) =>
      group.some((n) => options[n].stats[i] !== options[group[0]].stats[i]),
    );
    for (const n of group) {
      const twins = group.filter((m) => m !== n).map((m) => String(m + 1));
      said[n].push(
        same +
          " stats" +
          (over ? " up to 200" : "") +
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
  exotic?: Exotic | null;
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
  const moved = order.filter((i) => known[i] && to.stats[i] !== from.stats[i]);
  const counts = (i: number) => useful(to.stats[i]) !== useful(from.stats[i]);
  const changes = moved
    .filter(counts)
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
    exoticKnown && from.exotic?.name !== to.exotic?.name
      ? { from: from.exotic?.name, to: to.exotic?.name }
      : undefined;
  // Another copy of the same Exotic.
  const copy =
    from.exotic && to.exotic && !exotic && from.exotic.id !== to.exotic.id
      ? { name: to.exotic.name, from: from.exotic.perks, to: to.exotic.perks }
      : undefined;
  const perksKnown = !copy || !!(copy.from && copy.to);
  const perks =
    copy?.from && copy.to && listed(copy.from) !== listed(copy.to)
      ? { name: copy.name, from: listed(copy.from), to: listed(copy.to) }
      : undefined;
  const proven = !unknown.length && setsKnown && exoticKnown && perksKnown;
  const loses = !!(
    down.length ||
    lost.length ||
    exotic?.from ||
    perks ||
    choices
  );
  return {
    down,
    up,
    // Changes above 200 only.
    over: moved.filter((i) => !counts(i)),
    lost,
    gained,
    unknown,
    setsKnown,
    exotic,
    exoticKnown,
    perks,
    perksKnown,
    loses,
    // Stats and bonuses alone.
    keepsNumbers: !unknown.length && setsKnown && !down.length && !lost.length,
    nothingGained: !unknown.length && setsKnown && !up.length && !gained.length,
    losesNothing: proven && !loses,
  };
}
