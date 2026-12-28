import { order } from "@/lib/planner/gear";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { armorPool, resolveArmorMatch } from "@/lib/planner/armor-pool";
import { abilitySearchStatus } from "@/lib/planner/abilities/search-status";
import {
  searchBlocked,
  type Request,
  type Result,
  type Match,
} from "@/lib/planner/search";
import {
  STATS,
  armorGoalStatus,
  armorProjection,
  bonuses,
  deficits,
  modLabel,
  requiredStats,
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
import { ExoticPicker, Face } from "./exotic-picker";
import { Icon, Select, StatIcon } from "./parts";
import { PoolView } from "./pool-view";
import {
  comparable,
  listed,
  shownStat,
  StatReasons,
  unproven,
  whyNoSearch,
  type StatRows,
} from "./stat-check";
import {
  goalSentence,
  hasRanks,
  maximized,
  RankBadge,
  rankedTotals,
  RankHeads,
  RankPicker,
  rankOf,
  setRank,
} from "./stat-ranks";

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
  priorities,
  rows,
  known,
  children,
}: {
  columns: [string, number[], StatRows?][];
  targets: number[];
  priorities?: number[];
  rows: StatRows;
  // Per stat, whether the change can be told.
  known: boolean[];
  children?: ReactNode;
}) {
  const last = columns[columns.length - 1][1];
  const before = columns[columns.length - 2][1];
  const goals = { targets, priorities, priority: 0 };
  const targeted = targets.some(Boolean) || hasRanks(goals);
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
                <RankBadge rank={rankOf(goals, i)} />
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
                  ) : maximized(goals, i) ? (
                    <>
                      Max
                      {!unproven(rows, i) && last[i] >= 200 && (
                        <Check size={13} role="img" aria-label="Met" />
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

export type FormView = { scroll: number; folds: boolean[] };
const foldsIn = (dialog: Element) =>
  Array.from(dialog.querySelectorAll("details"));

export function Goals({
  draft,
  start = draft,
  view,
  plan,
  current,
  draftRows,
  items,
  baseline,
  recheck,
  ask,
  identify,
  partial,
  abilities,
  editAbilities,
  collections,
  onSave,
}: {
  draft: Draft;
  // Edits that were left open to look at the abilities.
  start?: Draft;
  // How the form looked then. The abilities button had the focus.
  view?: FormView;
  // The draft with the mods that are already in game. Those go as well.
  plan: Draft;
  current: number[];
  draftRows: StatRows;
  items: Item[];
  baseline: ReturnType<typeof armorBaseline>;
  // Asks Bungie again. Left out for the sample.
  recheck: ReactNode;
  // The search these goals would run.
  ask: (d: Draft) => Request;
  identify: (i: Item) => string;
  partial: boolean;
  // The planned abilities, and why a search can't count them.
  abilities: { view: ReactNode; problem?: string };
  editAbilities: (d: Draft, view: FormView) => void;
  collections: ReactNode;
  onSave: (d: Draft, run: boolean) => void;
}) {
  const [goal, set] = useState(start);
  const toAbilities = useRef<HTMLButtonElement>(null);
  const [resumed] = useState(view);
  useEffect(() => {
    const button = toAbilities.current;
    if (!resumed || !button) return;
    button.focus({ preventScroll: true });
    const dialog = button.closest("dialog");
    if (dialog) {
      foldsIn(dialog).forEach((f, i) => (f.open = !!resumed.folds[i]));
      dialog.scrollTop = resumed.scroll;
    }
    // The form can be shorter now, when something in it has changed.
    button.scrollIntoView?.({ block: "nearest" });
  }, [resumed]);
  const sets = bonuses(items);
  const valid = goal.targets.every(
    (n) => Number.isInteger(n) && n >= 0 && n <= 200,
  );
  const ranked = hasRanks(goal);
  const status = armorGoalStatus(baseline, goal);
  const { problem } = abilities;
  const ready = status.canOptimize && !problem;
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
        refused && !problem && <p className="positive">Ready to optimize.</p>
      )}
    </div>
  );
  const required = Object.values(goal.sets).filter(Boolean).length;
  const [startOpen] = useState(required > 0);
  const modsLost =
    draft.allowMods && !goal.allowMods
      ? Object.values(armorMods(plan)).flat().length
      : 0;
  // The pool only depends on which stats matter, not on how much of each.
  const needs = requiredStats(goal).join();
  const search = useMemo(
    () => ask({ ...plan, exoticHash: goal.exoticHash, ...goalsFor(needs) }),
    [ask, plan, goal.exoticHash, needs],
  );
  const pool = useMemo(() => armorPool(search), [search]);
  return (
    <>
      {refused && reason}
      <p className="quiet">
        Minimum points per stat, up to 200. A second benefit starts above 100.
        Rank the stats you care about: 1 comes first, and stats can share a
        rank.
      </p>
      <div className="goal-table">
        <div className="goal goal-head" aria-hidden="true">
          <span />
          <span>Stat</span>
          <span />
          <span>Target</span>
          <RankHeads />
        </div>
        {order.map((i) => {
          const s = STATS[i];
          const value = goal.targets[i];
          const rank = rankOf(goal, i);
          const update = (n: number) =>
            set({
              ...goal,
              targets: goal.targets.map((v, j) => (j === i ? n : v)),
            });
          return (
            <div className="goal" key={s} data-ranked={rank || undefined}>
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
              <span className="goal-target">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={200}
                  step={1}
                  placeholder={rank ? "Maximize" : "None"}
                  aria-label={s + " minimum"}
                  data-max={maximized(goal, i) || undefined}
                  aria-invalid={
                    !(Number.isInteger(value) && value >= 0 && value <= 200)
                  }
                  value={value || ""}
                  // An empty field is no target. Anything unreadable is an error.
                  onChange={({ target }) =>
                    update(
                      target.value || target.validity.badInput
                        ? target.valueAsNumber
                        : 0,
                    )
                  }
                />
              </span>
              <RankPicker
                index={i}
                value={rank}
                onChange={(n) => set((now) => setRank(now, i, n))}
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
      <div className="goal-order" data-ranked={ranked || undefined}>
        <p role="status">
          <strong>
            {valid ? goalSentence(goal) : "Fix the targets first."}
          </strong>
          <small>
            {ranked
              ? "A target stops counting once it’s met. Ranked stats without one go as high as possible."
              : "No ranks yet, so one stat is raised after your targets."}
          </small>
        </p>
        {ranked && (
          <button
            type="button"
            className="text-link"
            onClick={() => set({ ...goal, priorities: undefined })}
          >
            Clear ranks
          </button>
        )}
      </div>
      {!ranked && (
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
      )}
      <div className="pref-row">
        <span>{ranked ? "If results tie, prefer" : "Rank matches by"}</span>
        <Select
          label={ranked ? "If results tie, prefer" : "Rank matches by"}
          value={goal.ranking ?? "stat"}
          onChange={(n) => set({ ...goal, ranking: n as Draft["ranking"] })}
        >
          <option value="stat">
            {ranked ? "No preference" : "Highest priority stat"}
          </option>
          <option value="edits">Fewest changes</option>
          <option value="energy">Most energy free</option>
        </Select>
      </div>
      <ExoticPicker
        exotics={pool.exotics}
        value={goal.exoticHash}
        onChange={(exoticHash) => set({ ...goal, exoticHash })}
      />
      <section className="goal-abilities" aria-label="Abilities">
        <div className="rule">
          <h3>Abilities</h3>
          <button
            type="button"
            className="text-link"
            ref={toAbilities}
            onClick={(e) => {
              const dialog = e.currentTarget.closest("dialog")!;
              editAbilities(goal, {
                scroll: dialog.scrollTop,
                folds: foldsIn(dialog).map((f) => f.open),
              });
            }}
          >
            {abilities.view ? "Edit abilities" : "Plan abilities"}
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
        {abilities.view ?? (
          <p className="quiet">
            Searches use the fragments you have equipped. Plan others to count
            their stats instead.
          </p>
        )}
      </section>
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
      <PoolView pool={pool} identify={identify} partial={partial} />
      {pool.error && (
        <p className="negative" role="status">
          {pool.error}
        </p>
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
            Only confirmed choices within each piece’s energy. Combat mods and
            upgrades stay fixed.
          </small>
        </span>
      </label>
      {modsLost > 0 && (
        <p className="negative" role="status">
          Turning this off removes {modsLost} armor mod
          {modsLost === 1 ? "" : "s"} from your draft.
        </p>
      )}
      {collections}
      {(goal.pins.length > 0 || goal.excluded.length > 0) && (
        <p className="quiet">
          {goal.pins.length} pinned · {goal.excluded.length} excluded. Change
          these from an armor piece’s details.
        </p>
      )}
      {!refused && reason}
      {status.canOptimize && <StatReasons rows={draftRows} />}
      <div className="buttons sticky">
        {problem && (
          <p className="negative" id="no-abilities">
            Your planned abilities can’t be counted yet. See Abilities.
          </p>
        )}
        <button
          className="ghost"
          disabled={!valid}
          onClick={() => onSave(goal, false)}
        >
          Set targets
        </button>
        <button
          className="primary"
          disabled={!valid || !ready}
          aria-describedby={
            !status.canOptimize
              ? "no-search"
              : problem
                ? "no-abilities"
                : undefined
          }
          onClick={() => onSave(goal, true)}
        >
          <Sparkles size={16} aria-hidden="true" />
          Optimize
        </button>
      </div>
    </>
  );
}
// Goals that need the same readings, so a slider doesn't rebuild the pool.
const goalsFor = (needs: string) => {
  const stats = needs.split(",").map(Number);
  return {
    targets: STATS.map((_, i) => Number(stats.includes(i))),
    priority: stats[0],
    priorities: undefined,
  };
};

const activePerks = (items: Item[]) =>
  bonuses(items).flatMap((s) =>
    s.perks
      .filter((p) => p.requiredCount <= s.count)
      .map((p) => s.name + " ×" + p.requiredCount + " · " + p.name),
  );

function SearchedPool({
  request,
  ...props
}: { request: Request } & Omit<Parameters<typeof PoolView>[0], "pool">) {
  const pool = useMemo(() => armorPool(request), [request]);
  return <PoolView pool={pool} {...props} />;
}

export function Results({
  request,
  equipped,
  current,
  draft: whole,
  selected,
  verified,
  baseline,
  issues,
  identify,
  partial,
  again,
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
  identify: (i: Item) => string;
  partial: boolean;
  // Runs the same search on the inventory as it is now.
  again: () => void;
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
  const ranked = hasRanks(draft);
  const result = (omit ? output.without : output.withItem)!;
  const exact = result.matches.filter((m) => !m.missing);
  // Ranks can put a set that misses a lower target first. Keep their order.
  const matches = ranked || !exact.length ? result.matches : exact;
  const tried = items.find((i) => i.id === request.tryId);
  const match = matches[Math.min(choice, matches.length - 1)];
  const resolved = match && resolveArmorMatch(request, match, baseline);
  const pieces = resolved?.owned ?? [];
  const previews = resolved?.chosen.flatMap((c) => (c.roll ? [c.roll] : []));
  const acquire = previews ?? [];
  const resultProof = resolved?.projection;
  const draftProof = armorProjection(baseline, verified);
  const now = activePerks(verified),
    then = activePerks(pieces);
  const gained = then.filter((p) => !now.includes(p));
  // A Collections piece could still keep a set together.
  const lost = acquire.length ? [] : now.filter((p) => !then.includes(p));
  const priority = STATS[draft.priority];
  const abilities = abilitySearchStatus(request);
  const delta = "error" in abilities ? undefined : abilities.adjustmentDelta;
  const moved = order.filter((i) => delta?.[i]);
  // What tells options apart: the ranked stats, or the one priority.
  const outcome = (m: Match) =>
    ranked
      ? rankedTotals(m.stats, draft)
          .map((i) => m.stats[i] + "\u00a0" + STATS[i])
          .join(" · ")
      : m.missing
        ? m.missing + " short"
        : m.stats[draft.priority] + " " + priority;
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
  const shown = !!(resolved && resultProof);
  const searched = !searchBlocked(result) && (
    <SearchedPool request={request} identify={identify} partial={partial} />
  );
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
                      : best.missing && !ranked
                        ? best.missing + " points short"
                        : outcome(best)}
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
          ) : ranked && match ? (
            <strong className={result.complete ? "positive" : "gold"}>
              {result.complete && <Check size={16} aria-hidden="true" />}{" "}
              {result.complete
                ? "Best sets for your ranks"
                : "Best sets found so far"}
              {match.missing
                ? ""
                : draft.targets.some(Boolean)
                  ? ". Targets met"
                  : ""}
            </strong>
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
              ·{" "}
              {ranked
                ? goalSentence(draft)
                : "Ranked by " +
                  (draft.ranking === "energy"
                    ? "energy free"
                    : draft.ranking === "edits"
                      ? "fewest changes"
                      : priority)}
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
              <small>{outcome(m)}</small>
              <small>
                {
                  m.ids.filter((id) => !selected.some((s) => s.id === id))
                    .length
                }
                {"\u00a0"}swaps
                {m.collectionRolls && " · Preview"}
              </small>
            </button>
          ))}
        </div>
      )}
      {match && !shown && (
        <div className="recheck" role="alert">
          <p>This result no longer matches your gear, so it can’t be shown.</p>
          <button className="primary" onClick={again}>
            Search again
          </button>
        </div>
      )}
      {match && resolved && resultProof && (
        <section aria-label="Selected combination">
          {acquire.length > 0 && (
            <div className="preview-note" id="collections-preview">
              <strong>Collections preview, not a set you own yet</strong>
              <p>
                Get {listed(acquire.map((r) => r.name))} in game, refresh, then
                search again with owned armor.
              </p>
            </div>
          )}
          <BuildDiff
            columns={[
              ["Equipped", equipped],
              ["Draft", current, draftProof.rows],
              ["Result", match.stats],
            ]}
            targets={draft.targets}
            priorities={draft.priorities}
            rows={resultProof.rows}
            known={
              acquire.length
                ? draftProof.rows.map(
                    (row, i) =>
                      !unproven(draftProof.rows, i) &&
                      !unproven(resultProof.rows, i) &&
                      row.armor !== null,
                  )
                : comparable(verified, pieces)
            }
          >
            {draftProof.rows.some((r) => r.unverifiedDraftSlots.length) && (
              <StatReasons rows={draftProof.rows} />
            )}
          </BuildDiff>
          {match.missing > 0 && (
            <p className="negative">
              Short: {deficits(match.stats, draft.targets).join(", ")}
              {ranked &&
                ". No legal set does better for your ranks" +
                  (result.complete ? "." : " so far.")}
            </p>
          )}
          {moved.length > 0 && (
            <p className="quiet">
              Draft and Result count your planned fragments:{" "}
              {moved
                .map(
                  (i) =>
                    (delta![i] > 0 ? "+" : "−") +
                    Math.abs(delta![i]) +
                    " " +
                    STATS[i],
                )
                .join(", ")}
              .
            </p>
          )}
          <dl className="facts">
            <div>
              <dt>To retrieve</dt>
              <dd>
                {match.moves}
                {acquire.length > 0 && " + " + acquire.length + " to get"}
              </dd>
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
            {acquire.map((roll) => (
              <li key={roll.itemHash} data-preview>
                <Face icon={roll.icon} rarity={roll.rarity} />
                <div>
                  <strong>{roll.name}</strong>
                  <small className="gold">
                    {roll.slotName} · Get it from Collections in game
                  </small>
                  <small>Mods, energy and set bonus aren’t known yet</small>
                </div>
              </li>
            ))}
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
          {acquire.length > 0 && (
            <p className="quiet">
              Bungie doesn’t say which set a Collections piece belongs to, so
              the bonuses can differ once you have it.
            </p>
          )}
          {!acquire.length &&
            then.length > 0 &&
            !gained.length &&
            !lost.length && <p className="quiet">Set bonuses stay the same.</p>}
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
          {searched}
          <div className="buttons sticky">
            <button className="ghost" onClick={close}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={resolved.requiresAcquisition}
              aria-describedby={
                resolved.requiresAcquisition ? "collections-preview" : undefined
              }
              onClick={() => apply(match)}
            >
              Use in draft
            </button>
          </div>
        </section>
      )}
      {!shown && searched}
    </>
  );
}
