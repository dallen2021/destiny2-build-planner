import { useId, useRef, useState } from "react";
import { Check, Lightbulb, Link2, ShieldAlert, Triangle } from "lucide-react";
import {
  editPlan,
  evaluatePlan,
  type Recommendation,
} from "@/lib/planner/abilities";
import {
  describe,
  explainIssue,
  headline,
  issueTab,
  subject,
} from "./ability-view";
import type { AbilityTab } from "./ability-state";
import { Effects, EvidenceIcons, type Board } from "./ability-parts";

const groups = [
  {
    status: "mismatch",
    title: "Doesn’t work together",
    note: "A pick in this build needs something the build doesn’t have.",
    mark: "Mismatch",
    Mark: Triangle,
  },
  {
    status: "planned",
    title: "Works together",
    note: "These parts of your build support each other when their conditions are met.",
    mark: "In your build",
    Mark: Link2,
  },
  {
    status: "suggested",
    title: "Could add",
    note: "One change each. They can compete for the same slot or point, so the list updates after every change.",
    mark: "Suggestion",
    Mark: Lightbulb,
  },
] as const;

export function AdviceCard({
  rec,
  board,
  applied,
}: {
  rec: Recommendation;
  board: Board;
  applied?: () => void;
}) {
  const [open, show] = useState(false);
  const id = useId();
  const { plan, context, find } = board;
  const { Mark, mark } = groups.find((g) => g.status === rec.status)!;
  const title = headline(rec, plan, find);
  const next = rec.edit && open ? editPlan(plan, rec.edit) : null;
  return (
    <li className="advice-card" data-status={rec.status}>
      <p className="advice-mark">
        <Mark size={13} aria-hidden="true" />
        {mark}
        {rec.champion && (
          <span>
            <ShieldAlert size={13} aria-hidden="true" />
            Potential {rec.champion} counter
          </span>
        )}
      </p>
      <h4>{title}</h4>
      <p>{describe(rec.reason)}</p>
      <EvidenceIcons hashes={rec.evidence} find={find} />
      {rec.edit && (
        <button
          className="text-link"
          aria-expanded={open}
          aria-controls={id}
          aria-label={(open ? "Hide preview · " : "Preview · ") + title}
          onClick={() => show(!open)}
        >
          {open ? "Hide preview" : "Preview change"}
        </button>
      )}
      <div id={id}>
        {next && rec.edit && (
          <Effects
            board={board}
            edits={[rec.edit]}
            next={next}
            after={evaluatePlan(next, context)}
          >
            <button
              className="primary"
              onClick={() => {
                show(false);
                board.apply(next, title + ": done.");
                applied?.();
              }}
            >
              {title}
            </button>
          </Effects>
        )}
      </div>
    </li>
  );
}

// One of each kind, so ideas aren't pushed out by a long list of synergies.
export function topAdvice(list: Recommendation[], size: number) {
  const of = (status: Recommendation["status"]) =>
    list.filter((r) => r.status === status);
  const bad = of("mismatch").slice(0, size);
  const good = of("planned");
  const ideas = of("suggested");
  const room = size - bad.length;
  const idea = Math.min(
    ideas.length,
    Math.max(room - good.length, Math.floor(room / 2)),
  );
  return [...bad, ...good.slice(0, room - idea), ...ideas.slice(0, idea)];
}

export function Problems({
  board,
  go,
  tab,
}: {
  board: Board;
  tab?: AbilityTab;
  go: (tab: AbilityTab) => void;
}) {
  const { evaluation, plan, undo } = board;
  if (!evaluation.issues.length) return null;
  const places = new Set(evaluation.issues.map(issueTab));
  // A slot that was never filled is a next step, not a mistake.
  const open = evaluation.issues.every((i) => i.code === "missing-choice");
  return (
    <div className="problems" data-open={open || undefined}>
      <ul role="list">
        {evaluation.issues.map((issue, i) => (
          <li key={i}>
            {open ? null : <Triangle size={14} aria-hidden="true" />}
            {explainIssue(issue, plan, evaluation)}
          </li>
        ))}
      </ul>
      <span>
        {undo && !open && (
          <button className="text-link" onClick={undo}>
            Undo last change
          </button>
        )}
        {(["subclass", "artifact"] as const).map(
          (place) =>
            places.has(place) &&
            place !== tab && (
              <button
                key={place}
                className="text-link"
                onClick={() => go(place)}
              >
                Open {place}
              </button>
            ),
        )}
      </span>
    </div>
  );
}

const champions = ["Barrier", "Overload", "Unstoppable"] as const;
export function AdviceTab({
  board,
  go,
}: {
  board: Board;
  go: (tab: AbilityTab) => void;
}) {
  const { evaluation, find } = board;
  const { recommendations: recs, issues, artifact } = evaluation;
  const top = useRef<HTMLDivElement>(null);
  if (issues.length)
    return (
      <div className="advice-tab">
        <p className="hint">Advice returns once this setup is complete.</p>
      </div>
    );
  const budget = artifact?.budget != null;
  return (
    <div className="advice-tab" ref={top} tabIndex={-1} aria-label="Advice">
      <section aria-label="Champion counters">
        <div className="rule">
          <h3>Champion counters</h3>
          <span>From the artifact only</span>
        </div>
        <ul className="champions" role="list">
          {champions.map((type) => {
            const all = recs.filter((r) => r.champion === type);
            const planned = all.filter((r) => r.status === "planned");
            const names = (list: Recommendation[]) =>
              list.map((r) => find(subject(r, find)).name).join(", ");
            return (
              <li key={type} data-covered={planned.length > 0 || undefined}>
                {planned.length ? (
                  <Check size={16} strokeWidth={3} aria-hidden="true" />
                ) : (
                  <ShieldAlert size={16} aria-hidden="true" />
                )}
                <strong>{type}</strong>
                <small>
                  {planned.length
                    ? "Potential counter: " + names(planned)
                    : all.length
                      ? "Could pick " + names(all)
                      : !artifact?.budget
                        ? "Not checked"
                        : !artifact.remaining
                          ? "Not checked, no points left"
                          : artifact.tiers.some((t) => t.shortfall)
                            ? "None for this build in the open tiers"
                            : "No artifact counter found for this build"}
                </small>
              </li>
            );
          })}
        </ul>
        {!budget && (
          <p className="hint">
            Enter your total artifact points to check counters and artifact
            perks.{" "}
            <button className="text-link" onClick={() => go("artifact")}>
              Open artifact
            </button>
          </p>
        )}
      </section>
      {groups.map(({ status, title, note }) => {
        const list = recs.filter((r) => r.status === status);
        if (!list.length) return null;
        return (
          <section key={status} aria-label={title}>
            <div className="rule">
              <h3>{title}</h3>
              <span>{list.length}</span>
            </div>
            <p className="quiet">{note}</p>
            <ul className="advice-list" role="list">
              {list.map((rec) => (
                <AdviceCard
                  key={rec.id}
                  rec={rec}
                  board={board}
                  // The card moves to another group or goes.
                  applied={() => top.current?.focus({ preventScroll: true })}
                />
              ))}
            </ul>
          </section>
        );
      })}
      {!recs.length && <p>No links found between the parts of this build.</p>}
      <p className="quiet">
        Advice comes from a reviewed list of interactions, including three
        Exotic armor pieces. A combination it doesn’t mention can still work.
      </p>
    </div>
  );
}
