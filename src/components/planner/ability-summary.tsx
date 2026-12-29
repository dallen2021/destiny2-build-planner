import type { ReactNode } from "react";
import {
  abilityCatalog as catalog,
  evaluatePlan,
  type AbilityContext,
  type AbilityDraft,
} from "@/lib/planner/abilities";
import { order } from "@/lib/planner/gear";
import { explainIssue } from "./ability-view";
import { Glyph, StatChange } from "./ability-parts";

// The attached plan in the targets form: what a search counts, or why it can't.
export function AbilitySummary({
  value: { plan, artifactPoints, simulateArtifact },
  context,
  delta,
  problem,
  remove,
}: {
  value: AbilityDraft;
  context: AbilityContext;
  delta?: number[];
  problem?: string;
  // Searches go back to the abilities that are equipped.
  remove: ReactNode;
}) {
  const sub = catalog.subclasses[plan.subclassHash];
  const evaluation = evaluatePlan(plan, {
    ...context,
    artifactPoints,
    simulateArtifact,
  });
  const [issue] = evaluation.issues;
  const plugs = (role: "aspect" | "fragment") =>
    sub?.sockets.flatMap((s) => {
      const plug = catalog.plugs[plan.sockets[s.index]];
      return s.role === role && plug ? [plug] : [];
    }) ?? [];
  const list = (name: string, role: "aspect" | "fragment") => (
    <div>
      <dt>{name}</dt>
      <dd>
        {plugs(role).map((p, i) => (
          <span key={i}>
            <Glyph icon={p.icon} name={p.name} />
            {p.name}
          </span>
        ))}
        {!plugs(role).length && "None"}
      </dd>
    </div>
  );
  const moved = order.filter((i) => delta?.[i]);
  return (
    <div className="ability-summary">
      <p>
        {sub && <Glyph icon={sub.icon} name={sub.name} shape="diamond" />}
        <strong>{sub?.name ?? "Unknown subclass"}</strong>
        <small>
          {context.equipped?.item.itemHash === plan.subclassHash
            ? "Planned abilities"
            : "Planned, not equipped"}
        </small>
      </p>
      {simulateArtifact && <p>Artifact simulation · manual budget</p>}
      <dl>
        {list("Aspects", "aspect")}
        {list("Fragments", "fragment")}
      </dl>
      {issue || problem ? (
        <p className="negative" role="status">
          {issue ? explainIssue(issue, plan, evaluation) : problem} Until then,
          armor can’t be optimized with this plan. {remove}
        </p>
      ) : (
        <p className="ability-delta">
          {moved.map((i) => (
            <StatChange key={i} index={i} value={delta![i]} />
          ))}
          <span className="quiet">
            {moved.length
              ? "Fragments you’d add or remove. Counted once in every search."
              : "Its fragments give the same stats as the ones you have equipped."}
          </span>
        </p>
      )}
    </div>
  );
}
