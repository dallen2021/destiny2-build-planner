import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Undo2 } from "lucide-react";
import {
  abilityCatalog as catalog,
  evaluatePlan,
  abilitySource,
  readEquippedSubclass,
  type AbilityContext,
  type AbilityPlan,
  type ArtifactProgress,
  type GuardianClass,
} from "@/lib/planner/abilities";
import type { ArmorGoals, Draft, Item } from "@/lib/planner/model";
import "./abilities.css";
import {
  artifact,
  elementOf,
  evidenceFor,
  freshPlan,
  plannedTotals,
  whyNoTotals,
  withArtifact,
  type Totals,
} from "./ability-view";
import {
  commit,
  undo,
  untouched,
  type Abilities,
  type AbilityTab,
  type Setup,
} from "./ability-state";
import { Glyph, StatChange, type Board } from "./ability-parts";
import { AbilityPlanner } from "./ability-planner";
import { AbilitySummary } from "./ability-summary";
import { AdviceCard, Problems, topAdvice } from "./build-advice";
import { pointsText } from "./artifact-planner";
import { order } from "@/lib/planner/gear";

// This file is the entry of a separate chunk. It brings the ability catalog,
// so planner.tsx loads it on demand and passes everything it needs.
type Props = {
  classType: number | null;
  // The equipped subclass and the gear come from the same inventory refresh.
  subclass?: Item;
  manifestVersion: string;
  // The artifact as Bungie reported it. Never part of a saved plan.
  progress?: ArtifactProgress;
  gear: Item[];
  mods: Draft["mods"];
  totals: Totals;
  goals: ArmorGoals;
  // Why the draft’s totals and searches can’t count the plan.
  problem?: string;
  state?: Abilities;
  change: (update: (from: Abilities) => Abilities) => void;
  // The open tab of the full screen planner.
  tab: AbilityTab | null;
  open: (tab: AbilityTab) => void;
  close: () => void;
  editGoals: () => void;
  // Leaves the band out on other views.
  band: boolean;
  recheck: ReactNode;
};

export { abilitySource, AbilitySummary };
export const subclassInfo = (hash: number) => catalog.subclasses[hash];

export function Abilities({
  classType,
  subclass: item,
  manifestVersion,
  progress,
  gear,
  mods,
  totals,
  goals,
  problem,
  state = untouched,
  change,
  tab,
  open,
  close,
  editGoals,
  band,
  recheck,
}: Props) {
  const [said, say] = useState("");
  const advice = useRef<HTMLDivElement>(null);
  // On the build page, Undo can go together with the last change.
  useEffect(() => {
    if (said && document.activeElement === document.body)
      advice.current?.focus({ preventScroll: true });
  }, [said, state.past]);
  const equipped = useMemo(() => {
    const plan = item && readEquippedSubclass(item, manifestVersion);
    return plan
      ? withArtifact(progress ? { ...plan, artifact: progress.active } : plan)
      : null;
  }, [item, manifestVersion, progress]);
  const start = useMemo((): Setup | null => {
    if (equipped) return { plan: equipped };
    const known = item && catalog.subclasses[item.itemHash];
    return known && known.classType === classType
      ? {
          plan: {
            ...freshPlan(known.hash),
            ...(progress && { artifact: progress.active }),
          },
        }
      : null;
  }, [equipped, item, classType, progress]);
  const setup = useMemo(
    () =>
      state.setup
        ? { ...state.setup, plan: withArtifact(state.setup.plan) }
        : start,
    [state.setup, start],
  );
  const context = useMemo(
    (): AbilityContext => ({
      characterClass: classType as GuardianClass,
      gear,
      mods,
      equipped: item && { item, manifestVersion },
      artifactPoints: setup?.points,
      artifactProgress: progress,
    }),
    [classType, gear, mods, item, manifestVersion, setup?.points, progress],
  );
  const find = useMemo(() => evidenceFor(context), [context]);
  const evaluation = useMemo(
    () => setup && evaluatePlan(setup.plan, context),
    [setup, context],
  );
  const defaults = useMemo(
    () => (setup ? freshPlan(setup.plan.subclassHash) : null),
    [setup],
  );

  function put(next: Setup, message: string) {
    say(message);
    change((from) => commit(from, next));
  }
  const back = state.past.length
    ? () => {
        say("Last change undone.");
        change(undo);
      }
    : undefined;
  const board: Board | null = setup &&
    evaluation && {
      plan: setup.plan,
      equipped:
        equipped?.subclassHash === setup.plan.subclassHash ? equipped : null,
      start: defaults,
      points: setup.points,
      context,
      evaluation,
      find,
      apply: (plan, message) => put({ ...setup, plan }, message),
      setPoints: (points, typing) => {
        say("");
        change((from) => commit(from, { ...setup, points }, typing));
      },
      undo: back,
    };
  // Coming back to a subclass brings back what was planned for it since the
  // last reset.
  function choose(hash: number) {
    const before = state.setup
      ? state.past
          .slice(state.past.lastIndexOf(null) + 1)
          .reverse()
          .find((s) => s?.plan.subclassHash === hash)?.plan
      : undefined;
    const plan: AbilityPlan =
      before ?? (equipped?.subclassHash === hash ? equipped : freshPlan(hash));
    put(
      {
        points: setup?.points,
        plan: { ...plan, artifact: setup?.plan.artifact ?? plan.artifact },
      },
      catalog.subclasses[hash].name + " planned.",
    );
  }

  const screen = tab && (
    <AbilityPlanner
      board={board}
      classType={classType ?? -1}
      equippedItem={item}
      totals={totals}
      goals={goals}
      recheck={recheck}
      said={said}
      tab={tab}
      setTab={open}
      choose={choose}
      undo={back}
      reset={
        state.setup
          ? () => {
              say(equipped ? "Reset to your equipped setup." : "Plan reset.");
              change((from) => commit(from, null));
            }
          : undefined
      }
      editGoals={editGoals}
      close={close}
    />
  );
  if (!band) return screen;
  const sub = setup && catalog.subclasses[setup.plan.subclassHash];
  if (!board || !evaluation || !sub)
    return (
      <>
        <section className="intel" aria-label="Build advice">
          <div className="intel-empty">
            <h2>Abilities and advice</h2>
            <p className="quiet">
              Your equipped subclass isn’t in this sync. Plan one to get advice.
            </p>
            <button className="ghost" onClick={() => open("subclass")}>
              Plan a subclass
            </button>
          </div>
        </section>
        {screen}
      </>
    );
  const { recommendations: recs, stats } = evaluation;
  const top = topAdvice(recs, 3);
  const count = (status: string) =>
    recs.filter((r) => r.status === status).length;
  const moved = order.filter((i) => stats?.adjustmentDelta?.[i]);
  const unknown = plannedTotals(evaluation, totals).some((n) => n === null);
  const plugs = sub.sockets.flatMap((s) => {
    const plug = catalog.plugs[setup.plan.sockets[s.index]];
    return plug ? [{ ...plug, index: s.index }] : [];
  });
  return (
    <>
      <section
        className="intel"
        aria-label="Abilities and advice"
        data-element={elementOf(sub.hash).toLowerCase()}
      >
        <div className="intel-plan">
          <button
            className="intel-subclass"
            aria-label={"Plan abilities · " + sub.name}
            onClick={() => open("subclass")}
          >
            <Glyph icon={sub.icon} name={sub.name} shape="diamond" />
            <span>
              <small>
                {state.setup
                  ? "Planned abilities"
                  : equipped
                    ? "Equipped abilities"
                    : "Default abilities"}
              </small>
              <strong>{sub.name}</strong>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <ul className="intel-kit" role="list" aria-label="Planned abilities">
            {plugs.map((p) => (
              <li key={p.index} title={p.name} data-role={p.role}>
                <Glyph icon={p.icon} name={p.name} />
                <span className="sr">{p.name}</span>
              </li>
            ))}
          </ul>
          <dl>
            {evaluation.fragments && (
              <div>
                <dt>Fragments</dt>
                <dd>
                  {evaluation.fragments.used} of {evaluation.fragments.capacity}
                </dd>
              </div>
            )}
            {evaluation.artifact && artifact && (
              <div>
                <dt>Artifact</dt>
                <dd>
                  <button
                    className="text-link"
                    onClick={() => open("artifact")}
                  >
                    {pointsText(evaluation.artifact)}
                    <span className="sr"> · Open artifact</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </dd>
              </div>
            )}
          </dl>
          {state.setup && (
            <p className="intel-stats">
              {moved.map((i) => (
                <StatChange
                  key={i}
                  index={i}
                  value={stats!.adjustmentDelta![i]}
                />
              ))}
              <span className="quiet">
                {moved.length
                  ? "From planned fragments. " +
                    (problem ?? "Counted in your totals and armor searches.")
                  : unknown
                    ? whyNoTotals(
                        evaluation,
                        totals,
                        setup.plan,
                        context.equipped,
                      )
                    : "Planned fragments don’t change your stats."}
              </span>
            </p>
          )}
        </div>
        <div
          className="intel-advice"
          ref={advice}
          tabIndex={-1}
          aria-label="Build advice"
          role="group"
        >
          <div className="rule">
            <h2>Build advice</h2>
            {recs.length > 0 && (
              <span className="intel-counts">
                {count("mismatch") > 0 && (
                  <b className="negative">
                    {count("mismatch")}{" "}
                    {count("mismatch") > 1 ? "mismatches" : "mismatch"}
                  </b>
                )}
                <span>{count("planned")} working together</span>
                <span>{count("suggested")} to try</span>
              </span>
            )}
            {back && (
              <button className="text-link" onClick={back}>
                <Undo2 size={15} aria-hidden="true" />
                Undo<span className="sr"> ability change</span>
              </button>
            )}
            <button className="text-link" onClick={() => open("advice")}>
              All advice
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
          <Problems board={board} go={open} />
          {top.length > 0 ? (
            <ul className="advice-list" role="list">
              {top.map((rec) => (
                <AdviceCard
                  key={rec.id}
                  rec={rec}
                  board={board}
                  applied={() => advice.current?.focus({ preventScroll: true })}
                />
              ))}
            </ul>
          ) : (
            !evaluation.issues.length && (
              <p className="quiet">
                No links found between the parts of this build yet.
              </p>
            )
          )}
          {!screen && (
            <span className="sr" role="status">
              {said}
            </span>
          )}
        </div>
      </section>
      {screen}
    </>
  );
}
