import { useState, type KeyboardEvent } from "react";
import type {
  NormalizedPlug as Plug,
  NormalizedSocket as Socket,
} from "@/lib/destiny/inventory";
import {
  choice,
  formatDelta,
  game,
  labelSocket,
  replaceChoice,
} from "@/lib/planner/gear";
import { selectedOption, type Item, type Mod } from "@/lib/planner/model";
import { GameImage, StatIcon } from "./parts";
import { Check, ChevronDown } from "lucide-react";

function reason(item: Item, s: Socket, p: Plug, next: Mod[]) {
  if (!s.isEnabled || !p.isEnabled) return "Inactive socket or perk";
  if (p === s) return "";
  if (item.location === "catalog" && p.enhanced)
    return "Enhanced variant · eligibility unverified";
  if (!p.canInsert) return "Unavailable on this copy";
  if (!selectedOption(item, next))
    return p.cost != null
      ? "Insufficient energy or incompatible mod"
      : "No verified stat change available";
  return "";
}
function move(e: KeyboardEvent<HTMLElement>) {
  const dx = (
    { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Record<
      string,
      number
    >
  )[e.key];
  if (!dx) return;
  const choices = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
  );
  const index = choices.indexOf(e.target as HTMLButtonElement);
  if (index < 0) return;
  e.preventDefault();
  choices[(index + dx + choices.length) % choices.length].focus();
}
type Highlight = { s: Socket; p: Plug };
export function SocketBoard({
  item,
  mods,
  change,
}: {
  item: Item;
  mods: Mod[];
  change: (mods: Mod[]) => void;
}) {
  const catalog = item.location === "catalog";
  const sockets = item.sockets.filter((s) => s.isVisible);
  const [selection, pin] = useState<Highlight>();
  const [hover, peek] = useState<Highlight>();
  const [expanded, open] = useState<number | undefined>(
    item.kind === "armor"
      ? sockets.find((s) => s.reusablePlugs.length)?.index
      : undefined,
  );
  const main =
    sockets.find((s) => labelSocket(s) === "Intrinsic") ?? sockets[0];
  if (!main) return <p className="quiet">No visible sockets reported.</p>;
  const { s, p } = hover ?? selection ?? { s: main, p: choice(main, mods) };
  const active = choice(s, mods);
  const next = replaceChoice(mods, s, p);
  const why = reason(item, s, p, next);
  function options(slot: Socket) {
    return [
      slot,
      ...slot.reusablePlugs.filter(
        (a) => a.plugHash !== slot.plugHash && a.isVisible,
      ),
    ];
  }
  function tile(slot: Socket, plug: Plug, withName = false) {
    const picked = choice(slot, mods).plugHash === plug.plugHash;
    const blocked = reason(item, slot, plug, replaceChoice(mods, slot, plug));
    const title = (plug.enhanced ? "Enhanced " : "") + plug.name;
    const selected =
      selection?.s === slot && selection.p.plugHash === plug.plugHash;
    const name = [
      plug.plugHash
        ? title
        : "Choose " + labelSocket(slot) + " · Socket " + slot.index,
      slot === plug && plug.plugHash && !catalog ? "Installed" : "",
      picked && plug !== slot ? "Preview" : "",
      plug.cost != null ? plug.cost + " energy" : "",
      blocked,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <button
        key={plug.plugHash}
        className={
          "plug" +
          (picked && plug.plugHash ? " picked" : "") +
          (selected ? " studying" : "") +
          (blocked ? " blocked" : "") +
          (withName ? " named" : "")
        }
        aria-label={name}
        aria-pressed={picked}
        title={name}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") peek({ s: slot, p: plug });
        }}
        onPointerLeave={() => peek(undefined)}
        onFocus={() => peek({ s: slot, p: plug })}
        onBlur={() => peek(undefined)}
        onClick={() => {
          pin({ s: slot, p: plug });
          peek(undefined);
          if (!withName) open(expanded === slot.index ? undefined : slot.index);
        }}
      >
        <span className="plug-face">
          <GameImage
            path={plug.icon}
            fallback={
              <span>{plug.plugHash ? plug.name.slice(0, 2) : "+"}</span>
            }
          />
          {picked && plug.plugHash !== 0 && (
            <Check className="plug-check" size={13} strokeWidth={3} />
          )}
        </span>
        {withName && (
          <span>
            {title}
            {plug.cost != null && <small> · {plug.cost} energy</small>}
          </span>
        )}
      </button>
    );
  }
  const current = sockets.find((s) => s.index === expanded);
  const intrinsic = sockets.filter((s) => labelSocket(s) === "Intrinsic");
  const extras = sockets.filter((s) => !intrinsic.includes(s));
  const changeLabel =
    active.plugHash === p.plugHash
      ? p === s
        ? catalog
          ? "Definition"
          : "Installed"
        : "In preview"
      : p === s
        ? "Restore"
        : "Preview";
  const impacts = Object.entries(p.investments ?? {}).filter(
    ([h]) => game.stats[+h] && item.stats.some((stat) => stat.hash === +h),
  );
  return (
    <section className="socket-flow">
      {intrinsic.map((slot) => (
        <div className="intrinsic" key={slot.index}>
          {tile(slot, choice(slot, mods))}
          <span>
            <small>Intrinsic</small>
            <strong>{choice(slot, mods).name}</strong>
          </span>
        </div>
      ))}
      {extras.length > 0 && (
        <>
          <div className="line-title">
            <h3>{item.kind === "armor" ? "Mods & sockets" : "Weapon perks"}</h3>
            <span>
              {catalog ? "Theorycraft" : mods.length ? "Preview" : "Installed"}
            </span>
          </div>
          <div className="socket-strip" onKeyDown={move}>
            {extras.map((slot) => (
              <div
                key={slot.index}
                className={
                  "socket-unit" + (expanded === slot.index ? " expanded" : "")
                }
              >
                {tile(slot, choice(slot, mods))}
                <small>{labelSocket(slot)}</small>
                {slot.reusablePlugs.length > 0 && <ChevronDown size={14} />}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="effect" aria-live="polite">
        <div className="effect-title">
          <GameImage path={p.icon} />
          <strong>
            {p.enhanced ? "Enhanced " : ""}
            {p.name}
          </strong>
          {p.cost != null && <small>{p.cost} energy</small>}
        </div>
        <p>
          {p.description ||
            (!p.plugHash
              ? "Choose an option below to explore this socket."
              : impacts.length
                ? ""
                : "No additional effect reported.")}
        </p>
        {impacts.length > 0 && (
          <div className="impacts">
            {impacts.map(([h, n]) => (
              <span key={h}>
                <StatIcon hash={+h} />
                {game.stats[+h].name} {formatDelta(n)}
              </span>
            ))}
          </div>
        )}
        <div className="effect-action">
          {why ? (
            <span>{why}</span>
          ) : active.plugHash === p.plugHash ? (
            <small>{changeLabel}</small>
          ) : (
            <button
              className="outline"
              onClick={() => {
                change(next);
                pin({ s, p });
                peek(undefined);
              }}
            >
              {changeLabel} {p.name}
            </button>
          )}
          {s !== p && s.plugHash !== 0 && (
            <small>
              {catalog ? "Default" : "Installed"} · {s.name}
            </small>
          )}
        </div>
      </div>
      {current && options(current).length > 1 ? (
        <div className="alternatives" onKeyDown={move}>
          <div className="line-title">
            <h3>{labelSocket(current)}</h3>
            <span>{options(current).length} choices</span>
          </div>
          {options(current).map((p) => tile(current, p, true))}
        </div>
      ) : (
        extras.some((s) => s.reusablePlugs.length > 0) && (
          <p className="quiet">Select a socket to see its alternatives.</p>
        )
      )}
    </section>
  );
}
