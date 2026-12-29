import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Ellipsis } from "lucide-react";
import { order } from "@/lib/planner/gear";
import { STATS, type Item } from "@/lib/planner/model";
import { GameImage, StateMark, StatIcon } from "./parts";
import { shownStat, targetState, unproven, type StatRows } from "./stat-check";
import { TypeIcon } from "./type-icon";

// Bungie's glyph for each armor slot, from the "Empty Mod Socket" plugs in
// DestinyInventoryItemDefinition. The manifest has no icon for weapon slots, so
// those show the type of the weapon.
const icons = "/common/destiny2_content/icons/";
export const armorSlotIcons: Record<string, string> = {
  Helmet: icons + "5af87586c92c673aa783543d8fd2d8fd.jpg",
  Gauntlets: icons + "9f217880c3b0cfa3cb17ac4929a99e18.jpg",
  Chest: icons + "66684f6d81e57eb6cc60fc9fb56168e1.jpg",
  Legs: icons + "915767bb1f39b166087173954d600f36.jpg",
  "Class Item": icons + "c5f0d737d0cdaf3e1e45167a2096a07c.jpg",
};

// The slot glyphs are light on an opaque gray frame. Brightness becomes the
// alpha, which leaves only the glyph. Render this once.
export function SlotGlyphFilter() {
  return (
    <svg className="glyph-filter" width="0" height="0" aria-hidden="true">
      <filter id="slot-glyph" colorInterpolationFilters="sRGB">
        <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2.2 0 0 0 -0.75" />
      </filter>
    </svg>
  );
}
export function SlotGlyph({ slot, item }: { slot: string; item?: Item }) {
  const path = armorSlotIcons[slot];
  return path ? (
    <span className="slot-glyph" aria-hidden="true">
      <GameImage path={path} />
    </span>
  ) : (
    <TypeIcon type={item?.family} />
  );
}

// The six totals in one row. Each mark is a shape and each state has a name.
export function QuickStats({
  stats,
  targets,
  rows,
}: {
  stats: number[];
  targets: number[];
  rows: StatRows;
}) {
  return (
    <span className="quick-stats" role="list" aria-label="Armor stats">
      {order.map((i) => {
        const n = stats[i];
        const target = targets[i];
        const state = targetState(n, target, rows, i);
        const value = shownStat(n, rows, i);
        const said =
          (value === "—"
            ? "unknown"
            : unproven(rows, i)
              ? "estimate, about " + n
              : n) +
          (target ? ", target " + target : "") +
          (state === "missed"
            ? ", missed by " + (target - n)
            : state === "met"
              ? ", met"
              : state
                ? ", not verified"
                : "");
        return (
          <span
            key={i}
            role="listitem"
            title={STATS[i] + ": " + said}
            data-short={state === "missed" || undefined}
            data-estimate={unproven(rows, i) || undefined}
          >
            <span className="quick-mark" aria-hidden="true">
              <StatIcon index={i} />
              {state && (
                <span className="stat-state" data-state={state}>
                  <StateMark state={state} />
                </span>
              )}
            </span>
            <b aria-hidden="true">{value}</b>
            <span className="sr">{STATS[i] + ": " + said}</span>
          </span>
        );
      })}
    </span>
  );
}

// `pick` closes the menu first, so focus is back on its button before a dialog
// takes it.
export function MoreMenu({
  children,
}: {
  children: (pick: (run: () => void) => () => void) => ReactNode;
}) {
  const [open, show] = useState(false);
  const panel = useId();
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const leave = useEffectEvent((e: Event) => {
    if (e instanceof KeyboardEvent) {
      // The theme list inside closes first.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    } else if (!box.current?.contains(e.target as Node)) show(false);
  });
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => leave(e);
    document.addEventListener("pointerdown", out);
    document.addEventListener("focusin", out);
    // The press that opened the menu may not have moved focus into it.
    document.addEventListener("keydown", out);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("focusin", out);
      document.removeEventListener("keydown", out);
    };
  }, [open]);
  function close() {
    show(false);
    toggle.current?.focus({ preventScroll: true });
  }
  return (
    <div ref={box} className="more-menu">
      <button
        ref={toggle}
        className="ghost"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={() => show(!open)}
      >
        <Ellipsis size={17} aria-hidden="true" />
        More
      </button>
      {open && (
        <div
          className="more-panel"
          id={panel}
          role="group"
          // Else a press on its text focuses the page, which closes this.
          tabIndex={-1}
          aria-label="More build actions"
        >
          {children((run) => () => {
            close();
            run();
          })}
        </div>
      )}
    </div>
  );
}
