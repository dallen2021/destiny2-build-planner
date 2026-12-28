import type { KeyboardEvent } from "react";
import { order } from "@/lib/planner/gear";
import { STATS, type ArmorGoals } from "@/lib/planner/model";
import { StatIcon } from "./parts";
import { listed } from "./stat-check";

const LEVELS = [0, 1, 2, 3, 4, 5, 6];
const places = ["Not ranked", "1st", "2nd", "3rd", "4th", "5th", "6th"];

export const hasRanks = ({ priorities }: Pick<ArmorGoals, "priorities">) =>
  !!priorities?.some(Boolean);
export const rankOf = (goals: Pick<ArmorGoals, "priorities">, i: number) =>
  goals.priorities?.[i] ?? 0;
// A ranked stat without a target goes as high as it can.
export const maximized = (goals: ArmorGoals, i: number) =>
  rankOf(goals, i) > 0 && !goals.targets[i];
export function setRank<T extends ArmorGoals>(
  goals: T,
  index: number,
  rank: number,
): T {
  const priorities = STATS.map((_, i) =>
    i === index ? rank : rankOf(goals, i),
  );
  // Without any rank the build goes back to its one priority.
  return {
    ...goals,
    priorities: priorities.some(Boolean) ? priorities : undefined,
  };
}
// Stats that share a rank, best rank first. Skipped numbers mean nothing.
export const rankTiers = (goals: ArmorGoals) =>
  LEVELS.slice(1)
    .map((rank) => order.filter((i) => rankOf(goals, i) === rank))
    .filter((tier) => tier.length);

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
// "Weapons first, then Health and Grenade equally."
export function goalSentence(goals: ArmorGoals) {
  const name = (i: number) =>
    STATS[i] + (goals.targets[i] ? " to " + goals.targets[i] : "");
  const tiers = rankTiers(goals);
  const rest = order.filter((i) => !rankOf(goals, i) && goals.targets[i] > 0);
  if (!tiers.length)
    return (
      (rest.length ? "Meet your targets, then raise " : "Raise ") +
      STATS[goals.priority] +
      "."
    );
  const said = tiers.map(
    (tier, k) =>
      listed(tier.map(name)) +
      (tier.length > 1
        ? " equally"
        : k || (tiers.length < 2 && !rest.length)
          ? ""
          : " first"),
  );
  if (rest.length) said.push(listed(rest.map(name)) + " last");
  if (said.length === 1 && tiers[0].length === 1)
    said[0] = "only " + said[0] + " counts";
  return capital(said.join(", then ")) + ".";
}
// The best ranked totals of a result, to tell options apart.
export const rankedTotals = (stats: number[], goals: ArmorGoals) =>
  (hasRanks(goals) ? rankTiers(goals).flat() : [goals.priority]).slice(0, 3);

export function RankBadge({ rank }: { rank: number }) {
  return rank > 0 ? (
    <span
      className="rank-badge"
      data-rank={rank}
      role="img"
      aria-label={"Rank " + rank}
      title={"Rank " + rank}
    >
      <b>{rank}</b>
    </span>
  ) : null;
}

export function RankPicker({
  index,
  value,
  onChange,
}: {
  index: number;
  value: number;
  onChange: (rank: number) => void;
}) {
  const stat = STATS[index];
  function key(e: KeyboardEvent<HTMLElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const rank = /^(Delete|Backspace)$/.test(e.key)
      ? 0
      : /^[0-6]$/.test(e.key)
        ? Number(e.key)
        : -1;
    if (rank < 0) return;
    e.preventDefault();
    onChange(rank);
    e.currentTarget.querySelectorAll("input")[rank].focus();
  }
  return (
    <div
      className="ranks"
      role="radiogroup"
      aria-label={stat + " rank"}
      onKeyDown={key}
    >
      {LEVELS.map((n) => (
        <label
          key={n}
          data-rank={n}
          title={stat + (n ? ": rank " + n : ": not ranked")}
        >
          <input
            type="radio"
            name={"rank-" + index}
            aria-label={n ? "Rank " + n : "Not ranked"}
            checked={value === n}
            onChange={() => onChange(n)}
            // Pressing the chosen rank again takes it away.
            onClick={() => n && value === n && onChange(0)}
          />
          <span aria-hidden="true">
            <b>{n || "–"}</b>
          </span>
        </label>
      ))}
    </div>
  );
}
export const RankHeads = () => (
  <span className="rank-heads">
    {places.map((p, i) => (
      <span key={p}>{i ? p : "Off"}</span>
    ))}
  </span>
);

// The order as a row of icons, for places without room for a sentence.
export function RankLine({ goals }: { goals: ArmorGoals }) {
  return (
    <span className="rank-line" aria-hidden="true">
      {rankTiers(goals).map((tier, k) => (
        <span key={k}>
          {tier.map((i) => (
            <StatIcon key={i} index={i} />
          ))}
        </span>
      ))}
    </span>
  );
}
