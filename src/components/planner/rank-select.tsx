import { useSyncExternalStore } from "react";
import { STATS, type ArmorGoals } from "@/lib/planner/model";
import { Select } from "./parts";
import { LEVELS, places, rankOf } from "./stat-ranks";

// goals.css and optimize.css stack the form at this width.
const compact = "(max-width: 640px)";
export const useCompact = () =>
  useSyncExternalStore(
    (update) => {
      const media = window.matchMedia?.(compact);
      media?.addEventListener?.("change", update);
      return () => media?.removeEventListener?.("change", update);
    },
    () => !!window.matchMedia?.(compact).matches,
    () => false,
  );

// The same ranks as one native list, where seven small targets don't fit.
export function RankSelect({
  index,
  goals,
  onChange,
  describedBy,
}: {
  index: number;
  goals: ArmorGoals;
  onChange: (rank: number) => void;
  describedBy?: string;
}) {
  const shared = (n: number) =>
    n > 0 && STATS.some((_, i) => i !== index && rankOf(goals, i) === n);
  return (
    <Select
      label={STATS[index] + " rank"}
      describedBy={describedBy}
      value={String(rankOf(goals, index))}
      onChange={(n) => onChange(Number(n))}
    >
      {LEVELS.map((n) => (
        <option key={n} value={n}>
          {places[n]}
          {shared(n) && ", shared"}
        </option>
      ))}
    </Select>
  );
}
