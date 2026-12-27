import { order } from "@/lib/planner/gear";
import { useEffect, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import type { Request, Result, Match } from "@/lib/planner/search";
import {
  SLOTS,
  STATS,
  bonuses,
  deficits,
  modLabel,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { Icon, Select, StatIcon } from "./parts";

export function Goals({
  draft,
  items,
  onSave,
}: {
  draft: Draft;
  items: Item[];
  onSave: (d: Draft, run: boolean) => void;
}) {
  const [goal, set] = useState(draft);
  const sets = bonuses(items);
  const valid = goal.targets.every(
    (n) => Number.isInteger(n) && n >= 0 && n <= 200,
  );
  return (
    <>
      <p className="muted">
        Minimum points per stat. Every point counts up to 200. A second benefit
        starts above 100.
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
            <label key={s}>
              <StatIcon index={i} />
              {s}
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
                min={0}
                max={200}
                step={1}
                aria-label={s + " minimum"}
                value={Number.isNaN(value) ? "" : value}
                onChange={(e) => update(e.target.valueAsNumber)}
              />
            </label>
          );
        })}
      </div>
      <div className="pref-row">
        <span>Prioritize after minimums</span>
        <Select
          label="Stat priority"
          value={String(goal.priority)}
          onChange={(n) => set({ ...goal, priority: Number(n) })}
        >
          {STATS.map((s, i) => (
            <option key={s} value={i}>
              {s}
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
        <details className="set-filters">
          <summary>
            Required sets · {Object.values(goal.sets).filter(Boolean).length}
          </summary>
          {sets.map((s) => (
            <div className="pref-row" key={s.name}>
              <span>{s.name}</span>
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
        Allow available stat and tuning mod changes
      </label>
      <p className="muted">
        Combat mods, subclass and upgrades stay fixed. Only confirmed choices
        within each piece’s energy budget are considered.
      </p>
      {!valid && <p role="alert">Enter whole numbers from 0 to 200.</p>}
      <div className="buttons">
        <button
          className="outline"
          disabled={!valid}
          onClick={() => onSave(goal, false)}
        >
          Set targets
        </button>
        <button
          className="primary"
          disabled={!valid}
          onClick={() => onSave(goal, true)}
        >
          <Sparkles size={16} />
          Optimize
        </button>
      </div>
    </>
  );
}

export function Results({
  request,
  apply,
  edit,
}: {
  request: Request;
  apply: (match: Match) => void;
  edit: () => void;
}) {
  const [output, setOutput] = useState<{
    withItem: Result;
    without?: Result;
  }>();
  const [error, setError] = useState(false);
  const [omit, setOmit] = useState(false);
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
      <p role="alert">
        The search stopped unexpectedly. Try again in a browser with web workers
        enabled.
      </p>
    );
  if (!output)
    return (
      <p role="status" className="muted">
        Searching armor combinations… Close to cancel.
      </p>
    );
  const { draft, items } = request;
  const result = (omit ? output.without : output.withItem)!;
  const exact = result.matches.filter((m) => !m.missing);
  const matches = exact.length ? exact : result.matches;
  const tried = items.find((i) => i.id === request.tryId);
  return (
    <>
      {tried && output.without && (
        <div className="compare-try">
          {[output.withItem, output.without].map((res, i) => {
            const best = res.matches[0];
            return (
              <button
                key={i}
                aria-pressed={i === Number(omit)}
                className="outline"
                onClick={() => setOmit(!!i)}
              >
                <strong>
                  {i ? "Without" : "With"} {tried.name}
                </strong>
                <span>
                  {!best
                    ? res.complete
                      ? "No combination"
                      : "Unfinished"
                    : best.missing
                      ? best.missing + " points short"
                      : best.stats[draft.priority] +
                        " " +
                        STATS[draft.priority]}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {request.character && !request.character.startsWith("sample-") && (
        <p className="muted">
          Estimated totals. Verify the active subclass, mods and energy in-game.
        </p>
      )}
      <div className="pref-row">
        <p className="muted">
          {result.complete
            ? "Search complete"
            : "Time limit reached · best found so far"}{" "}
          ·{" "}
          {draft.ranking === "energy"
            ? "Most energy free"
            : draft.ranking === "edits"
              ? "Fewest changes"
              : STATS[draft.priority] + " priority"}
        </p>
        <button className="text-link" onClick={edit}>
          Edit targets
        </button>
      </div>
      {result.error ? (
        <p role="alert">{result.error}</p>
      ) : (
        !exact.length && (
          <p className="gold">
            No exact match{" "}
            {result.complete ? "for these settings" : "found yet"}.{" "}
            {matches.length > 0 ? "Closest combinations below." : ""}
          </p>
        )
      )}
      {matches.map((m, index) => {
        const pieces = m.ids
          .map((id) => items.find((i) => i.id === id)!)
          .sort(
            (a, b) => SLOTS.indexOf(a.slotName) - SLOTS.indexOf(b.slotName),
          );
        const changes = pieces.filter(
          (i) => draft.selected[i.slotName] !== i.id,
        );
        return (
          <section key={m.ids.join()} className="match">
            <div className="pref-row">
              <strong>
                {!m.missing ? (
                  <>
                    <Check size={16} /> Targets met
                  </>
                ) : (
                  deficits(m.stats, draft.targets).join(", ")
                )}
              </strong>
              <button
                className={index === 0 ? "primary" : "outline"}
                onClick={() => apply(m)}
              >
                Use in draft
              </button>
            </div>
            <div className="summary">
              {order.map((i) => (
                <span key={i}>
                  <StatIcon index={i} />
                  {STATS[i]}
                  <b>{m.stats[i]}</b>
                </span>
              ))}
            </div>
            <div className="result-icons">
              {pieces.map((i) => (
                <span key={i.id} title={i.name}>
                  <Icon item={i} />
                </span>
              ))}
              <div>
                <b>
                  {changes.length} swaps · {m.moves} to retrieve
                </b>
                <small>
                  {m.energy == null
                    ? "Unknown energy"
                    : m.energy + " energy free"}{" "}
                  · {m.overflow} over cap
                </small>
              </div>
            </div>
            {bonuses(pieces)
              .filter((s) => s.count >= 2)
              .map((s) => (
                <small key={s.name}>
                  {s.name} ×{s.count} ·{" "}
                  {s.perks
                    .filter((p) => p.requiredCount <= s.count)
                    .map((p) => p.name)
                    .join(", ")}
                </small>
              ))}
            <details>
              <summary>Gear and mod changes</summary>
              {pieces.map((i) => (
                <p key={i.id}>
                  {i.name} · {i.location}
                  {changes.includes(i) ? " · Swap" : ""}
                  {m.mods[i.id]?.map((mod) => (
                    <span key={mod.index}> · {modLabel(i, mod)}</span>
                  ))}
                </p>
              ))}
            </details>
          </section>
        );
      })}
    </>
  );
}
