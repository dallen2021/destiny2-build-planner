import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Undo2 } from "lucide-react";
import {
  abilityCatalog as catalog,
  evaluatePlan,
  abilitySource,
  type AbilityContext,
  type AbilityPlan,
  type ArtifactProgress,
  type GuardianClass,
} from "@/lib/planner/abilities";
import type { ArmorGoals, Draft, Item } from "@/lib/planner/model";
import "./abilities.css";
import {
  artifact,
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
import { observedSubclass } from "@/lib/planner/abilities/subclass";
import { pointsText } from "./artifact-planner";
import { order } from "@/lib/planner/gear";

// This file is the entry of a separate chunk. It brings the ability catalog,
// so planner.tsx loads it on demand and passes everything it needs.
type Kit = {
  classType: number | null;
  // The equipped subclass and the gear come from the same inventory refresh.
  subclass?: Item;
  manifestVersion: string;
  // The artifact as Bungie reported it. Never part of a saved plan.
  progress?: ArtifactProgress;
  lastKnown?: ArtifactProgress;
  syncNote?: string;
  gear: Item[];
  mods: Draft["mods"];
  state?: Abilities;
};
type Props = Kit & {
  totals: Totals;
  goals: ArmorGoals;
  // Why the draft’s totals and searches can’t count the plan.
  problem?: string;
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

// The planned abilities, or the equipped ones until something is planned.
function useSetup({
  classType,
  subclass: item,
  manifestVersion,
  progress,
  gear,
  mods,
  state = untouched,
}: Kit) {
  const observed = useMemo(
    () => item && observedSubclass(item, manifestVersion),
    [item, manifestVersion],
  );
  const equipped = useMemo(() => {
    const plan = observed?.verified && observed.plan;
    return plan
      ? withArtifact(progress ? { ...plan, artifact: progress.active } : plan)
      : null;
  }, [observed, progress]);
  const start = useMemo((): Setup | null => {
    if (equipped) return { plan: equipped };
    const known = item && catalog.subclasses[item.itemHash];
    return known && known.classType === classType
      ? {
          plan: {
            ...(observed && Object.keys(observed.plan.sockets).length
              ? withArtifact(observed.plan)
              : freshPlan(known.hash)),
            ...(progress && { artifact: progress.active }),
          },
        }
      : null;
  }, [equipped, item, classType, progress, observed]);
  const setup = useMemo(() => {
    const draft = state.setup;
    if (!draft) return start;
    // A saved subclass alone has no artifact preference. Never overwrite
    // an explicit artifact, even if its picks were deliberately cleared.
    const useEquipped =
      progress &&
      !draft.plan.artifact &&
      !draft.simulateArtifact &&
      draft.points == null;
    return {
      ...draft,
      plan: useEquipped
        ? { ...draft.plan, artifact: progress.active }
        : withArtifact(draft.plan),
    };
  }, [state.setup, start, progress]);
  const context = useMemo(
    (): AbilityContext => ({
      characterClass: classType as GuardianClass,
      gear,
      mods,
      equipped: item && { item, manifestVersion },
      artifactPoints: setup?.points,
      simulateArtifact: setup?.simulateArtifact,
      artifactProgress: progress,
    }),
    [
      classType,
      gear,
      mods,
      item,
      manifestVersion,
      setup?.points,
      setup?.simulateArtifact,
      progress,
    ],
  );
  const evaluation = useMemo(
    () => setup && evaluatePlan(setup.plan, context),
    [setup, context],
  );
  return { equipped, setup, context, evaluation };
}

// What the subclass holds, inside its tile on the build page.
const groups = [
  ["Super", ["super"]],
  [
    "Abilities",
    [
      "classAbility",
      "movement",
      "melee",
      "grenade",
      "transcendence",
      "transcendenceGrenade",
    ],
  ],
  ["Aspects", ["aspect"]],
  ["Fragments", ["fragment"]],
] as const;
export function SubclassKit(props: Kit) {
  const { equipped, setup, evaluation } = useSetup(props);
  const sub = setup && catalog.subclasses[setup.plan.subclassHash];
  if (!evaluation || !sub) return null;
  const { fragments, artifact: picked } = evaluation;
  return (
    <>
      {!props.state?.setup && !equipped && (
        <span className="kit-note">Unverified ability plan</span>
      )}
      {groups.map(([name, roles]) => {
        const sockets = sub.sockets.filter((s) =>
          (roles as readonly string[]).includes(s.role),
        );
        const plugs = sockets.flatMap(
          (s) => catalog.plugs[setup.plan.sockets[s.index]] ?? [],
        );
        return (
          <span key={name} className="kit-group" data-group={name}>
            <small>
              {name}
              {name === "Fragments" && fragments
                ? " " + fragments.used + " of " + fragments.capacity
                : ""}
              <span className="sr">: </span>
            </small>
            <span>
              {plugs.map((p, i) => (
                <span key={i} title={p.name}>
                  <Glyph icon={p.icon} name={p.name} />
                  <span className="sr">
                    {p.name + (i < plugs.length - 1 ? ", " : ". ")}
                  </span>
                </span>
              ))}
              {!plugs.length && "None"}
            </span>
          </span>
        );
      })}
      {picked && artifact && (
        <span className="kit-group" data-group="Artifact">
          <small>
            Artifact<span className="sr">: </span>
          </small>
          <span>
            {props.lastKnown && !props.state?.setup?.plan.artifact
              ? "Last known · unverified"
              : pointsText(picked)}
          </span>
        </span>
      )}
    </>
  );
}

export function Abilities({
  classType,
  subclass: item,
  manifestVersion,
  progress,
  lastKnown,
  syncNote,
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
  const advice = useRef<HTMLElement>(null);
  // On the build page, Undo can go together with the last change.
  useEffect(() => {
    if (said && document.activeElement === document.body)
      advice.current?.focus({ preventScroll: true });
  }, [said, state.past]);
  const { equipped, setup, context, evaluation } = useSetup({
    classType,
    subclass: item,
    manifestVersion,
    progress,
    gear,
    mods,
    state,
  });
  const find = useMemo(() => evidenceFor(context), [context]);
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
      syncNote,
      lastKnown,
      lastKnownOnly: !!lastKnown && !state.setup?.plan.artifact,
      useCurrent: progress
        ? () =>
            put(
              { plan: { ...setup.plan, artifact: progress.active } },
              "Using synced picks and budget.",
            )
        : undefined,
      apply: (plan, message) => {
        // Also gate edits coming from Advice. Removal must always be possible
        // for a recovered draft that no longer fits its account or template.
        const added = plan.artifact?.perkHashes.some(
          (h) => !setup.plan.artifact?.perkHashes.includes(h),
        );
        if (added) {
          const preview = evaluatePlan(plan, context);
          if (
            preview.artifact?.budget == null ||
            preview.issues.some((i) => /tier|budget|perk|artifact/.test(i.code))
          ) {
            say(
              "Check your artifact budget and available slots before adding that perk.",
            );
            return;
          }
        }
        const cleared =
          !!setup.plan.artifact?.perkHashes.length &&
          plan.artifact?.perkHashes.length === 0;
        put(
          {
            ...setup,
            plan,
            keepEmptyArtifact: cleared || setup.keepEmptyArtifact,
          },
          message,
        );
      },
      simulation: (on) =>
        put(
          {
            ...setup,
            simulateArtifact: on ? true : undefined,
            points: on ? setup.points : undefined,
          },
          on
            ? "Manual artifact simulation."
            : progress
              ? "Using synced artifact points."
              : "Simulation ended. No verified artifact budget.",
        ),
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
        simulateArtifact: setup?.simulateArtifact,
        keepEmptyArtifact: setup?.keepEmptyArtifact,
        plan: {
          ...plan,
          artifact: setup?.plan.artifact ?? progress?.active ?? plan.artifact,
        },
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
  return (
    <>
      <section
        className="intel intel-advice"
        ref={advice}
        tabIndex={-1}
        aria-label="Build advice"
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
          {/* A phone's subclass tile has no room to name the artifact. */}
          {evaluation.artifact && artifact && (
            <button
              className="text-link artifact-link"
              onClick={() => open("artifact")}
            >
              Artifact ·{" "}
              {board?.lastKnownOnly
                ? "Last known · unverified"
                : pointsText(evaluation.artifact)}
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
          <button className="text-link" onClick={() => open("advice")}>
            All advice
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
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
      </section>
      {screen}
    </>
  );
}
