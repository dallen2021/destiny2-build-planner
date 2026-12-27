import { checkArtifact } from "./artifact";
import { abilityCatalog } from "./catalog";
import { recommendations } from "./recommendations";
import { checkHeader, checkSockets, previewStats } from "./subclass";
import type { AbilityContext, AbilityPlan, Issue } from "./types";

export function evaluatePlan(plan: AbilityPlan, context: AbilityContext = {}) {
  const error = checkHeader(plan, context.characterClass);
  if (error)
    return {
      issues: [{ code: error }] as Issue[],
      selected: null,
      fragments: null,
      stats: null,
      artifact: null,
      recommendations: [],
    };
  const checked = checkSockets(
    abilityCatalog.subclasses[plan.subclassHash],
    plan.sockets,
  );
  const { artifact, issues: artifactIssues } = checkArtifact(
    plan.artifact,
    context,
  );
  const issues = [...checked.issues, ...artifactIssues];
  const { selected, fragments } = checked;
  return {
    issues,
    selected,
    fragments,
    stats: previewStats(plan, { ...checked, issues }, context.equipped),
    artifact,
    recommendations: issues.length
      ? []
      : recommendations(plan, context, selected, fragments.remaining, artifact),
  };
}
export type Evaluation = ReturnType<typeof evaluatePlan>;
