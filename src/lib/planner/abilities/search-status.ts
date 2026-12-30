import type { CharacterSummary } from "../../destiny/inventory";
import { armorBaseline, armorGoalStatus, plus, STATS } from "../model";
import type { SolverRequest } from "../search";
import { readAbilityDraft } from "./selection";

export type AbilitySource = {
  character: Pick<CharacterSummary, "id" | "classType" | "stats">;
  selection: string;
} & ({ adjustmentDelta: number[] } | { error: string });

// The public request always carries the original offset. Apply the delta
// from scratch for both alternatives, even when the caller previews it first.
export function abilitySearchStatus({
  draft,
  items,
  character,
  cls,
  offset,
  abilitySource: source,
}: SolverRequest):
  | { offset: number[]; adjustmentDelta?: number[] }
  | { error: string } {
  const saved = readAbilityDraft(draft);
  if (saved.status === "none") return { offset };
  if (saved.status === "unreadable")
    return {
      error:
        "The saved ability plan is unreadable. Review it before optimizing.",
    };
  if (
    !source ||
    !character ||
    source.character.id !== character ||
    source.character.classType !== cls ||
    (cls !== 0 && cls !== 1 && cls !== 2)
  )
    return {
      error: "Refresh inventory to verify this Guardian’s equipped subclass.",
    };
  if (source.selection !== JSON.stringify(saved.value))
    return { error: "The ability plan changed. Recheck it before optimizing." };
  if ("error" in source) return { error: source.error };
  const { adjustmentDelta } = source;
  if (
    !Array.isArray(adjustmentDelta) ||
    adjustmentDelta.length !== STATS.length ||
    STATS.some((_, i) => !Number.isSafeInteger(adjustmentDelta[i]))
  )
    return { error: "Refresh inventory to verify the fragment adjustment." };
  const baseline = armorBaseline(source.character, items);
  if (
    !armorGoalStatus(baseline, draft).canOptimize ||
    offset.length !== baseline.offset.length ||
    baseline.offset.some((value, i) => offset[i] !== value)
  )
    return {
      error:
        "Refresh inventory to verify the original character stats before optimizing.",
    };

  return { offset: plus(offset, adjustmentDelta), adjustmentDelta };
}
