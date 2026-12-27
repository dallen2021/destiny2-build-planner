import type { ReactNode } from "react";
import { order } from "@/lib/planner/gear";
import { STATS, type Item } from "@/lib/planner/model";
import type { Board } from "./ability-parts";
import {
  plannedTotals,
  signed,
  statIndex,
  statText,
  whyNoTotals,
  type Totals,
} from "./ability-view";
import { StatIcon } from "./parts";
import { StatEvidence } from "./stat-check";

export function AbilityStats({
  board,
  totals,
  equippedItem,
}: {
  board: Board;
  totals: Totals;
  equippedItem?: Item;
}) {
  const { evaluation, plan } = board;
  const { stats } = evaluation;
  const planned = plannedTotals(evaluation, totals);
  const why = whyNoTotals(evaluation, totals, plan, equippedItem);
  return (
    <div className="ability-stats">
      <ul role="list" aria-label="Planned stat totals">
        {order.map((i) => {
          const change = stats?.adjustmentDelta?.[i];
          return (
            <li key={i}>
              <StatIcon index={i} />
              <span>{STATS[i]}</span>
              <b aria-label={planned[i] === null ? "Unknown" : undefined}>
                {planned[i] ?? "–"}
              </b>
              {!!change && (
                <em className={change > 0 ? "positive" : "negative"}>
                  {signed(change)}
                </em>
              )}
            </li>
          );
        })}
      </ul>
      {why && <p className="quiet">{why}</p>}
    </div>
  );
}

export function StatsTab({
  board,
  totals,
  equippedItem,
  recheck,
}: {
  board: Board;
  totals: Totals;
  equippedItem?: Item;
  recheck: ReactNode;
}) {
  const { evaluation, find } = board;
  const { stats } = evaluation;
  const planned = plannedTotals(evaluation, totals);
  const always = stats?.sources.filter((s) => !s.conditional) ?? [];
  const sometimes = stats?.sources.filter((s) => s.conditional) ?? [];
  const list = (sources: typeof always) => (
    <ul className="stat-sources" role="list">
      {sources.map((s) => (
        <li key={s.index + ":" + s.statHash}>
          <span>{find(s.plugHash).name}</span>
          <b
            className={
              s.conditional ? undefined : s.value > 0 ? "positive" : "negative"
            }
          >
            {statText(statIndex(s.statHash), s.value)}
          </b>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="stats-tab">
      <section>
        <div className="rule">
          <h3>Where your current stats come from</h3>
        </div>
        <p className="quiet">
          The difference between your equipped armor and the totals Bungie
          reports. It can come from several sources, not only your subclass.
        </p>
        <StatEvidence rows={totals.rows}>{recheck}</StatEvidence>
      </section>
      <section>
        <div className="rule">
          <h3>Planned totals</h3>
        </div>
        <table className="diff">
          <thead>
            <tr>
              <th scope="col">Stat</th>
              <th scope="col">Draft</th>
              <th scope="col">Fragments</th>
              <th scope="col">Planned</th>
            </tr>
          </thead>
          <tbody>
            {order.map((i) => {
              const change = stats?.adjustmentDelta?.[i];
              return (
                <tr key={i}>
                  <th scope="row">
                    <StatIcon index={i} />
                    {STATS[i]}
                  </th>
                  <td>
                    {totals.rows[i].adjustment === null ||
                    totals.rows[i].unverifiedDraftSlots?.length
                      ? "Unknown"
                      : totals.points[i]}
                  </td>
                  <td
                    className={
                      change
                        ? change > 0
                          ? "positive"
                          : "negative"
                        : undefined
                    }
                  >
                    {change == null
                      ? "Unknown"
                      : change
                        ? signed(change)
                        : "No change"}
                  </td>
                  <td>{planned[i] ?? "Unknown"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="quiet">
          {whyNoTotals(evaluation, totals, board.plan, equippedItem) ||
            "Draft totals already include your equipped fragments, so only the difference to the plan is added."}{" "}
          Armor searches don’t use planned fragments yet.
        </p>
      </section>
      <section>
        <div className="rule">
          <h3>From planned fragments</h3>
        </div>
        {always.length ? (
          list(always)
        ) : (
          <p className="quiet">
            No fragment in this plan always changes a stat.
          </p>
        )}
        {sometimes.length > 0 && (
          <>
            <h4>Only under a condition</h4>
            {list(sometimes)}
            <p className="quiet">
              Totals leave these out. The fragment’s description says when they
              apply.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
