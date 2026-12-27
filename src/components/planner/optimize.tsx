import { order } from "@/lib/planner/gear";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, RefreshCw, Sparkles } from "lucide-react";
import {
  searchBlocked,
  type Request,
  type Result,
  type Match,
} from "@/lib/planner/search";
import {
  SLOTS,
  STATS,
  armorGoalStatus,
  armorProjection,
  bonuses,
  deficits,
  modLabel,
  type Draft,
  type Item,
  type armorBaseline,
} from "@/lib/planner/model";
import type { RestorationIssue } from "@/lib/planner/library";
import { reasonNote } from "./build-check";
import {
  armorMods,
  brokenPins,
  pieceChanges,
  replacedIssues,
} from "./draft-changes";
import { Icon, Select, StatIcon } from "./parts";
import {
  comparable,
  shownStat,
  StatReasons,
  unproven,
  whyNoSearch,
  type StatRows,
} from "./stat-check";

function Change({ n }: { n: number }) {
  return (
    <td className={n > 0 ? "positive" : n < 0 ? "negative" : "quiet"}>
      {n ? (n > 0 ? "+" : "−") + Math.abs(n) : "0"}
    </td>
  );
}
// Totals side by side. The change is always the last column against the one before
// it, and the first column is the equipped gear.
export function BuildDiff({
  columns,
  targets,
  rows,
  known,
  children,
}: {
  columns: [string, number[], StatRows?][];
  targets: number[];
  rows: StatRows;
  // Per stat, whether the change can be told.
  known: boolean[];
  children?: ReactNode;
}) {
  const last = columns[columns.length - 1][1];
  const before = columns[columns.length - 2][1];
  const targeted = targets.some(Boolean);
  // Bungie's own total stands for the equipped gear, also when a piece is late.
  const cell = (stats: number[], c: number, i: number) =>
    !c && rows[i].reported !== null
      ? rows[i].reported
      : shownStat(stats[i], columns[c][2] ?? rows, i);
  return (
    <>
      <table className="diff">
        <thead>
          <tr>
            <th scope="col">Stat</th>
            {columns.map(([name]) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
            <th scope="col">Change</th>
            {targeted && <th scope="col">Target</th>}
          </tr>
        </thead>
        <tbody>
          {order.map((i) => (
            <tr
              key={i}
              data-short={
                (!unproven(rows, i) && last[i] < targets[i]) || undefined
              }
            >
              <th scope="row">
                <StatIcon index={i} />
                {STATS[i]}
              </th>
              {columns.map(([name, stats], c) => (
                <td key={name}>
                  {c === columns.length - 1 ? (
                    <b>{cell(stats, c, i)}</b>
                  ) : (
                    cell(stats, c, i)
                  )}
                </td>
              ))}
              {known[i] ? (
                <Change n={last[i] - before[i]} />
              ) : (
                <td className="quiet">
                  <span role="img" aria-label="Change unknown">
                    —
                  </span>
                </td>
              )}
              {targeted && (
                <td className="target">
                  {targets[i] ? (
                    <>
                      {targets[i]}
                      {unproven(rows, i) ? (
                        <span
                          className="gold"
                          role="img"
                          aria-label="Not verified"
                        >
                          ?
                        </span>
                      ) : last[i] >= targets[i] ? (
                        <Check size={13} role="img" aria-label="Met" />
                      ) : (
                        <span className="negative">
                          −{targets[i] - last[i]}
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <StatReasons rows={rows} />
      {children}
    </>
  );
}

export function Goals({
  draft,
  plan,
  current,
  draftRows,
  items,
  baseline,
  recheck,
  onSave,
}: {
  draft: Draft;
  // The draft with the mods that are already in game. Those go as well.
  plan: Draft;
  current: number[];
  draftRows: StatRows;
  items: Item[];
  baseline: ReturnType<typeof armorBaseline>;
  // Asks Bungie again. Left out for the sample.
  recheck: ReactNode;
  onSave: (d: Draft, run: boolean) => void;
}) {
  const [goal, set] = useState(draft);
  const sets = bonuses(items);
  const valid = goal.targets.every(
    (n) => Number.isInteger(n) && n >= 0 && n <= 200,
  );
  const status = armorGoalStatus(baseline, goal);
  // Optimize opens this form when it can't search, so the reason comes first.
  // It never moves while the form is open.
  const [refused] = useState(!status.canOptimize);
  const reason = (
    <div className="stat-reasons" id="no-search" role="status">
      {!status.canOptimize ? (
        <>
          <p className="gold">
            {whyNoSearch(status, baseline.rows)} You can still set targets.
          </p>
          <StatReasons rows={baseline.rows} />
          {recheck}
        </>
      ) : (
        refused && <p className="positive">Ready to optimize.</p>
      )}
    </div>
  );
  const required = Object.values(goal.sets).filter(Boolean).length;
  const [startOpen] = useState(required > 0);
  const modsLost =
    draft.allowMods && !goal.allowMods
      ? Object.values(armorMods(plan)).flat().length
      : 0;
  return (
    <>
      {refused && reason}
      <p className="quiet">
        Minimum points per stat, up to 200. A second benefit starts above 100.
      </p>
      <div className="goal-rows">
        {order.map((i) => {
          const s = STATS[i];
          const value = goal.targets[i];
          const update = (n: number) =>
            set({
              ...goal,
              targets: goal.targets.map((v, j) => (j === i ? n : v)),
            });
          return (
            <div className="goal" key={s}>
              <StatIcon index={i} />
              <span className="goal-name">
                {s}
                <small>Draft {shownStat(current[i], draftRows, i)}</small>
              </span>
              <input
                type="range"
                min={0}
                max={200}
                step={1}
                aria-label={s + " slider"}
                value={value || 0}
                onChange={(e) => update(e.target.valueAsNumber)}
              />
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={200}
                step={1}
                aria-label={s + " minimum"}
                aria-invalid={
                  !(Number.isInteger(value) && value >= 0 && value <= 200)
                }
                value={Number.isNaN(value) ? "" : value}
                onChange={(e) => update(e.target.valueAsNumber)}
              />
            </div>
          );
        })}
      </div>
      {!valid && (
        <p role="alert" className="negative">
          Enter whole numbers from 0 to 200.
        </p>
      )}
      <div className="pref-row">
        <span>After minimums, raise</span>
        <Select
          label="Stat priority"
          value={String(goal.priority)}
          onChange={(n) => set({ ...goal, priority: Number(n) })}
        >
          {order.map((i) => (
            <option key={i} value={i}>
              {STATS[i]}
            </option>
          ))}
        </Select>
      </div>
      <div className="pref-row">
        <span>Rank matches by</span>
        <Select
          label="Rank matches by"
          value={goal.ranking ?? "stat"}
          onChange={(n) => set({ ...goal, ranking: n as Draft["ranking"] })}
        >
          <option value="stat">Highest priority stat</option>
          <option value="edits">Fewest changes</option>
          <option value="energy">Most energy free</option>
        </Select>
      </div>
      {sets.length > 0 && (
        <details className="fold" open={startOpen}>
          <summary>Required sets{required ? " · " + required : ""}</summary>
          {sets.map((s) => (
            <div className="pref-row" key={s.name}>
              <span>
                {s.name} <small>{s.count} owned</small>
              </span>
              <Select
                label={s.name}
                value={String(goal.sets[s.name] ?? 0)}
                onChange={(n) =>
                  set({ ...goal, sets: { ...goal.sets, [s.name]: Number(n) } })
                }
              >
                <option value={0}>Any</option>
                {s.perks.map((p) => (
                  <option key={p.requiredCount} value={p.requiredCount}>
                    {p.requiredCount} pieces
                  </option>
                ))}
              </Select>
            </div>
          ))}
        </details>
      )}
      <label className="check-row">
        <input
          type="checkbox"
          checked={goal.allowMods}
          onChange={(e) => set({ ...goal, allowMods: e.target.checked })}
        />
        <span>
          Allow stat and tuning mod changes
          <small>
            Only confirmed choices within each piece’s energy. Combat mods,
            subclass and upgrades stay fixed.
          </small>
        </span>
      </label>
      {modsLost > 0 && (
        <p className="negative" role="status">
          Turning this off removes {modsLost} armor mod
          {modsLost === 1 ? "" : "s"} from your draft.
        </p>
      )}
      {(goal.pins.length > 0 || goal.excluded.length > 0) && (
        <p className="quiet">
          {goal.pins.length} pinned · {goal.excluded.length} excluded. Change
          these from an armor piece’s details.
        </p>
      )}
      {!refused && reason}
      {status.canOptimize && <StatReasons rows={draftRows} />}
      <div className="buttons">
        <button
          className="ghost"
          disabled={!valid}
          onClick={() => onSave(goal, false)}
        >
          Set targets
        </button>
        <button
          className="primary"
          disabled={!valid || !status.canOptimize}
          aria-describedby={status.canOptimize ? undefined : "no-search"}
          onClick={() => onSave(goal, true)}
        >
          <Sparkles size={16} aria-hidden="true" />
          Optimize
        </button>
      </div>
    </>
  );
}

const activePerks = (items: Item[]) =>
  bonuses(items).flatMap((s) =>
    s.perks
      .filter((p) => p.requiredCount <= s.count)
      .map((p) => s.name + " ×" + p.requiredCount + " · " + p.name),
  );

export function Results({
  request,
  equipped,
  current,
  draft: whole,
  selected,
  verified,
  baseline,
  issues,
  apply,
  edit,
  close,
}: {
  request: Request;
  equipped: number[];
  current: number[];
  // The whole plan. The request only has what could be verified.
  draft: Draft;
  selected: Item[];
  // Only this gear counts for the current set bonuses.
  verified: Item[];
  baseline: ReturnType<typeof armorBaseline>;
  issues: RestorationIssue[];
  apply: (match: Match) => void;
  edit: () => void;
  close: () => void;
}) {
  const [output, setOutput] = useState<{
    withItem: Result;
    without?: Result;
  }>();
  const [error, setError] = useState(false);
  const [omit, setOmit] = useState(false);
  const [choice, choose] = useState(0);
  useEffect(() => {
    const worker = new Worker(
      new URL("../../lib/planner/solver.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = (e) => setOutput(e.data);
    worker.onerror = () => setError(true);
    worker.postMessage(request);
    return () => worker.terminate();
  }, [request]);
  if (error)
    return (
      <>
        <p role="alert">
          The search stopped unexpectedly. Try again in a browser with web
          workers enabled.
        </p>
        <div className="buttons">
          <button className="ghost" onClick={close}>
            Close
          </button>
        </div>
      </>
    );
  if (!output)
    return (
      <div className="searching">
        <p role="status">
          <RefreshCw className="spinning" size={18} aria-hidden="true" />
          Searching armor combinations…
        </p>
        <button className="ghost" onClick={close}>
          Cancel search
        </button>
      </div>
    );
  const { draft, items } = request;
  const result = (omit ? output.without : output.withItem)!;
  const exact = result.matches.filter((m) => !m.missing);
  const matches = exact.length ? exact : result.matches;
  const tried = items.find((i) => i.id === request.tryId);
  const match = matches[Math.min(choice, matches.length - 1)];
  const pieces = (match?.ids ?? [])
    .map((id) => items.find((i) => i.id === id)!)
    .sort((a, b) => SLOTS.indexOf(a.slotName) - SLOTS.indexOf(b.slotName));
  const resultProof = armorProjection(baseline, pieces);
  const draftProof = armorProjection(baseline, verified);
  const now = activePerks(verified),
    then = activePerks(pieces);
  const gained = then.filter((p) => !now.includes(p));
  const lost = now.filter((p) => !then.includes(p));
  const priority = STATS[draft.priority];
  const plan = match
    ? pieces.map((piece) => ({
        piece,
        was: selected.find((s) => s.slotName === piece.slotName),
        ...pieceChanges(whole, match, piece),
      }))
    : [];
  const modsLost = plan.reduce(
    (n, p) => n + p.replaces.length + p.removes.length + p.discards.length,
    0,
  );
  const replaced = match ? replacedIssues(issues, match, items) : [];
  const unpinned = match ? brokenPins(whole, match, items) : [];
  return (
    <>
      {tried && output.without && (
        <div className="options" role="group" aria-label="Compare with a piece">
          {[output.withItem, output.without].map((res, i) => {
            const best = res.matches[0];
            return (
              <button
                key={i}
                aria-pressed={i === Number(omit)}
                onClick={() => {
                  setOmit(!!i);
                  choose(0);
                }}
              >
                <strong>
                  {i ? "Without" : "With"} {tried.name}
                </strong>
                <small>
                  {/* A finished search without a match reports an error as well. */}
                  {searchBlocked(res)
                    ? "Couldn’t search"
                    : !best
                      ? res.complete
                        ? "No combination"
                        : "Unfinished"
                      : best.missing
                        ? best.missing + " points short"
                        : best.stats[draft.priority] + " " + priority}
                </small>
              </button>
            );
          })}
        </div>
      )}
      <div className="result-note">
        <p role="status">
          {result.error ? (
            <span className="negative">{result.error}</span>
          ) : exact.length ? (
            <strong className="positive">
              <Check size={16} aria-hidden="true" /> Targets met
            </strong>
          ) : (
            <strong className="gold">
              No exact match{" "}
              {result.complete ? "for these settings" : "found yet"}.
              {matches.length > 0 ? " Showing the closest." : ""}
            </strong>
          )}
          {/* A search that never ran has no progress or ranking to report. */}
          {!result.error && (
            <small>
              {result.complete
                ? "Every combination checked"
                : "Time limit reached, best found so far"}{" "}
              · Ranked by{" "}
              {draft.ranking === "energy"
                ? "energy free"
                : draft.ranking === "edits"
                  ? "fewest changes"
                  : priority}
            </small>
          )}
        </p>
        <button className="text-link" onClick={edit}>
          Edit targets
        </button>
      </div>
      {matches.length > 1 && (
        <div className="options" role="group" aria-label="Armor combinations">
          {matches.map((m, i) => (
            <button
              key={m.ids.join()}
              aria-pressed={m === match}
              onClick={() => choose(i)}
            >
              <strong>Option {i + 1}</strong>
              <small>
                {m.missing
                  ? m.missing + " short"
                  : m.stats[draft.priority] + " " + priority}{" "}
                ·{" "}
                {
                  m.ids.filter((id) => !selected.some((s) => s.id === id))
                    .length
                }{" "}
                swaps
              </small>
            </button>
          ))}
        </div>
      )}
      {match && (
        <section aria-label="Selected combination">
          <BuildDiff
            columns={[
              ["Equipped", equipped],
              ["Draft", current, draftProof.rows],
              ["Result", match.stats],
            ]}
            targets={draft.targets}
            rows={resultProof.rows}
            known={comparable(verified, pieces)}
          >
            {draftProof.rows.some((r) => r.unverifiedDraftSlots.length) && (
              <StatReasons rows={draftProof.rows} />
            )}
          </BuildDiff>
          {match.missing > 0 && (
            <p className="negative">
              Short: {deficits(match.stats, draft.targets).join(", ")}
            </p>
          )}
          <dl className="facts">
            <div>
              <dt>To retrieve</dt>
              <dd>{match.moves}</dd>
            </div>
            <div>
              <dt>Energy free</dt>
              <dd>{match.energy ?? "Unknown"}</dd>
            </div>
            <div>
              <dt>Over 200</dt>
              <dd>{resultProof.complete ? match.overflow : "Unknown"}</dd>
            </div>
          </dl>
          <div className="rule">
            <h3>Armor</h3>
            <span>Compared with your draft</span>
          </div>
          <ul className="piece-list" role="list">
            {plan.map(({ piece: i, was, ...mods }) => {
              const swap = whole.selected[i.slotName] !== i.id;
              const { inserts, replaces, removes, discards } = mods;
              return (
                <li
                  key={i.id}
                  data-same={
                    (!swap &&
                      !inserts.length &&
                      !replaces.length &&
                      !removes.length) ||
                    undefined
                  }
                >
                  <Icon item={i} small />
                  <div>
                    <strong>{i.name}</strong>
                    <small>
                      {swap
                        ? "Replaces " +
                          (was?.name ??
                            replaced.find((r) => r.slot === i.slotName)?.name ??
                            "an empty slot")
                        : "Already in your draft"}{" "}
                      · <span className="states">{i.location}</span>
                    </small>
                    {inserts.map((mod) => (
                      <small className="ice" key={mod.index}>
                        Insert {modLabel(i, mod)}
                      </small>
                    ))}
                    {replaces.map(({ from, to }) => (
                      <small className="negative" key={from.index}>
                        Changes your draft mod: {modLabel(i, from)} →{" "}
                        {modLabel(i, to)}
                      </small>
                    ))}
                    {removes.map((mod) => (
                      <small className="negative" key={mod.index}>
                        Removes your draft mod: {modLabel(i, mod)}
                      </small>
                    ))}
                    {discards.map((mod) => (
                      <small className="negative" key={mod.index}>
                        Discards your draft mod:{" "}
                        {was
                          ? modLabel(was, mod) + " on " + was.name
                          : "on gear that isn’t available"}
                      </small>
                    ))}
                  </div>
                  {swap && (
                    <ArrowRight size={16} role="img" aria-label="Swap" />
                  )}
                </li>
              );
            })}
          </ul>
          {(gained.length > 0 || lost.length > 0) && (
            <ul className="set-changes" role="list">
              {gained.map((p) => (
                <li key={p} className="positive">
                  Gains {p}
                </li>
              ))}
              {lost.map((p) => (
                <li key={p} className="negative">
                  Loses {p}
                </li>
              ))}
            </ul>
          )}
          {then.length > 0 && !gained.length && !lost.length && (
            <p className="quiet">Set bonuses stay the same.</p>
          )}
          {request.character && !request.character.startsWith("sample-") && (
            <p className="quiet">
              Estimated totals. Verify the active subclass, mods and energy in
              game.
            </p>
          )}
          {(modsLost > 0 || unpinned.length > 0 || replaced.length > 0) && (
            <ul className="set-changes" role="list" aria-label="Draft changes">
              {modsLost > 0 && (
                <li className="negative">
                  Using this changes or removes {modsLost} mod
                  {modsLost === 1 ? "" : "s"} you chose in your draft.
                </li>
              )}
              {replaced.map((i) => (
                <li className="negative" key={i.slot}>
                  Using this replaces {i.name}. {reasonNote[i.reason]}.
                </li>
              ))}
              {unpinned.map((i) => (
                <li className="negative" key={i.id}>
                  Using this unpins {i.name}, which isn’t part of this result.
                </li>
              ))}
            </ul>
          )}
          <div className="buttons sticky">
            <button className="ghost" onClick={close}>
              Cancel
            </button>
            <button className="primary" onClick={() => apply(match)}>
              Use in draft
            </button>
          </div>
        </section>
      )}
    </>
  );
}
