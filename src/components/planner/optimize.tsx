import { equippedFonts, order } from "@/lib/planner/gear";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import {
  armorPool,
  resolveArmorMatch,
  type ArmorCandidate,
} from "@/lib/planner/armor-pool";
import { abilitySearchStatus } from "@/lib/planner/abilities/search-status";
import type { Request, Result, Match } from "@/lib/planner/search";
// Importing the solver at runtime would also ship its search tables to the page.
import { searchBlocked } from "@/lib/planner/search-status";
import { solverInput } from "@/lib/planner/solver-input";
import {
  SLOTS,
  STATS,
  armorGoalStatus,
  armorProjection,
  bonuses,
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
import "./optimize.css";
import { ExoticPicker, Face } from "./exotic-picker";
import { Icon, Select, StatIcon } from "./parts";
import { RankSelect, useCompact } from "./rank-select";
import { emptySlots, PoolView, SearchScope } from "./pool-view";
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
  above100,
  goalMeaning,
  goalSentence,
  hasRanks,
  maximized,
  RankBadge,
  rankedOrder,
  RankHeads,
  RankPicker,
  rankOf,
  setRank,
} from "./stat-ranks";
import {
  activeBonuses,
  bonusesKnown,
  exoticIn,
  headlines,
  tradeOffs,
  type TradeOffs,
} from "./trade-offs";

const signed = (n: number) => (n > 0 ? "+" : "−") + Math.abs(n);

function Change({ n }: { n: number }) {
  return (
    <td className={n > 0 ? "positive" : n < 0 ? "negative" : "quiet"}>
      {n ? signed(n) : "0"}
    </td>
  );
}
// Before and after on one 0 to 200 scale. A gain is solid, a loss is hollow and an
// unverified total is striped. The numbers are in the row, so this is only a picture.
function DiffBar({
  before,
  after,
  target,
  known,
  estimate,
}: {
  before: number;
  after: number;
  target: number;
  known: boolean;
  estimate: boolean;
}) {
  const at = (n: number) => Math.max(0, Math.min(200, n)) / 2;
  const span = (from: number, to: number) => ({
    left: at(from) + "%",
    width: at(to) - at(from) + "%",
  });
  const low = known ? Math.min(before, after) : after;
  const short = !estimate && after < target;
  return (
    <span className="diff-bar" aria-hidden="true">
      <i
        data-part={!known || estimate ? "unverified" : "kept"}
        style={span(0, low)}
      />
      {known && after !== before && (
        <i
          data-part={after > before ? "gained" : "lost"}
          style={span(low, Math.max(before, after))}
        />
      )}
      {short && <i data-part="gap" style={span(after, target)} />}
      {target > 0 && (
        <i
          data-part="target"
          data-short={short || undefined}
          style={{ left: at(target) + "%" }}
        />
      )}
    </span>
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
  const parts = [
    ["kept", "Kept", !order.every((i) => !known[i] || unproven(rows, i))],
    ["gained", "Gained", order.some((i) => known[i] && last[i] > before[i])],
    ["lost", "Lost", order.some((i) => known[i] && last[i] < before[i])],
    [
      "unverified",
      "Not verified",
      order.some((i) => !known[i] || unproven(rows, i)),
    ],
    ["target", "Target", targets.some(Boolean)],
  ] as const;
  return (
    <>
      <table className="diff stat-diff">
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
                <DiffBar
                  before={before[i]}
                  after={last[i]}
                  target={targets[i]}
                  known={known[i]}
                  estimate={unproven(rows, i)}
                />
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
                          {targets[i] - last[i]} short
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
      <p className="diff-key" aria-hidden="true">
        <span>Bars run from 0 to 200</span>
        {parts.map(
          ([part, name, used]) =>
            used && (
              <span key={part}>
                <i data-part={part} />
                {name}
              </span>
            ),
        )}
      </p>
      <StatReasons rows={rows} />
      {children}
    </>
  );
}

export type FormView = { scroll: number; folds: boolean[] };
const foldsIn = (dialog: Element) =>
  Array.from(dialog.querySelectorAll("details"));

// Pins that stop a search, by name where the piece can still be found.
function blockingPins(
  pool: ReturnType<typeof armorPool>,
  ids: string[],
  exotic?: number,
) {
  const rows = ids.map((id) => pool.rows.find((r) => r.id === id));
  const need = pool.exotics.find((e) => e.itemHash === exotic);
  const bad = rows.some((r) => !r || r.reason)
    ? rows.filter((r) => !r || r.reason)
    : need
      ? rows.filter(
          (r) =>
            r!.item.itemHash !== exotic &&
            (r!.item.rarity === "Exotic" || r!.item.slotName === need.slotName),
        )
      : rows;
  return (bad.length ? bad : rows).map(
    (r) => r?.item.name ?? "a missing piece",
  );
}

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
  syncedAt,
  abilities,
  editAbilities,
  collections,
  onSave,
}: {
  draft: Draft;
  // Uncommitted edits from a search preview or a visit to abilities.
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
  // When this inventory came from Bungie.
  syncedAt?: string;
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
  const compact = useCompact();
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
  // Only the worn set has verified Font stacks. Keep temporary bonuses
  // separate from both the draft estimate and the solver's targets.
  const charged = useMemo(() => {
    if (partial || !baseline.complete || !search.character) return [];
    const fonts = equippedFonts(
      items.filter((item) => item.characterId === search.character),
    );
    return order.flatMap((i) => {
      const { bonus, count } = fonts[i];
      const base = baseline.rows[i].reported;
      if (!bonus || base === null) return [];
      const total = Math.min(200, base + bonus);
      return [
        `${STATS[i]} ${total} (+${bonus} from ${plural(count, "Font")})`,
      ];
    });
  }, [items, search.character, baseline, partial]);
  // Weapons can be pinned or excluded too, but don't limit an armor search.
  const armorId = (id: string) =>
    !items.some((i) => i.id === id && i.kind === "weapon");
  const sample = !recheck;
  const empty = emptySlots(pool);
  const weapons = items
    .filter((i) => i.kind === "weapon" && search.draft.pins.includes(i.id))
    .map((i) => i.name);
  // The first thing that stops the search, and the field to fix it in.
  const wrong = goal.targets.findIndex(
    (n) => !(Number.isInteger(n) && n >= 0 && n <= 200),
  );
  const unread = status.unverifiedTargets[0] ?? status.unverifiedPriority;
  // A weapon has no field in this form, so its reason says where to go.
  const blocker: { text: string; go?: string; field?: string } | undefined =
    wrong >= 0
      ? {
          text: "Enter a whole number from 0 to 200.",
          go: STATS[wrong] + " minimum",
          field: `[aria-label="${STATS[wrong]} minimum"]`,
        }
      : unread
        ? {
            text: "Can’t verify " + unread + " yet.",
            ...(status.unverifiedTargets.length
              ? {
                  go: unread + " minimum",
                  field: `[aria-label="${unread} minimum"]`,
                }
              : ranked
                ? {
                    go: unread + " rank",
                    field: `select[aria-label="${unread} rank"], [aria-label="${unread} rank"] :checked`,
                  }
                : {
                    go: "Stat priority",
                    field: '[aria-label="Stat priority"]',
                  }),
          }
        : problem
          ? {
              text: "Your planned abilities can’t be counted yet.",
              go: "Abilities",
              field: ".goal-abilities button",
            }
          : pool.error
            ? /^No verified/.test(pool.error)
              ? {
                  text: pool.error,
                  go: "Required Exotic",
                  field: ".exotic-now button",
                }
              : /Collections/.test(pool.error)
                ? {
                    text: pool.error,
                    go: "Collections",
                    field: ".collections-part input",
                  }
                : weapons.length
                  ? {
                      text:
                        "Armor can’t be searched while " +
                        listed(weapons) +
                        (weapons.length > 1
                          ? " are pinned. Unpin them in their details."
                          : " is pinned. Unpin it in its details."),
                    }
                  : {
                      text:
                        pool.error +
                        " Check " +
                        listed(
                          blockingPins(
                            pool,
                            search.draft.pins,
                            search.draft.exoticHash,
                          ),
                        ) +
                        ".",
                      go: "Pinned armor",
                      field: '[aria-label="Pinned armor"]',
                    }
            : empty.length
              ? {
                  text: "No usable armor for " + listed(empty) + ".",
                  go: "Armor searched",
                  field: ".pool summary",
                }
              : undefined;
  const jump = (e: MouseEvent<HTMLElement>, field: string) => {
    const node = e.currentTarget
      .closest("dialog, body")!
      .querySelector<HTMLElement>(field);
    node?.scrollIntoView?.({ block: "center" });
    node?.focus({ preventScroll: true });
  };
  const usable = pool.rows.filter((r) => !r.reason).length;
  const left = pool.rows.filter((r) => r.reason && r.reason !== "class").length;
  return (
    <>
      {refused && reason}
      <p className="quiet">
        Minimum points per stat, up to 200. Points above 100 add a second
        benefit. Rank the stats you care about. Stats can share a rank. Equipped
        is {sample ? "the sample’s total" : "Bungie’s own total"}. Draft is
        estimated from its armor. Optimize previews changes. Choose Set targets
        to keep the settings alone or Use in draft to keep them with a result.
      </p>
      <ExoticPicker
        exotics={pool.exotics}
        value={goal.exoticHash}
        onChange={(exoticHash) => set({ ...goal, exoticHash })}
      />
      <PieceLimit
        name="Pinned"
        ids={goal.pins.filter(armorId)}
        items={search.items}
        partial={partial}
      >
        {!goal.excluded.some(armorId) && fromDetails}
      </PieceLimit>
      <PieceLimit
        name="Excluded"
        ids={goal.excluded.filter(armorId)}
        items={search.items}
        partial={partial}
      >
        {fromDetails}
      </PieceLimit>
      <section className="goal-abilities" aria-label="Abilities">
        <div>
          <h4>Abilities</h4>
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
          <p>
            Your equipped subclass
            <small>
              Searches use synced character stats. Planned fragment changes
              require a verified subclass.
            </small>
          </p>
        )}
      </section>
      {charged.length > 0 && (
        <p className="quiet">
          <strong>Equipped with Armor Charge</strong> · {charged.join(" · ")}.
          These temporary bonuses are capped at 200 and excluded from search
          totals.
        </p>
      )}
      <div className="goal-table">
        <div className="goal goal-head" aria-hidden="true">
          <span />
          <span>Stat</span>
          <span />
          <span>Minimum</span>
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
              <span className="goal-name">{s}</span>
              <span className="goal-slider">
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={1}
                  aria-label={s + " slider"}
                  aria-describedby={`goal-totals-${i} goal-marks-${i}`}
                  value={value || 0}
                  // Touch doesn't focus a slider, and the tip needs focus.
                  onPointerDown={(e) =>
                    e.currentTarget.focus({ preventScroll: true })
                  }
                  onChange={(e) => update(e.target.valueAsNumber)}
                />
                <span className="goal-marks" aria-hidden="true">
                  <i>100</i>
                  <i>200</i>
                </span>
                <span
                  className="goal-tip"
                  role="tooltip"
                  id={"goal-marks-" + i}
                >
                  <span>
                    <b>Above 100:</b> {above100[i]}.
                  </span>
                  <span>
                    <b>200:</b> the most that counts.
                  </span>
                </span>
              </span>
              <span className="goal-target">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={200}
                  step={1}
                  placeholder={rank ? "Maximize" : "None"}
                  aria-label={s + " minimum"}
                  aria-describedby={"goal-means-" + i}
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
              {compact ? (
                <RankSelect
                  index={i}
                  goals={goal}
                  onChange={(n) => set((now) => setRank(now, i, n))}
                  describedBy={"goal-means-" + i}
                />
              ) : (
                <RankPicker
                  index={i}
                  value={rank}
                  onChange={(n) => set((now) => setRank(now, i, n))}
                  describedBy={"goal-means-" + i}
                />
              )}
              <div className="goal-notes">
                <p id={"goal-totals-" + i}>
                  Equipped <b>{baseline.rows[i].reported ?? "—"}</b> · Draft
                  est. <b>{shownStat(current[i], draftRows, i)}</b>
                </p>
                <p className="goal-means" id={"goal-means-" + i}>
                  {Number.isInteger(value) && value >= 0 && value <= 200
                    ? goalMeaning(goal, i)
                    : "Enter a whole number from 0 to 200."}
                </p>
              </div>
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
          {!ranked && (
            <small>
              No ranks yet, so one stat is raised after your targets.
            </small>
          )}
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
            Only confirmed choices within each piece’s energy. Combat mods and
            upgrades stay fixed.
          </small>
        </span>
      </label>
      {modsLost > 0 && (
        <p className="negative" role="status">
          Saving with this off removes {modsLost} armor mod
          {modsLost === 1 ? "" : "s"} from your draft.
        </p>
      )}
      {collections}
      <SearchScope
        pool={pool}
        partial={partial}
        sample={sample}
        syncedAt={syncedAt}
        blocked={!!blocker}
      >
        {/* Without a search the reason has this button. */}
        {status.canOptimize && recheck}
      </SearchScope>
      <PoolView pool={pool} identify={identify} partial={partial} />
      {!refused && reason}
      {status.canOptimize && <StatReasons rows={draftRows} />}
      <div className="buttons sticky">
        <p>
          <span className="negative" id="search-blocker" role="status">
            {blocker?.text}
          </span>{" "}
          {(!blocker || blocker.go) && (
            <button
              type="button"
              className="text-link"
              onClick={(e) => jump(e, blocker?.field ?? ".scope")}
            >
              {blocker
                ? "Go to " + blocker.go
                : [
                    "Searches " + plural(usable, "piece"),
                    left > 0 && left + " left out",
                    partial && "Partial sync",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </button>
          )}
        </p>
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
              : blocker
                ? "search-blocker"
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
// Pinned or excluded armor by name. The form can't edit these, so it says where.
const fromDetails = <small>Change this in the armor piece’s details.</small>;
function PieceLimit({
  name,
  ids,
  items,
  partial,
  children,
}: {
  name: string;
  ids: string[];
  items: Item[];
  partial: boolean;
  children: ReactNode;
}) {
  if (!ids.length) return null;
  const found = items.filter((i) => ids.includes(i.id));
  const rest = found.length - 5;
  const gone = ids.length - found.length;
  return (
    <section className="goal-pieces" aria-label={name + " armor"} tabIndex={-1}>
      <h4>{name}</h4>
      <div>
        <ul role="list">
          {found.slice(0, 5).map((i) => (
            <li key={i.id}>
              <Face icon={i.icon} rarity={i.rarity} />
              {i.name}
            </li>
          ))}
          {rest > 0 && <li>and {rest} more</li>}
          {gone > 0 && (
            <li className="gold">
              {gone} not {partial ? "found in this sync" : "in your inventory"}
            </li>
          )}
        </ul>
        {children}
      </div>
    </section>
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

const exoticOf = (chosen: ArmorCandidate[]) =>
  exoticIn(
    // A Collections roll doesn't come with its perks.
    chosen.map((c) => (c.roll ? { ...c.roll, id: c.id, sockets: [] } : c.item)),
  );
const plural = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");

function OptionCards({
  request,
  matches,
  match,
  baseline,
  draft,
  selected,
  verified,
  outcome,
  choose,
}: {
  request: Request;
  matches: Match[];
  match: Match;
  baseline: ReturnType<typeof armorBaseline>;
  // The whole plan.
  draft: Draft;
  selected: Item[];
  verified: Item[];
  outcome: (m: Match, said?: string[]) => string;
  choose: (i: number) => void;
}) {
  const heads = useMemo(() => {
    const options = matches.map((m) => {
      const resolved = resolveArmorMatch(request, m, baseline);
      if (!resolved) return;
      const { chosen, owned, projection } = resolved;
      const changes = owned.map((piece) =>
        pieceChanges(draft, m, piece, request.draft),
      );
      return {
        exotic: exoticOf(chosen),
        stats: m.stats,
        estimate: STATS.map((_, i) => unproven(projection.rows, i)),
        sets: bonusesKnown(owned)
          ? activeBonuses(owned).map((b) => b.short)
          : undefined,
        mods: changes.reduce((n, c) => n + Object.values(c).flat().length, 0),
        fetch: m.moves,
        acquire: chosen.length - owned.length,
        energy: m.energy,
      };
    });
    // One that no longer fits the gear can't be compared with the others.
    return options.every((o) => o !== undefined)
      ? headlines(
          options,
          request.draft,
          bonusesKnown(verified, draft.selected)
            ? activeBonuses(verified).map((b) => b.short)
            : undefined,
        )
      : [];
  }, [request, matches, baseline, draft, verified]);
  return (
    <div
      className="options option-cards"
      role="group"
      aria-label="Armor combinations"
    >
      {matches.map((m, i) => {
        const swaps = m.ids.filter(
          (id) => !selected.some((s) => s.id === id),
        ).length;
        const rest = outcome(m, heads[i]);
        return (
          <button
            key={m.ids.join()}
            aria-pressed={m === match}
            onClick={() => choose(i)}
          >
            <strong>
              {heads[i]?.map((part, k) => (
                <span key={part}>
                  {k > 0 && " "}
                  {part}
                </span>
              )) ?? "Option " + (i + 1)}
            </strong>
            {rest && <small>{rest}</small>}
            <small>
              {heads[i] && "Option " + (i + 1) + " · "}
              {plural(swaps, "swap").replace(" ", "\u00a0")}
              {m.collectionRolls && " · Preview"}
            </small>
          </button>
        );
      })}
    </div>
  );
}

const SHOWN = 3;
function StatChanges({ list }: { list: TradeOffs["up"] }) {
  if (!list.length) return null;
  return (
    <li className="trade-stats">
      {list.slice(0, SHOWN).map(({ i, by }) => (
        <span key={i}>
          <StatIcon index={i} />
          {signed(by)} {STATS[i]}
        </span>
      ))}
      {list.length > SHOWN && <span>and {list.length - SHOWN} more</span>}
    </li>
  );
}
// What the draft gives up and gets, before the details.
function TradeSummary({
  trade,
  swaps,
  fills,
  preview,
  children,
}: {
  trade: TradeOffs;
  swaps: number;
  // Slots the draft has nothing in.
  fills: number;
  preview: boolean;
  // Pins, mods and gear of the draft that would go.
  children: ReactNode;
}) {
  const { down, up, over, lost, gained, exotic, perks, unknown } = trade;
  return (
    <section className="trade" aria-label="Compared with your draft">
      <h3>Compared with your draft</h3>
      <dl>
        {trade.losesNothing ? (
          <div data-kind="same">
            <dt>
              <Check size={15} aria-hidden="true" />
            </dt>
            <dd>You lose nothing from your draft.</dd>
          </div>
        ) : (
          (trade.loses || trade.keepsNumbers) && (
            <div data-kind={trade.loses ? "loss" : "same"}>
              <dt>You lose</dt>
              <dd>
                <ul role="list">
                  {!trade.loses && <li>No stats or set bonuses</li>}
                  {exotic?.from && (
                    <li>
                      {exotic.from}
                      {exotic.to
                        ? ", swapped for " + exotic.to
                        : ". No Exotic takes its place"}
                    </li>
                  )}
                  {perks && (
                    <li>
                      Your copy of {perks.name} with {perks.from}. The new one
                      has {perks.to}
                    </li>
                  )}
                  <StatChanges list={down} />
                  {lost.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                  {children}
                </ul>
              </dd>
            </div>
          )
        )}
        {(up.length > 0 || gained.length > 0 || trade.nothingGained) && (
          <div data-kind={trade.nothingGained ? "same" : "gain"}>
            <dt>You gain</dt>
            <dd>
              <ul role="list">
                {trade.nothingGained && <li>No stats or set bonuses</li>}
                <StatChanges list={up} />
                {gained.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        {(unknown.length > 0 ||
          !trade.setsKnown ||
          !trade.exoticKnown ||
          !trade.perksKnown) && (
          <div data-kind="unknown">
            <dt>Unknown</dt>
            <dd>
              <ul role="list">
                {unknown.length > 0 && (
                  <li>
                    Change to{" "}
                    {unknown.length === STATS.length
                      ? "all six stats"
                      : listed(unknown.map((i) => STATS[i]))}
                  </li>
                )}
                {!trade.setsKnown && (
                  <li>
                    {preview
                      ? "Set bonuses. Bungie doesn’t say which set a Collections piece belongs to."
                      : "Some set bonus changes"}
                  </li>
                )}
                {!trade.exoticKnown && <li>Your draft’s Exotic</li>}
                {!trade.perksKnown && (
                  <li>
                    Perks. This uses another copy of the same Exotic, and they
                    can’t be compared
                  </li>
                )}
              </ul>
            </dd>
          </div>
        )}
        <div>
          <dt>Changes</dt>
          <dd>
            <ul role="list">
              {exotic && !exotic.from && <li>Adds {exotic.to}</li>}
              {swaps > 0 && <li>Replaces {swaps} of 5 armor pieces</li>}
              {fills > 0 && <li>Fills {plural(fills, "empty slot")}</li>}
              {!swaps && !fills && <li>Keeps all 5 armor pieces</li>}
              {over.length > 0 && (
                <li>
                  {listed(over.map((i) => STATS[i]))} changes only above 200,
                  where points don’t count
                </li>
              )}
            </ul>
          </dd>
        </div>
      </dl>
    </section>
  );
}

// How many changed pieces the list has out of view, and a way to the next one.
function ChangesInReach({ total }: { total: number }) {
  const line = useRef<HTMLParagraphElement>(null);
  const [above, setAbove] = useState(0);
  const [below, setBelow] = useState(0);
  const hidden = () => {
    const bar = line.current!.closest(".buttons")!;
    const top =
      bar
        .closest("dialog")
        ?.querySelector(".modal-header")
        ?.getBoundingClientRect().bottom ?? 0;
    const bottom = bar.getBoundingClientRect().top;
    const rows = [
      ...bar.parentElement!.querySelectorAll<HTMLElement>("li[data-changed]"),
    ].map((row) => {
      const box = row.getBoundingClientRect();
      return { row, middle: (box.top + box.bottom) / 2 };
    });
    return {
      rows,
      above: rows.filter((r) => r.middle < top),
      below: rows.filter((r) => r.middle > bottom),
    };
  };
  const measure = useEffectEvent(() => {
    const now = hidden();
    setAbove(now.above.length);
    setBelow(now.below.length);
  });
  useEffect(() => {
    const dialog = line.current!.closest("dialog") ?? document;
    const look = () => measure();
    const first = requestAnimationFrame(look);
    // Opening a fold moves the list too.
    const size = window.ResizeObserver && new ResizeObserver(look);
    size?.observe(line.current!.closest("section")!);
    dialog.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => {
      cancelAnimationFrame(first);
      size?.disconnect();
      dialog.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
    };
  }, []);
  return (
    <p ref={line} className="in-reach">
      {/* One button throughout, so scrolling never takes the focus away. */}
      {total ? (
        <button
          type="button"
          className="text-link"
          onClick={() => {
            const now = hidden();
            const next = (now.below[0] ?? now.above.at(-1) ?? now.rows[0])?.row;
            next?.scrollIntoView({ block: "center" });
            next?.focus({ preventScroll: true });
          }}
        >
          {plural(above + below || total, "armor change")}
          {!above && !below
            ? total > 1
              ? ", all shown"
              : ", shown"
            : !above
              ? " below"
              : !below
                ? " above"
                : ` off screen, ${above} above and ${below} below`}
        </button>
      ) : (
        "No armor changes"
      )}
    </p>
  );
}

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
  const activeWorker = useRef<Worker | null>(null);
  useEffect(() => {
    const worker = new Worker(
      new URL("../../lib/planner/solver.worker.ts", import.meta.url),
      { type: "module" },
    );
    activeWorker.current = worker;
    worker.onmessage = (e) => setOutput(e.data);
    worker.onerror = () => setError(true);
    worker.postMessage(solverInput(request));
    return () => {
      activeWorker.current = null;
      worker.terminate();
    };
  }, [request]);
  // The search replaced what had the focus. Hand it to the best result.
  const note = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!output) return;
    const best = note.current?.parentElement?.querySelector<HTMLElement>(
      '.option-cards [aria-pressed="true"]',
    );
    (best ?? note.current)?.focus({ preventScroll: true });
  }, [output]);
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
  const priority = STATS[draft.priority];
  const abilities = abilitySearchStatus(request);
  const delta = "error" in abilities ? undefined : abilities.adjustmentDelta;
  const moved = order.filter((i) => delta?.[i]);
  // The totals the search went for, less what a headline has said.
  const outcome = (m: Match, said: string[] = []) =>
    ranked
      ? rankedOrder(draft)
          .slice(0, 3)
          .map((i) => m.stats[i] + "\u00a0" + STATS[i])
          .filter((total) => !said.includes(total))
          .join(" · ")
      : m.missing
        ? m.missing + " short"
        : said.includes(m.stats[draft.priority] + "\u00a0" + priority)
          ? ""
          : m.stats[draft.priority] + " " + priority;
  const plan = match
    ? pieces.map((piece) => ({
        piece,
        was: selected.find((s) => s.slotName === piece.slotName),
        ...pieceChanges(whole, match, piece, draft),
      }))
    : [];
  const changes = (
    piece: Item,
    mods: Pick<(typeof plan)[number], "inserts" | "replaces" | "removes">,
  ) =>
    whole.selected[piece.slotName] !== piece.id ||
    mods.inserts.length + mods.replaces.length + mods.removes.length > 0;
  const modsLost = plan.reduce(
    (n, p) => n + p.replaces.length + p.removes.length + p.discards.length,
    0,
  );
  const replaced = match ? replacedIssues(issues, match, items) : [];
  const unpinned = match ? brokenPins(whole, match, items) : [];
  const known =
    resultProof &&
    (acquire.length
      ? draftProof.rows.map(
          (row, i) =>
            !unproven(draftProof.rows, i) &&
            !unproven(resultProof.rows, i) &&
            row.armor !== null,
        )
      : comparable(verified, pieces));
  // Armor of the draft that isn't on screen could be its Exotic.
  const unseen = SLOTS.some(
    (slot) =>
      whole.selected[slot] && !selected.some((i) => i.slotName === slot),
  );
  const changed = resolved
    ? resolved.chosen.filter((c) => whole.selected[c.item.slotName] !== c.id)
    : [];
  const fills = changed.filter((c) => !whole.selected[c.item.slotName]).length;
  const trade =
    known &&
    tradeOffs(
      {
        exotic: exoticIn(selected) ?? (unseen ? undefined : null),
        stats: current,
        sets: activeBonuses(verified).map((b) => b.full),
        setsKnown: bonusesKnown(verified, whole.selected),
      },
      {
        exotic: exoticOf(resolved.chosen) ?? null,
        stats: match.stats,
        sets: activeBonuses(pieces).map((b) => b.full),
        setsKnown: bonusesKnown(pieces),
      },
      known,
      modsLost + unpinned.length + replaced.length,
    );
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
      <div className="result-note" ref={note} tabIndex={-1}>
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
          {!result.complete && !result.error && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                if (!activeWorker.current) return;
                choose(0);
                setOutput(undefined);
                activeWorker.current.postMessage({
                  resume: omit ? "without" : "withItem",
                });
              }}
            >
              Continue search
            </button>
          )}
        </p>
        <button className="text-link" onClick={edit}>
          Edit targets
        </button>
      </div>
      {matches.length > 1 && (
        <OptionCards
          request={request}
          matches={matches}
          match={match}
          baseline={baseline}
          draft={whole}
          selected={selected}
          verified={verified}
          outcome={outcome}
          choose={choose}
        />
      )}
      {match && !trade && (
        <div className="recheck" role="alert">
          <p>This result no longer matches your gear, so it can’t be shown.</p>
          <button className="primary" onClick={again}>
            Search again
          </button>
        </div>
      )}
      {trade && (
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
          <TradeSummary
            trade={trade}
            swaps={changed.length - fills}
            fills={fills}
            preview={acquire.length > 0}
          >
            {modsLost > 0 && (
              <li>
                Using this changes or removes {plural(modsLost, "mod")} you
                chose
              </li>
            )}
            {replaced.map((i) => (
              <li key={i.slot}>
                Using this replaces {i.name}. {reasonNote[i.reason]}.
              </li>
            ))}
            {unpinned.map((i) => (
              <li key={i.id}>Using this unpins {i.name}</li>
            ))}
          </TradeSummary>
          <BuildDiff
            columns={[
              ["Equipped", equipped],
              ["Draft", current, draftProof.rows],
              ["Result", match.stats],
            ]}
            targets={draft.targets}
            priorities={draft.priorities}
            rows={resultProof.rows}
            known={known}
          >
            {/* The table already says what the equipped gear is missing. */}
            {draftProof.rows.some((r) =>
              r.unverifiedDraftSlots.some(
                (slot) => !r.unverifiedSlots.includes(slot),
              ),
            ) && <StatReasons rows={draftProof.rows} />}
          </BuildDiff>
          {ranked && match.missing > 0 && match === matches[0] && (
            <p className="quiet">
              {"No legal set does better for your ranks" +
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
                  tabIndex={-1}
                  data-same={!changes(i, mods) || undefined}
                  data-changed={changes(i, mods) || undefined}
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
              <li key={roll.itemHash} tabIndex={-1} data-preview data-changed>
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
          {request.character && !request.character.startsWith("sample-") && (
            <p className="quiet">
              Estimated totals. Verify the active subclass, mods and energy in
              game.
            </p>
          )}
          {searched}
          <div className="buttons sticky">
            <div>
              <strong>
                {[
                  matches.length > 1 &&
                    "Option " + (matches.indexOf(match) + 1),
                  outcome(match),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </strong>
              <ChangesInReach
                key={match.ids.join()}
                total={
                  plan.filter(({ piece, ...mods }) => changes(piece, mods))
                    .length + acquire.length
                }
              />
            </div>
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
      {!trade && searched}
    </>
  );
}
