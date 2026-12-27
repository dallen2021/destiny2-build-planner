/* eslint-disable @next/next/no-img-element -- Bungie PNG layers are already sized and served from their CDN. */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  LockKeyhole,
  Pin,
  X,
  ArrowLeftRight,
} from "lucide-react";
import { STATS, type Item } from "@/lib/planner/model";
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
}: {
  path?: string | null;
  alt?: string;
  className?: string;
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState("");
  const src = asset(path);
  return src && failed !== src ? (
    <img
      alt={alt}
      draggable={false}
      className={className}
      src={src}
      onError={() => setFailed(src)}
    />
  ) : (
    <>{fallback}</>
  );
}
export function Icon({ item }: { item: Item }) {
  const layers = item.iconLayers;
  return (
    <span
      className={
        "item-icon " +
        item.rarity?.toLowerCase() +
        (item.state.masterworked ? " mw" : "")
      }
      title={itemStates(item)}
    >
      <GameImage
        path={item.icon}
        className="item-face"
        fallback={<small>{item.name}</small>}
      />
      <GameImage path={layers?.overlay} className="overlay-icon" />
      <GameImage
        path={
          layers?.ornamentWatermark ??
          layers?.watermark ??
          layers?.featuredWatermark
        }
        className="watermark"
      />
      {item.state.masterworked && (
        <span className="mw-flag" aria-label="Masterwork">
          MW
        </span>
      )}
      {item.state.locked && (
        <span className="lock-flag" aria-label="Locked">
          <LockKeyhole size={12} />
        </span>
      )}
      {item.isEquipped && (
        <span className="equipped-flag" aria-label="Equipped">
          <Check size={12} strokeWidth={3} />
        </span>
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
        {children}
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
export function StatBar({
  stats,
  base,
  targets,
  edit,
}: {
  stats: number[];
  base: number[];
  targets: number[];
  edit: () => void;
}) {
  return (
    <div className="stat-lines">
      {order.map((i) => {
        const name = STATS[i];
        const n = stats[i];
        const diff = n - base[i];
        return (
          <button
            key={name}
            onClick={edit}
            aria-label={
              name +
              " " +
              n +
              " of 200, target " +
              targets[i] +
              ". Edit targets"
            }
            title={statHelp[i] + " Target " + targets[i]}
            className="stat-row"
          >
            <StatIcon index={i} />
            <span>{name}</span>
            <span className={"meter" + (n > 100 ? " over" : "")}>
              <span
                style={{ width: Math.max(0, Math.min(100, n / 2)) + "%" }}
              />
              <i />
              {targets[i] > 0 && <b style={{ left: targets[i] / 2 + "%" }} />}
            </span>
            <strong>{n}</strong>
            {diff !== 0 && (
              <small className={diff > 0 ? "positive" : "negative"}>
                {diff > 0 ? "+" : ""}
                {diff}
              </small>
            )}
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
  onInspect,
  pinned,
}: {
  item?: Item;
  slot: string;
  active: boolean;
  onPick: () => void;
  onInspect: () => void;
  pinned: boolean;
}) {
  const label = slot.replace(" Weapons", "");
  return (
    <div className={"slot-group" + (active ? " active" : "")}>
      <button
        className="slot-item"
        onClick={item ? onInspect : onPick}
        aria-label={
          slot +
          " · " +
          (item?.name ?? "Choose gear") +
          (item ? " · " + itemStates(item) : "") +
          (pinned ? " · Pinned" : "")
        }
        title={item ? "Inspect " + item.name : "Select " + slot}
      >
        {item ? <Icon item={item} /> : <span className="empty-gear">+</span>}
        {pinned && (
          <span className="pin-mark">
            <Pin size={12} />
          </span>
        )}
        <span className="gear-label">
          <small>
            <GameImage path={item?.damageType.icon} />
            {label}
          </small>
          <strong className={item?.rarity === "Exotic" ? "gold" : ""}>
            {item?.name ?? "Choose gear"}
          </strong>
        </span>
      </button>
      <button
        className="slot-browse"
        onClick={onPick}
        aria-pressed={active}
        aria-label={"Browse " + slot}
        title={"Change " + label}
      >
        <ArrowLeftRight size={15} />
      </button>
    </div>
  );
}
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
  onPick,
}: {
  item?: Item;
  onPick: () => void;
}) {
  return (
    <button
      className="discipline"
      onClick={onPick}
      aria-label={"Subclass · " + (item?.name ?? "Unavailable")}
    >
      <GameImage path={item?.icon} />
      <span className="gear-label">
        <small>Subclass</small>
        <strong>{item?.name ?? "Unavailable"}</strong>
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
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <label className="planner-select">
      {icon}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}
export function Tick({ show }: { show: boolean }) {
  return show ? <Check size={14} /> : null;
}
