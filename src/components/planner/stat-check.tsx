import { useLayoutEffect, useRef, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { order } from "@/lib/planner/gear";
import {
  STATS,
  type armorBaseline,
  type armorGoalStatus,
  type Item,
} from "@/lib/planner/model";

export type StatRows = ReturnType<typeof armorBaseline>["rows"];
type GoalStatus = ReturnType<typeof armorGoalStatus>;

// Zero is a real adjustment. Only null means nobody knows it, and the number
// that goes with it then counts armor alone.
export const unproven = (rows: StatRows | undefined, i: number) =>
  !!rows && rows[i].adjustment === null;
export const shownStat = (n: number, rows: StatRows | undefined, i: number) =>
  (unproven(rows, i) ? "~" : "") + n;
// Targets that can be called met or missed.
export const provenTargets = (targets: number[], rows: StatRows) =>
  targets.map((n, i) => (unproven(rows, i) ? 0 : n));

// Whether the change between two sets of gear is known, per stat. The unknown part
// cancels out only when it is the same on both sides, so every armor piece that
// differs needs a reading.
export const comparable = (rows: StatRows, from: Item[], to: Item[]) =>
  STATS.map((name, i) => {
    if (!unproven(rows, i)) return true;
    const swapped = [
      ...from.filter((a) => !to.some((b) => b.id === a.id)),
      ...to.filter((b) => !from.some((a) => a.id === b.id)),
    ];
    return swapped.every(
      (p) => p.kind !== "armor" || p.stats.some((s) => s.name === name),
    );
  });
// The same against the equipped gear, where a whole piece can be missing.
export const comparableToEquipped = (
  rows: StatRows,
  equipped: Item[],
  to: Item[],
) =>
  comparable(rows, equipped, to).map(
    (known, i) => known && (!unproven(rows, i) || rows[i].armor !== null),
  );

export const listed = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];

// Six names in a row say less than this.
export const namedStats = (names: string[]) =>
  names.length === STATS.length ? "all six stats" : listed(names);

export function whyUnproven({ reported, unverifiedSlots }: StatRows[number]) {
  return [
    unverifiedSlots.length &&
      "no reading from your equipped " +
        listed(unverifiedSlots.map((s) => s.toLowerCase())),
    reported === null && "no character total from Bungie",
  ]
    .filter(Boolean)
    .join(", and ");
}
// Stats that share a reason share a line.
export function StatReasons({ rows }: { rows: StatRows }) {
  const reasons = new Map<string, string[]>();
  for (const i of order)
    if (unproven(rows, i)) {
      const why = whyUnproven(rows[i]);
      reasons.set(why, [...(reasons.get(why) ?? []), STATS[i]]);
    }
  if (!reasons.size) return null;
  return (
    <p className="stat-reasons">
      Numbers marked ~ count armor only.{" "}
      {[...reasons].map(([why, names]) => (
        <span key={why}>
          {names.length === STATS.length ? "All six stats" : listed(names)}:{" "}
          {why}.{" "}
        </span>
      ))}
    </p>
  );
}

export function whyNoSearch(
  { unverifiedTargets, unverifiedPriority }: GoalStatus,
  rows: StatRows,
) {
  const other = rows.some((r) => r.adjustment !== null);
  return [
    unverifiedTargets.length &&
      "Can’t check your " +
        listed(unverifiedTargets) +
        " target" +
        (unverifiedTargets.length > 1 ? "s" : "") +
        " yet.",
    unverifiedPriority &&
      "Can’t rank by " +
        unverifiedPriority +
        " yet." +
        (other ? " Pick another priority, or check again." : ""),
  ]
    .filter(Boolean)
    .join(" ");
}

export function CheckAgain({
  busy,
  failed,
  reload,
}: {
  busy: boolean;
  failed: boolean;
  reload: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  // This leaves the page once the answer is there. Don't strand the keyboard.
  useLayoutEffect(() => {
    const node = button.current!;
    return () => {
      if (document.activeElement !== node) return;
      const dialog = node.closest("dialog");
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const next = dialog
          ? (dialog.querySelector<HTMLElement>(".primary:enabled") ??
            dialog.querySelector<HTMLElement>(".modal-header button"))
          : document.getElementById("planner-content");
        next?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <span className="check-again">
      <button
        ref={button}
        type="button"
        className="text-link"
        aria-disabled={busy || undefined}
        onClick={() => !busy && reload()}
      >
        <RefreshCw
          size={14}
          className={busy ? "spinning" : undefined}
          aria-hidden="true"
        />
        {busy ? "Checking…" : "Check again"}
      </button>
      {failed && !busy && (
        <span className="negative" role="status">
          The last refresh failed.
        </span>
      )}
    </span>
  );
}

// Where each adjustment comes from, and what is missing for the rest.
export function StatEvidence({
  rows,
  children,
}: {
  rows: StatRows;
  children?: ReactNode;
}) {
  return (
    <>
      <table className="diff">
        <thead>
          <tr>
            <th scope="col">Stat</th>
            <th scope="col">Armor</th>
            <th scope="col">Character</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          {order.map((i) => {
            const { armor, reported, adjustment } = rows[i];
            return (
              <tr key={i}>
                <th scope="row">{STATS[i]}</th>
                <td>{armor ?? "Unknown"}</td>
                <td>{reported ?? "Unknown"}</td>
                <td className={adjustment === null ? "gold" : undefined}>
                  {adjustment === null
                    ? "Unavailable"
                    : (adjustment > 0 ? "+" : adjustment < 0 ? "−" : "") +
                      Math.abs(adjustment)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.some((r) => r.adjustment === null) && (
        <div className="stat-reasons">
          {order
            .filter((i) => unproven(rows, i))
            .map((i) => (
              <p key={i}>
                {STATS[i]}: {whyUnproven(rows[i])}.
              </p>
            ))}
          {children}
        </div>
      )}
    </>
  );
}
