import {
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Link2,
  Triangle,
  Unlink,
} from "lucide-react";
import type {
  AbilityContext,
  AbilityPlan,
  Edit,
  Evaluation,
} from "@/lib/planner/abilities";
import { abilityCatalog as catalog } from "@/lib/planner/abilities";
import { game } from "@/lib/planner/gear";
import type { Item } from "@/lib/planner/model";
import {
  describe,
  difference,
  explainIssue,
  headline,
  socketName,
  subject,
  statIndex,
  type Lookup,
  statText,
} from "./ability-view";
import { GameImage, Icon, StatIcon } from "./parts";

// Everything the tabs share. Edits replace the plan and can be undone.
export type Board = {
  plan: AbilityPlan;
  // The verified in-game setup. Null while it can't be checked.
  equipped: AbilityPlan | null;
  // What unedited slots are compared with when nothing is verified.
  start: AbilityPlan | null;
  points?: number;
  syncNote?: string;
  // Display only. Never passed to evaluatePlan or the optimizer.
  lastKnown?: AbilityContext["artifactProgress"];
  lastKnownOnly?: boolean;
  useCurrent?: () => void;
  context: AbilityContext;
  evaluation: Evaluation;
  find: Lookup;
  apply: (plan: AbilityPlan, said: string) => void;
  // Digits typed after the first one belong to the same change.
  simulation?: (on: boolean) => void;
  setPoints: (points?: number, typing?: "first" | "more") => void;
  undo?: () => void;
};

// Below this the choices open in a sheet over the board. abilities.css matches.
const narrowWidth = "(max-width: 940px)";
export function useNarrow() {
  return useSyncExternalStore(
    (update) => {
      const media = window.matchMedia(narrowWidth);
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    },
    () => window.matchMedia(narrowWidth).matches,
    () => false,
  );
}

// Arrow keys move within a set of choices. Tab goes on to the next control.
export function arrows(selector: string) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[
      e.key
    ];
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(selector),
    );
    const index = items.indexOf(e.target as HTMLElement);
    if (index < 0) return;
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? items.length - 1
          : step
            ? (index + step + items.length) % items.length
            : -1;
    if (next < 0) return;
    e.preventDefault();
    items[next].focus();
  };
}

export function Element({ name }: { name?: string }) {
  if (!name) return null;
  return (
    <span className="element" data-element={name.toLowerCase()}>
      <GameImage path={game.damage[name]?.icon} />
      {name}
    </span>
  );
}
export function Glyph({
  icon,
  name,
  item,
  shape,
}: {
  icon: string | null;
  name: string;
  item?: Item;
  shape?: "diamond" | "round";
}) {
  if (item) return <Icon item={item} small />;
  return (
    <span className="glyph" data-shape={shape}>
      <GameImage
        path={icon}
        fallback={<span aria-hidden="true">{name.slice(0, 2)}</span>}
      />
    </span>
  );
}
export function EvidenceIcons({
  hashes,
  find,
}: {
  hashes: number[];
  find: Lookup;
}) {
  return (
    <ul className="evidence" role="list">
      {hashes.map((hash) => {
        const e = find(hash);
        return (
          <li key={hash} title={e.name + " · " + e.kind}>
            <Glyph {...e} />
            <span>
              <strong>{e.name}</strong>
              <small>{e.kind}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// Points as filled and open pips. The text next to it carries the numbers.
export function Pips({ used, capacity }: { used: number; capacity: number }) {
  return (
    <span className="points-used" aria-hidden="true">
      {Array.from({ length: Math.max(used, capacity) }, (_, i) => (
        <i
          key={i}
          data-used={i < used || undefined}
          data-over={i >= capacity || undefined}
        />
      ))}
    </span>
  );
}

export function StatChange({ index, value }: { index: number; value: number }) {
  return (
    <span className={"stat-change " + (value > 0 ? "positive" : "negative")}>
      <StatIcon index={index} />
      {statText(index, value)}
    </span>
  );
}

function moved(board: Board, edit: Edit) {
  const { plan, find } = board;
  if (edit.kind === "artifact")
    return {
      where: "Artifact",
      from: null,
      to: (edit.selected ? "Pick " : "Remove ") + find(edit.perkHash).name,
    };
  const now = plan.sockets[edit.index];
  return {
    where: socketName(catalog.subclasses[plan.subclassHash], edit.index),
    from: now === undefined ? "Empty" : find(now).name,
    to: edit.plugHash === null ? "Empty" : find(edit.plugHash).name,
  };
}

// What a change would do, before it is made.
export function Effects({
  board,
  edits,
  after,
  next,
  children,
}: {
  board: Board;
  edits: Edit[];
  next: AbilityPlan;
  after: Evaluation;
  children?: ReactNode;
}) {
  const { evaluation: before, find } = board;
  const d = difference(before, after);
  // A pick that goes takes its own advice with it. That says nothing new.
  const gone = edits.flatMap((e) =>
    e.kind === "artifact"
      ? e.selected
        ? []
        : [e.perkHash]
      : (board.plan.sockets[e.index] ?? []),
  );
  const lost = d.lost.filter((r) => !gone.includes(subject(r, board.find)));
  const capacity =
    before.fragments &&
    after.fragments &&
    (before.fragments.capacity !== after.fragments.capacity ||
      before.fragments.used !== after.fragments.used);
  const links = (list: typeof d.synergies) =>
    list.map((r) => headline({ ...r, edit: undefined }, next, find)).join(", ");
  return (
    <div className="effects">
      <ul role="list" className="moves">
        {edits.map((edit, i) => {
          const { where, from, to } = moved(board, edit);
          return (
            <li key={i}>
              <small>{where}</small>
              {from !== null && (
                <>
                  <span>{from}</span>
                  <ArrowRight size={13} aria-label="becomes" />
                </>
              )}
              <strong>{to}</strong>
            </li>
          );
        })}
      </ul>
      {(d.stats.length > 0 || capacity) && (
        <p className="effect-line">
          {d.stats.map((s) => (
            <StatChange key={s.index} index={s.index} value={s.change} />
          ))}
          {capacity && (
            <span>
              Fragment points {before.fragments!.used} of{" "}
              {before.fragments!.capacity}
              <ArrowRight size={13} aria-label="becomes" />
              <b
                className={
                  after.fragments!.remaining < 0 ? "negative" : undefined
                }
              >
                {after.fragments!.used} of {after.fragments!.capacity}
              </b>
            </span>
          )}
        </p>
      )}
      {(["gained", "lost"] as const).map(
        (way) =>
          d.conditional[way].length > 0 && (
            <p className="effect-line quiet" key={way}>
              {way === "gained" ? "Conditional, not in totals:" : "No longer:"}
              {d.conditional[way].map((s) => (
                <span key={s.plugHash + ":" + s.statHash}>
                  {statText(statIndex(s.statHash), s.value)}
                </span>
              ))}
            </p>
          ),
      )}
      {d.problems.map((issue, i) => (
        <p className="effect-line negative" key={i}>
          <CircleAlert size={14} aria-hidden="true" />
          <span>{explainIssue(issue, next, after)}</span>
        </p>
      ))}
      {d.fixed > 0 && !after.issues.length && (
        <p className="effect-line positive">
          <Check size={14} aria-hidden="true" />
          Fixes the problem in this setup.
        </p>
      )}
      {d.conflicts.length > 0 && (
        <p className="effect-line negative">
          <Triangle size={13} aria-hidden="true" />
          <span>New mismatch: {links(d.conflicts)}</span>
        </p>
      )}
      {d.solved.length > 0 && (
        <p className="effect-line positive">
          <Check size={14} aria-hidden="true" />
          <span>Resolves the mismatch with {links(d.solved)}</span>
        </p>
      )}
      {d.synergies.length > 0 && (
        <p className="effect-line positive">
          <Link2 size={14} aria-hidden="true" />
          <span>Works with your build: {links(d.synergies)}</span>
        </p>
      )}
      {lost.length > 0 && (
        <p className="effect-line quiet">
          <Unlink size={14} aria-hidden="true" />
          <span>No longer works: {links(lost)}</span>
        </p>
      )}
      {children}
    </div>
  );
}

export function Prose({ text }: { text?: string | null }) {
  return describe(text)
    .split(/\n+/)
    .map((line, i) => <p key={i}>{line}</p>);
}
