import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  Box,
  Check,
  ChevronDown,
  Crosshair,
  Flame,
  Grip,
  HeartPulse,
  Orbit,
  Pin,
  Shield,
  Sparkle,
  Swords,
  X,
  Zap,
} from "lucide-react";
import { STATS, type Item } from "@/lib/planner/model";

export function Icon({ item }: { item: Item }) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      className={
        "item-icon " + (item.rarity === "Exotic" ? "exotic" : "legendary")
      }
    >
      {item.icon && !failed ? (
        <Image
          unoptimized
          width={64}
          height={64}
          alt=""
          src={"https://www.bungie.net" + item.icon}
          onError={() => setFailed(true)}
        />
      ) : item.kind === "armor" ? (
        <Shield />
      ) : (
        <Crosshair />
      )}
    </span>
  );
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"planner-modal" + (wide ? " wide" : "")}
      aria-labelledby="planner-dialog"
      onCancel={close}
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

const statIcons = [Crosshair, HeartPulse, Shield, Orbit, Sparkle, Swords];
const statHelp = [
  "Handling, reload and enemy damage. Above 100, ammo and boss or Guardian damage.",
  "Orb healing and flinch resistance. Above 100, shield recovery and capacity against combatants.",
  "Class ability cooldown and energy. Above 100, overshield and some class ability damage.",
  "Grenade cooldown and energy. Above 100, grenade damage.",
  "Super energy gains. Above 100, Super damage.",
  "Melee cooldown and energy. Above 100, melee damage.",
];
export function StatIcon({ index }: { index: number }) {
  const Glyph = statIcons[index];
  return <Glyph size={17} strokeWidth={1.8} />;
}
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
      {STATS.map((name, i) => {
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
            <span className="meter">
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
  pinned,
}: {
  item?: Item;
  slot: string;
  active: boolean;
  onPick: () => void;
  pinned: boolean;
}) {
  return (
    <button
      onClick={onPick}
      aria-pressed={active}
      className={"gear-slot" + (active ? " active" : "")}
      aria-label={
        slot +
        " · " +
        (item?.name ?? "Select gear") +
        (pinned ? " · Pinned" : "")
      }
      title={slot + " · " + (item?.name ?? "Select gear")}
    >
      {item ? (
        <Icon key={item.id} item={item} />
      ) : (
        <span className="empty-gear">
          <Box />
        </span>
      )}
      {pinned && (
        <span className="pin-mark">
          <Pin size={11} fill="currentColor" />
        </span>
      )}
      <span className="gear-label">
        <small>{slot.replace(" Weapons", "")}</small>
        <strong className={item?.rarity === "Exotic" ? "gold" : ""}>
          {item?.name ?? "Choose gear"}
        </strong>
      </span>
    </button>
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
  const n = item?.name ?? "Subclass";
  const solar = /gunslinger|sunbreaker|dawnblade/i.test(n);
  const arc = /striker|stormcaller|arcstrider/i.test(n);
  const Glyph = solar ? Flame : arc ? Zap : Grip;
  return (
    <button
      className={"subclass " + (solar ? "solar" : arc ? "arc" : "void")}
      onClick={onPick}
      aria-label={"Subclass · " + n}
    >
      <span className="element">
        <Glyph fill="currentColor" size={27} />
      </span>
      <span className="gear-label">
        <small>Subclass</small>
        <strong>{n}</strong>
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
