/* eslint-disable @next/next/no-img-element -- Bungie PNG layers are already sized and served from their CDN. */
import {
  shownStat,
  targetState,
  unproven,
  whyUnproven,
  type StatRows,
} from "./stat-check";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronsUp,
  Hammer,
  LockKeyhole,
  Pencil,
  Pin,
  Triangle,
  X,
} from "lucide-react";
import { STATS, type Item } from "@/lib/planner/model";
import type { ItemTag } from "@/lib/destiny/tags";
import {
  asset,
  armorHashes,
  game,
  itemStates,
  order,
} from "@/lib/planner/gear";

export function GameImage({
  path,
  alt = "",
  className = "",
  fallback = null,
  lazy,
}: {
  path?: string | null;
  alt?: string;
  className?: string;
  fallback?: ReactNode;
  lazy?: boolean;
}) {
  const [failed, setFailed] = useState("");
  const src = asset(path);
  return src && failed !== src ? (
    <img
      alt={alt}
      draggable={false}
      className={className}
      loading={lazy ? "lazy" : undefined}
      decoding={lazy ? "async" : undefined}
      src={src}
      onError={() => setFailed(src)}
    />
  ) : (
    <>{fallback}</>
  );
}
// Every state has a glyph or text as well as a color. Small tiles keep only the
// rim, so the caller must name the item and its state nearby.
// The place label often says "Vault" already, so don't repeat the location.
export function statesBeyond(item: Item, place: string) {
  const said = place.split(" · ")[0].toLowerCase();
  return itemStates(item)
    .split(" · ")
    .filter((state) => state.toLowerCase() !== said)
    .join(" · ");
}
// Another Guardian can have a piece equipped.
const wornStates = (item: Item, worn = item.isEquipped) =>
  itemStates(item).replace(
    /^Equipped/,
    worn ? "Equipped" : "Equipped on another Guardian",
  );
export function Icon({
  item,
  small,
  worn = item.isEquipped,
  changed,
}: {
  item: Item;
  small?: boolean;
  // Off for a piece that another Guardian has equipped.
  worn?: boolean;
  changed?: boolean;
}) {
  const layers = item.iconLayers;
  const { masterworked, locked, crafted, enhanced } = item.state;
  return (
    <span
      className={"tile-icon" + (small ? " small" : "")}
      data-rarity={item.rarity?.toLowerCase()}
      data-masterwork={masterworked || undefined}
      title={[item.rarity, wornStates(item, worn)].filter(Boolean).join(" · ")}
    >
      <GameImage
        path={item.icon}
        className="tile-face"
        fallback={<small aria-hidden="true">{item.name}</small>}
      />
      <GameImage path={layers?.overlay} className="tile-layer" />
      <GameImage
        path={
          layers?.ornamentWatermark ??
          layers?.watermark ??
          layers?.featuredWatermark
        }
        className="tile-layer"
      />
      {!small && (
        <>
          {locked && (
            <span className="tile-lock" role="img" aria-label="Locked">
              <LockKeyhole size={11} />
            </span>
          )}
          {(worn || changed || crafted || enhanced) && (
            <span className="tile-marks">
              {worn && (
                <span className="on" role="img" aria-label="Equipped">
                  <Check size={11} strokeWidth={3.5} />
                </span>
              )}
              {changed && (
                <span
                  className="changed"
                  role="img"
                  aria-label="Changed in draft"
                >
                  <Pencil size={11} strokeWidth={3} />
                </span>
              )}
              {crafted && !enhanced && (
                <span role="img" aria-label="Crafted">
                  <Hammer size={11} />
                </span>
              )}
              {enhanced && (
                <span role="img" aria-label="Enhanced">
                  <ChevronsUp size={11} />
                </span>
              )}
            </span>
          )}
          {masterworked && (
            <span className="tile-mw" role="img" aria-label="Masterwork" />
          )}
        </>
      )}
    </span>
  );
}
export function StatIcon({
  index,
  hash,
  icon,
}: {
  index?: number;
  hash?: number;
  icon?: string | null;
}) {
  const stat = game.stats[hash ?? armorHashes[index ?? -1]];
  return (
    <span className="stat-glyph" title={stat?.description}>
      <GameImage path={asset(icon) ? icon : stat?.icon} />
    </span>
  );
}
// Escape closes what opened last. Without this it reaches the dialog around a
// list, which closes and drops its unsaved edits.
export function useEscape(open: boolean, close: () => void) {
  const leave = useEffectEvent((e: Event) => {
    if (e instanceof KeyboardEvent && (e.key !== "Escape" || e.isComposing))
      return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  useEffect(() => {
    if (!open) return;
    const listen = (e: Event) => leave(e);
    // A phone's Back gesture only sends a cancel to the dialog.
    document.addEventListener("keydown", listen, true);
    document.addEventListener("cancel", listen, true);
    return () => {
      document.removeEventListener("keydown", listen, true);
      document.removeEventListener("cancel", listen, true);
    };
  }, [open]);
}
export function useDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const origin = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useDialog();
  return (
    <dialog
      ref={ref}
      className={"planner-modal" + (wide ? " wide" : "")}
      aria-labelledby="planner-dialog"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="modal-header">
          <h2 id="planner-dialog">{title}</h2>
          <button className="subtle square" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </dialog>
  );
}

const statHelp = [
  "Handling, reload and enemy damage. Above 100, ammo and boss or Guardian damage.",
  "Orb healing and flinch resistance. Above 100, shield recovery and capacity against combatants.",
  "Class ability cooldown and energy. Above 100, overshield and some class ability damage.",
  "Grenade cooldown and energy. Above 100, grenade damage.",
  "Super energy gains. Above 100, Super damage.",
  "Melee cooldown and energy. Above 100, melee damage.",
];
// Shapes, so a state never rests on color alone.
export const StateMark = ({
  state,
}: {
  state: ReturnType<typeof targetState>;
}) =>
  state === "met" ? (
    <Check size={14} strokeWidth={3} />
  ) : state === "missed" ? (
    <Triangle size={12} strokeWidth={3} />
  ) : state === "estimate" ? (
    "~"
  ) : (
    state && "?"
  );
export function StatBar({
  stats,
  base,
  targets,
  priorities,
  rows,
  edit,
}: {
  stats: number[];
  // Null where the change can't be known.
  base: (number | null)[];
  targets: number[];
  priorities?: number[];
  rows: StatRows;
  edit: () => void;
}) {
  return (
    <div
      className="stat-lines"
      data-ranked={priorities?.some(Boolean) || undefined}
      data-targets={targets.some(Boolean) || undefined}
    >
      {order.map((i) => {
        const name = STATS[i];
        const n = stats[i];
        const from = base[i];
        const diff = from === null ? 0 : n - from;
        const target = targets[i];
        const rank = priorities?.[i] ?? 0;
        const unknown = unproven(rows, i);
        const state = targetState(n, target, rows, i);
        const value = shownStat(n, rows, i);
        const why =
          unknown &&
          (value === "—" ? "No total: " : "Estimate, armor only: ") +
            whyUnproven(rows[i]) +
            ".";
        return (
          <button
            key={name}
            onClick={edit}
            aria-label={
              name +
              (value === "—"
                ? " unknown, "
                : (unknown ? " about " : " ") + n + " of 200, ") +
              (why ? "not verified. " + why + " Target " : "target ") +
              target +
              (state === "missed"
                ? ", missed by " + (target - n)
                : state === "met"
                  ? ", met"
                  : "") +
              (diff ? ", " + (diff > 0 ? "+" : "") + diff : "") +
              (rank ? ", rank " + rank : "") +
              ". Edit targets"
            }
            title={
              (why ? why + " " : "") +
              statHelp[i] +
              (target ? " Target " + target + "." : " No target.")
            }
            className="stat-row"
            data-short={state === "missed" || undefined}
            data-estimate={unknown || undefined}
          >
            <StatIcon index={i} />
            <span className="stat-name">
              {name}
              {rank > 0 && <i className="stat-rank">{rank}</i>}
            </span>
            <span
              className="meter"
              data-over={(!unknown && n > 100) || undefined}
            >
              <span
                style={{ width: Math.max(0, Math.min(100, n / 2)) + "%" }}
              />
              {target > 0 && <b style={{ left: target / 2 + "%" }} />}
            </span>
            <span className="stat-value">
              <strong>{value}</strong>
              {target > 0 && <span className="stat-goal"> / {target}</span>}
            </span>
            <span className="stat-state" data-state={state}>
              <StateMark state={state} />
            </span>
            <small className={diff > 0 ? "positive" : "negative"}>
              {diff ? (diff > 0 ? "+" : "−") + Math.abs(diff) : ""}
            </small>
          </button>
        );
      })}
    </div>
  );
}

export function GearSlot({
  item,
  slot,
  active,
  onPick,
  onOpen,
  openId,
  pinned,
  issue,
  status,
  tags = [],
  marks,
  glyph,
  worn,
}: {
  item?: Item;
  slot: string;
  active: boolean;
  onPick: () => void;
  onOpen: (from: HTMLElement) => void;
  // The item whose popup is open.
  openId?: string;
  pinned: boolean;
  // Selected, but this copy could not be verified.
  issue?: { name: string; note: string };
  status?: "Draft" | "Preview";
  tags?: ItemTag[];
  // Tag and Champion icons, and the gear tier.
  marks?: { line: ReactNode; tier: ReactNode; champion?: string };
  glyph?: ReactNode;
  // This Guardian has it equipped.
  worn?: boolean;
}) {
  // "Kinetic" and "Energy" name a slot. The damage type of a weapon can differ.
  const label = slot.replace(" Weapons", " slot");
  const element = item?.damageType.name && item.damageType.name + " damage";
  // The group already says these are weapons. Their type tells more.
  const kind = item?.kind === "weapon" && item.family;
  const states = item && wornStates(item, worn);
  return (
    <div className="slot" data-active={active || undefined}>
      <button
        className="slot-open"
        data-id={item?.id}
        aria-haspopup={item && "dialog"}
        aria-expanded={item && openId === item.id}
        onClick={(e) => (item ? onOpen(e.currentTarget) : onPick())}
        aria-label={
          slot +
          " · " +
          (item?.name ?? issue?.name ?? "Choose gear") +
          (issue ? " · " + issue.note : "") +
          (states ? " · " + states : "") +
          (item?.rarity ? " · " + item.rarity : "") +
          (item?.power != null ? " · " + item.power + " Power" : "") +
          (kind ? " · " + kind : "") +
          (item?.gearTier ? " · Tier " + item.gearTier : "") +
          (element ? " · " + element : "") +
          (marks?.champion ? " · " + marks.champion : "") +
          tags.map((t) => " · " + t).join("") +
          (pinned ? " · Pinned" : "") +
          (status === "Draft"
            ? " · Changed in draft"
            : status
              ? " · Previewing"
              : "")
        }
        title={item ? "Inspect " + item.name : "Select " + slot}
      >
        {item ? (
          <span className="slot-art">
            <Icon item={item} worn={worn} changed={status === "Draft"} />
            {marks?.tier}
          </span>
        ) : (
          <span className="tile-empty">{issue ? "?" : "+"}</span>
        )}
        <span className="slot-text">
          <small>
            {element && (
              <span className="slot-element" title={element}>
                <GameImage
                  // The live path is one this app does not load.
                  path={
                    game.damage[item.damageType.name!]?.icon ??
                    item.damageType.icon
                  }
                  fallback={item.damageType.name}
                />
              </span>
            )}
            {item?.power != null && <b className="slot-power">{item.power}</b>}
            {marks?.line}
            {!kind && label}
            {pinned && <Pin size={12} aria-hidden="true" />}
          </small>
          <strong data-exotic={item?.rarity === "Exotic" || undefined}>
            {item?.name ?? issue?.name ?? "Choose gear"}
          </strong>
          {(status || issue || kind) && (
            <span className="slot-kind">
              {(status || issue) && <em>{issue?.note ?? status}</em>}
              {kind}
            </span>
          )}
        </span>
      </button>
      <button
        className="slot-browse"
        onClick={onPick}
        aria-pressed={active}
        aria-label={"Browse " + slot}
        title={"Change " + label}
      >
        {glyph}
        <ArrowLeftRight size={15} />
      </button>
    </div>
  );
}
// The four-pointed light the game shows beside Power.
export const PowerIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
    <path
      fill="currentColor"
      d="M8 0c.7 4.6 3.4 7.3 8 8-4.6.7-7.3 3.4-8 8-.7-4.6-3.4-7.3-8-8 4.6-.7 7.3-3.4 8-8z"
    />
  </svg>
);
export function ClassIcon({ cls }: { cls: number | null }) {
  return (
    <svg
      width="23"
      height="24"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
    >
      {cls === 1 ? (
        <path d="m4 8 8-7 8 7h-6l-2-2-2 2zm0 7 8-7 8 7h-6l-2-2-2 2zm0 7 8-7 8 7h-6l-2-2-2 2z" />
      ) : cls === 0 ? (
        <path d="M2 2h20L12 9zM2 5l8 6-8 7zm20 0v13l-8-7zM2 21l10-8 10 8z" />
      ) : (
        <path d="M1 18 6 7l5 11zm6-12h10l-5 11zm6 12L18 7l5 11z" />
      )}
    </svg>
  );
}

export function Subclass({
  item,
  planned,
  onPick,
  children,
}: {
  item?: Item;
  // Set once the user has planned abilities, also for the same subclass.
  planned?: { name: string; icon: string | null };
  onPick: () => void;
  // What the subclass holds, once the ability catalog is there.
  children?: ReactNode;
}) {
  const { name, icon } = planned ?? item ?? { name: "Choose one", icon: null };
  return (
    <button
      className="subclass-slot"
      onClick={onPick}
      aria-label={
        "Subclass · " +
        name +
        (planned ? " · Planned" : "") +
        " · Edit abilities"
      }
      aria-describedby="subclass-kit"
    >
      <span className="subclass-face">
        <GameImage path={icon} />
      </span>
      <span className="slot-text">
        <small>Subclass</small>
        <strong>{name}</strong>
        {planned && <em>Planned</em>}
      </span>
      <span className="subclass-edit">
        <Pencil size={15} aria-hidden="true" />
        Edit
      </span>
      <span className="subclass-kit" id="subclass-kit">
        {children}
      </span>
    </button>
  );
}
export function Select({
  label,
  value,
  onChange,
  children,
  icon,
  describedBy,
  ref,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
  icon?: ReactNode;
  describedBy?: string;
  ref?: Ref<HTMLSelectElement>;
}) {
  return (
    <label className="planner-select">
      {icon}
      <select
        ref={ref}
        aria-label={label}
        aria-describedby={describedBy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}
