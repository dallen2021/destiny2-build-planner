import { useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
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
import { PlugButton, usePlugPopover } from "./plug-popover";
import { GameImage, StatIcon } from "./parts";

// Several sockets share the "Mod" role. An empty one names its real purpose.
// Live items carry only a plug category. These have a more exact name than
// labelSocket's fallback, and an empty socket must match its filled twin.
const purposes: [RegExp, string][] = [
  [/^tubes\b/, "Launcher Barrel"],
  [/^scopes\b/, "Sight"],
  [/^batteries\b/, "Battery"],
  [/^blades\b/, "Blade"],
  [/^guards\b/, "Guard"],
  [/^bowstrings\b/, "Bowstring"],
  [/^arrows\b/, "Arrow"],
  [/^hafts\b/, "Haft"],
  [/^rails\b/, "Rail"],
  [/^bolts\b/, "Bolt"],
  [/^barrels\b/, "Barrel"],
  [/^magazines(_gl)?\b/, "Magazine"],
  [/^(frames|traits)\b/, "Trait"],
  [/^origins?\b/, "Origin"],
  [/^(grips)\b/, "Grip"],
  [/^stocks\b/, "Stock"],
  [/\.transfusers\.level|^weapon level boost/, "Level Boost"],
  [/^mementos?\b/, "Memento"],
  [/\.(memories|extractors)$|^deepsight/, "Deepsight"],
  // Inserted catalysts use one category per weapon, such as
  // v620.exotic.weapon.masterwork. Stat masterworks are under "plugs".
  [
    /catalyst|^(?!v\d{3}\.plugs)v\d{3}[._]\S+[._]masterwork$|^exotic_weapon_masterwork_upgrade$/,
    "Catalyst",
  ],
  // The second one is a combat flair, unlike v540.weapon.mod_confetti.
  [/^(weapon_tiering_kill_vfx|v900weapon\.mod_confetti$)/, "Kill effect"],
  // "mod_magazine" holds Backup Mag, which is a mod and not a magazine perk.
  [/^v\d{3}\.weapon\.mod_/, "Mod"],
  [/^weapon_tiering\.plugs/, "Tier upgrade"],
  [/^enhancements\.v2_general$/, "General mod"],
  [/^enhancements\.v2_head$/, "Helmet mod"],
  [/^enhancements\.v2_arms$/, "Gauntlet mod"],
  [/^enhancements\.v2_chest$/, "Chest mod"],
  [/^enhancements\.v2_legs$/, "Leg mod"],
  [/^enhancements\.v2_class_item$/, "Class item mod"],
  [/^enhancements\.artifice$/, "Artifice mod"],
  [/^enhancements\.artifice\.exotic$/, "Artifice upgrade"],
  [/^enhancements\.raid_/, "Raid mod"],
  [/^enhancements\.(season_|activity)/, "Activity mod"],
];
function purpose(s: Socket) {
  if (s.role && !/^(Mod|Perk)$/.test(s.role)) return s.role;
  const empty = s.name.match(/^Empty (.+) Socket$/)?.[1].toLowerCase();
  for (const key of [empty, s.category])
    for (const [pattern, title] of purposes)
      if (key && pattern.test(key)) return title;
}
export function socketTitle(s: Socket) {
  return purpose(s) ?? labelSocket(s);
}
// Sockets with the same key hold the same kind of plug, so two items can be
// compared across them. A loose title such as "Mod" is not proof. Those need
// the same plug category, and a socket without one matches nothing.
function socketKey(s: Socket) {
  if (/^v\d{3}\.weapon\.(mod_|\w+_mods$)/.test(s.category ?? ""))
    return "weapon mod";
  const title = socketTitle(s);
  const loose = purpose(s)
    ? /^(Raid|Activity) mod$/.test(title)
    : /^(Mod|Trait)$/.test(title);
  return !loose ? title : s.category ? "category " + s.category : undefined;
}
export type SocketPair = { key: string; role: string; a?: Plug; b?: Plug };
export function pairSockets(a: Item, b: Item, modsA: Mod[], modsB: Mod[]) {
  // Copies of one item share a socket layout, so position settles it.
  const twins = a.itemHash === b.itemHash;
  const pairs = new Map<string, SocketPair>();
  for (const side of ["a", "b"] as const) {
    const [item, mods] = side === "a" ? [a, modsA] : [b, modsB];
    const seen = new Map<string, number>();
    for (const s of item.sockets) {
      if (!s.isVisible) continue;
      const kind = socketKey(s);
      const n = (seen.get(kind ?? "") ?? 0) + 1;
      if (kind) seen.set(kind, n);
      const key = twins
        ? "socket " + s.index
        : kind
          ? kind + " " + n
          : side + " " + s.index;
      const role = socketTitle(s) + (kind && n > 1 ? " " + n : "");
      pairs.set(key, {
        key,
        role: pairs.get(key)?.role ?? role,
        ...pairs.get(key),
        [side]: choice(s, mods),
      });
    }
  }
  return Array.from(pairs.values());
}
export function socketGroup(s: Socket) {
  const title = socketTitle(s);
  if (title === "Intrinsic") return "Intrinsic";
  if (/^(Shader|Ornament|Kill effect)$/.test(title)) return "Appearance";
  if (/Tracker|Memento/.test(title)) return "Trackers & mementos";
  if (
    /Mod|mod|Artifice|Masterwork|Catalyst|Tuning|Boost|Deepsight|Tier/.test(
      title,
    )
  )
    return "Mods & upgrades";
  return "Perks";
}
const groups = [
  "Perks",
  "Mods & upgrades",
  "Trackers & mementos",
  "Appearance",
];

export function reason(item: Item, s: Socket, p: Plug, next: Mod[]) {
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
function impacts(item: Item, p: Plug) {
  return Object.entries(p.investments ?? {})
    .filter(
      ([h]) => game.stats[+h] && item.stats.some((stat) => stat.hash === +h),
    )
    .map(([h, n]) => ({ hash: +h, n, name: game.stats[+h].name }));
}
const brief = (stat: string) =>
  stat.replace(" Direction", "").replace(" Effectiveness", "");
export const title = (p: Plug) => (p.enhanced ? "Enhanced " : "") + p.name;
export const options = (s: Socket): Plug[] => [
  s,
  ...s.reusablePlugs.filter((a) => a.plugHash !== s.plugHash && a.isVisible),
];

// Arrow keys move within a set of choices. Tab goes on to the next control.
function move(e: KeyboardEvent<HTMLElement>) {
  const dx = (
    { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Record<
      string,
      number
    >
  )[e.key];
  if (!dx || !(e.target instanceof HTMLButtonElement)) return;
  const choices = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>(".plug"),
  );
  const index = choices.indexOf(e.target);
  if (index < 0) return;
  e.preventDefault();
  choices[(index + dx + choices.length) % choices.length].focus();
}
function Face({ plug, round }: { plug: Plug; round?: boolean }) {
  return (
    <span className="plug-face" data-round={round || undefined}>
      <GameImage
        path={plug.icon}
        fallback={
          <span aria-hidden="true">
            {plug.plugHash ? plug.name.slice(0, 2) : "+"}
          </span>
        }
      />
    </span>
  );
}

type Highlight = { index: number; hash: number };
export function useSocketBoard({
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
  const popup = usePlugPopover();
  // Two traits need two names.
  const label = (s: Socket) => {
    const twins = sockets.filter((o) => socketTitle(o) === socketTitle(s));
    return (
      socketTitle(s) +
      (twins.length > 1 && socketTitle(s) !== "Intrinsic"
        ? " " + (twins.indexOf(s) + 1)
        : "")
    );
  };
  const [selection, pin] = useState<Highlight>();
  const [filter, narrow] = useState("");
  const [expanded, open] = useState<number | undefined>(
    sockets.find(
      (s) => s.reusablePlugs.length && socketGroup(s) !== "Appearance",
    )?.index,
  );
  const intrinsic = sockets.filter((s) => socketGroup(s) === "Intrinsic");
  if (!sockets.length)
    return <p className="quiet">No visible sockets reported.</p>;
  const original = catalog ? "Default" : "Installed";
  function detail(s: Socket, p: Plug) {
    const active = choice(s, mods);
    const next = replaceChoice(mods, s, p);
    const why = reason(item, s, p, next);
    const isActive = active.plugHash === p.plugHash;
    return (
      <>
        <PlugDescription item={item} label={label(s)} plug={p} />
        <div className="effect-action">
          {why ? (
            <span className="effect-why">{why}</span>
          ) : isActive ? (
            <span className="effect-state">
              <Check size={14} aria-hidden="true" />
              {p === s ? original : "In preview"}
            </span>
          ) : (
            <button
              className="primary"
              aria-label={(p === s ? "Restore " : "Preview ") + title(p)}
              onClick={() => {
                change(next);
                pin({ index: s.index, hash: p.plugHash });
              }}
            >
              {p === s ? "Restore" : "Preview"}
            </button>
          )}
          {!isActive && active.plugHash !== 0 && (
            <small>Replaces {title(active)}</small>
          )}
        </div>
      </>
    );
  }
  function socketCell(slot: Socket) {
    const plug = choice(slot, mods);
    const role = label(slot);
    const many = options(slot).length > 1;
    const isOpen = many && expanded === slot.index;
    return (
      <PlugButton
        popup={popup}
        detail={() => detail(slot, plug)}
        key={slot.index}
        className="socket-cell"
        data-open={isOpen || undefined}
        data-preview={plug !== slot || undefined}
        aria-expanded={many ? isOpen : undefined}
        aria-label={[
          role,
          plug.plugHash ? title(plug) : "Empty",
          plug !== slot ? "Preview" : "",
          !slot.isEnabled ? "Inactive" : "",
          many ? options(slot).length + " choices" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        onClick={() => {
          pin({ index: slot.index, hash: plug.plugHash });
          narrow("");
          if (many) open(isOpen ? undefined : slot.index);
        }}
      >
        <Face plug={plug} round />
        <span className="socket-text">
          <small>{role}</small>
          <strong>
            {plug.plugHash ? title(plug) : many ? "Choose" : "Empty"}
          </strong>
        </span>
        {many && <ChevronDown size={15} aria-hidden="true" />}
      </PlugButton>
    );
  }
  function alternatives(slot: Socket) {
    const all = options(slot);
    const picked = choice(slot, mods).plugHash;
    const text = filter.trim().toLowerCase();
    const shown = all.filter(
      (p) =>
        !text ||
        (title(p) + " " + (p.description ?? "")).toLowerCase().includes(text),
    );
    const stop =
      shown.find(
        (p) => selection?.index === slot.index && p.plugHash === selection.hash,
      ) ??
      shown.find((p) => p.plugHash === picked) ??
      shown[0];
    return (
      <div className="alternatives">
        <div className="alternatives-head">
          <h4>{label(slot)} choices</h4>
          <span role="status">
            {text ? shown.length + " of " : ""}
            {all.length}
          </span>
          {all.length > 14 && (
            <label className="finder">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label={"Filter " + label(slot) + " choices"}
                placeholder="Filter choices"
                value={filter}
                onChange={(e) => narrow(e.target.value)}
              />
            </label>
          )}
        </div>
        <div className="plug-list" onKeyDown={move}>
          {shown.map((plug) => {
            const blocked = reason(
              item,
              slot,
              plug,
              replaceChoice(mods, slot, plug),
            );
            const isPicked = plug.plugHash === picked;
            const tag =
              plug === slot && plug.plugHash
                ? original
                : isPicked && plug !== slot
                  ? "Preview"
                  : "";
            const effect = impacts(item, plug)
              .slice(0, 3)
              .map((i) => brief(i.name) + " " + formatDelta(i.n))
              .join(", ");
            return (
              <PlugButton
                popup={popup}
                detail={() => detail(slot, plug)}
                key={plug.plugHash}
                className="plug"
                tabIndex={plug === stop ? 0 : -1}
                data-picked={isPicked || undefined}
                data-preview={(isPicked && plug !== slot) || undefined}
                data-blocked={!!blocked || undefined}
                aria-pressed={isPicked}
                aria-label={[
                  plug.plugHash ? title(plug) : "No selection",
                  plug.cost != null ? plug.cost + " energy" : "",
                  effect,
                  tag,
                  blocked,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onClick={() => {
                  pin({ index: slot.index, hash: plug.plugHash });
                }}
              >
                <Face plug={plug} />
                <span className="plug-text">
                  <strong>
                    {plug.plugHash ? title(plug) : "No selection"}
                  </strong>
                  <small>
                    {[
                      plug.cost != null ? plug.cost + " energy" : "",
                      blocked ? "Unavailable" : effect,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                {tag && (
                  <span className="plug-tag">
                    {isPicked && <Check size={12} strokeWidth={3} />}
                    {tag}
                  </span>
                )}
              </PlugButton>
            );
          })}
        </div>
        {!shown.length && <p className="quiet">No choices match.</p>}
      </div>
    );
  }

  return (
    <section className="sockets" aria-label="Perks and mods">
      {intrinsic.map((slot) => {
        const plug = choice(slot, mods);
        return (
          <PlugButton
            popup={popup}
            detail={() => detail(slot, plug)}
            key={slot.index}
            className="intrinsic"
          >
            <Face plug={plug} />
            <span className="socket-text">
              <small>Intrinsic</small>
              <strong>{plug.name}</strong>
            </span>
          </PlugButton>
        );
      })}
      {groups.map((name) => {
        const list = sockets.filter((s) => socketGroup(s) === name);
        const current = list.find((s) => s.index === expanded);
        return (
          list.length > 0 && (
            <div className="socket-group" key={name}>
              <div className="rule">
                <h3>{name}</h3>
                <span>
                  {list.some((s) => choice(s, mods) !== s)
                    ? "Preview"
                    : original}
                </span>
              </div>
              <div className="socket-cells">{list.map(socketCell)}</div>
              {current && options(current).length > 1 && alternatives(current)}
            </div>
          )
        );
      })}
    </section>
  );
}

export function PlugDescription({
  item,
  label,
  plug: p,
}: {
  item: Item;
  label: string;
  plug: Plug;
}) {
  const effects = impacts(item, p);
  return (
    <>
      <div className="effect-title">
        <GameImage path={p.icon} />
        <div>
          <small>
            {label}
            {p.cost != null ? " · " + p.cost + " energy" : ""}
          </small>
          <strong>{p.plugHash ? title(p) : "No selection"}</strong>
        </div>
      </div>
      <div className="effect-body">
        <p>
          {p.description ||
            (!p.plugHash
              ? "Choose an option to see what it does."
              : effects.length
                ? ""
                : "No additional effect reported.")}
        </p>
        {effects.length > 0 && (
          <ul className="impacts" role="list">
            {effects.map(({ hash, n, name }) => (
              <li key={hash}>
                <StatIcon hash={hash} />
                {name} <b>{formatDelta(n)}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
