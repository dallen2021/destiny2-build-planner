import { useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import {
  editPlan,
  evaluatePlan,
  suggestFragments,
} from "@/lib/planner/abilities";
import { order } from "@/lib/planner/gear";
import { STATS, type ArmorGoals } from "@/lib/planner/model";
import { Effects, Glyph, type Board } from "./ability-parts";
import { plannedTotals, whyNoTotals, type Totals } from "./ability-view";
import { listed } from "./stat-check";
import { StatIcon } from "./parts";
import { maximized } from "./stat-ranks";

// The button sits in the fragments heading and the result below the slots.
export function useFragmentSuggestions({
  board,
  totals,
  goals,
  editGoals,
}: {
  board: Board;
  totals: Totals;
  goals: ArmorGoals;
  editGoals: () => void;
}) {
  const [shown, show] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const { plan, context, evaluation, find } = board;
  const planned = plannedTotals(evaluation, totals);
  const aim = (i: number) =>
    goals.targets[i] || (maximized(goals, i) ? 200 : 0);
  const aims = order.filter((i) => aim(i) > 0);
  const short = aims.filter((i) => planned[i] !== null && planned[i] < aim(i));
  const known = planned.every((n) => n !== null);
  // The search counts only additions to the current plan, so its totals must
  // already hold the planned fragments. An estimate would mislead it.
  const found =
    shown && known && aims.length
      ? suggestFragments(
          plan,
          { ...goals, totals: planned as number[] },
          context,
        )
      : null;
  const next = found?.edits.reduce(editPlan, plan);
  const left = found ? order.filter((i) => found.gaps[i] > 0) : [];
  function close() {
    show(false);
    opener.current?.focus();
  }
  let body;
  if (!shown) body = null;
  else if (evaluation.issues.length)
    body = <p>Fix the problems in this setup first.</p>;
  else if (!aims.length)
    body = (
      <>
        <p>
          Suggestions close the gap to your armor targets and ranks. You haven’t
          set any yet.
        </p>
        <button className="ghost" onClick={editGoals}>
          Set armor targets
        </button>
      </>
    );
  else if (!known)
    body = <p>{whyNoTotals(evaluation, totals, plan, context.equipped)}</p>;
  else if (!short.length)
    body = (
      <p>
        This setup already meets your {listed(aims.map((i) => STATS[i]))}{" "}
        targets.
      </p>
    );
  else if (!found || !next)
    body = (
      <p>
        {!evaluation.fragments!.capacity
          ? "Choose an aspect first. Aspects give fragment points."
          : evaluation.fragments!.remaining > 0
            ? "No fragment that fits closes your " +
              listed(short.map((i) => STATS[i])) +
              " gap without a drawback or a condition."
            : "Every fragment point is in use. Remove a fragment to make room for a suggestion."}
      </p>
    );
  else
    body = (
      <>
        <ul className="picks" role="list">
          {found.edits.map((e) => {
            const plug = find(e.plugHash!);
            return (
              <li key={e.index}>
                <Glyph {...plug} />
                <strong>{plug.name}</strong>
              </li>
            );
          })}
        </ul>
        <table className="diff">
          <thead>
            <tr>
              <th scope="col">Stat</th>
              <th scope="col">Planned</th>
              <th scope="col">With these</th>
              <th scope="col">Target</th>
            </tr>
          </thead>
          <tbody>
            {order
              .filter((i) => aim(i) > 0 || found.delta[i])
              .map((i) => {
                const after = planned[i]! + found.delta[i];
                return (
                  <tr key={i}>
                    <th scope="row">
                      <StatIcon index={i} />
                      {STATS[i]}
                    </th>
                    <td>{planned[i]}</td>
                    <td>
                      {after}{" "}
                      {found.delta[i] !== 0 && (
                        <span className="positive">+{found.delta[i]}</span>
                      )}
                    </td>
                    <td>
                      {goals.targets[i] ||
                        (maximized(goals, i) ? "Max" : "None")}{" "}
                      {found.gaps[i] > 0 && (
                        <span className="negative">{found.gaps[i]} short</span>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        <p className={left.length ? undefined : "positive"}>
          {left.length
            ? "Still short: " +
              listed(left.map((i) => found.gaps[i] + " " + STATS[i])) +
              "."
            : goals.targets.some(Boolean)
              ? "Meets every target you set."
              : "Raises the stats you ranked."}
        </p>
        <Effects
          board={board}
          edits={found.edits}
          next={next}
          after={evaluatePlan(next, context)}
        />
        <div className="buttons">
          <button className="ghost" onClick={close}>
            Not now
          </button>
          <button
            className="primary"
            onClick={() => {
              board.apply(
                next,
                found.edits.length +
                  (found.edits.length > 1 ? " fragments" : " fragment") +
                  " added to the plan.",
              );
              close();
            }}
          >
            Add {found.edits.length}{" "}
            {found.edits.length > 1 ? "fragments" : "fragment"}
          </button>
        </div>
      </>
    );
  return {
    button: (
      <button
        ref={opener}
        className="text-link"
        aria-expanded={shown}
        onClick={() => show(!shown)}
      >
        <Sparkles size={15} aria-hidden="true" />
        Suggest fragments
      </button>
    ),
    panel: body && (
      <section className="suggest" aria-label="Suggested fragments">
        <div className="suggest-head">
          <h4>Suggested fragments</h4>
          <button
            className="subtle square"
            aria-label="Close suggestions"
            onClick={close}
          >
            <X size={17} />
          </button>
        </div>
        {body}
      </section>
    ),
  };
}
