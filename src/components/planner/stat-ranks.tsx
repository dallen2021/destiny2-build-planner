import type { KeyboardEvent } from "react";
import { order } from "@/lib/planner/gear";
import { STATS, type ArmorGoals, type Draft } from "@/lib/planner/model";
import { StatIcon } from "./parts";
import { listed } from "./stat-check";

export const LEVELS = [0, 1, 2, 3, 4, 5, 6];
export const places = ["Not ranked", "1st", "2nd", "3rd", "4th", "5th", "6th"];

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
// The stats a search looks at first.
export const rankedOrder = (goals: ArmorGoals) =>
  hasRanks(goals) ? rankTiers(goals).flat() : [goals.priority];
// The same order from the side of one stat. Without ranks, reaching the targets
// comes before the one priority, which can also have a target.
export function goalMeaning(
  goals: ArmorGoals & Pick<Draft, "ranking">,
  i: number,
) {
  const target = goals.targets[i];
  const tier = rankTiers(goals).find((t) => t.some((j) => j === i));
  if (tier) {
    const peers = tier.filter((j) => j !== i).map((j) => STATS[j]);
    return (
      (maximized(goals, i)
        ? "Goes as high as possible, up to 200."
        : "Stops counting at " + target + ".") +
      (peers.length ? " Equal with " + listed(peers) + "." : "")
    );
  }
  if (hasRanks(goals))
    return target
      ? "Counts last. Stops counting at " + target + "."
      : "Not counted.";
  if (goals.priority !== i)
    return target ? "Stops counting at " + target + "." : "Not counted.";
  const raised = (goals.ranking ?? "stat") === "stat";
  if (target >= 200) return "Stops counting at 200.";
  if (target)
    return (
      (goals.targets.some((n, j) => n && j !== i)
        ? "Targets come first."
        : "Reaching " + target + " comes first.") +
      " Points above " +
      target +
      (raised
        ? " still count, up to 200."
        : " only decide between results that tie.")
    );
  return raised
    ? "Goes as high as possible, up to 200" +
        (goals.targets.some(Boolean) ? ", after your targets." : ".")
    : "Only decides between results that tie.";
}

// What each stat adds from 101 to 200. The manifest only describes the first 100.
// https://www.bungie.net/7/en/News/Article/destiny_update_9_0_0_1
// https://www.bungie.net/7/en/News/Article/destiny_update_9_7_0 (class abilities)
export const above100 = [
  "better ammo bricks, and more damage to bosses and Guardians",
  "shields recharge faster and hold more against combatants",
  "an overshield when you use your class ability, and more damage from some of them",
  "more grenade damage",
  "more Super damage",
  "more melee damage",
];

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
  describedBy,
}: {
  index: number;
  value: number;
  onChange: (rank: number) => void;
  describedBy?: string;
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
      aria-describedby={describedBy}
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
