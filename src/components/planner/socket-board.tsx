import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronsUp, Search } from "lucide-react";
import type {
  NormalizedPlug as Plug,
  NormalizedSocket as Socket,
} from "@/lib/destiny/inventory";
import {
  canPreviewEnhanced,
  choice,
  formatDelta,
  game,
  labelSocket,
  replaceChoice,
} from "@/lib/planner/gear";
import { selectedOption, type Item, type Mod } from "@/lib/planner/model";
import { PlugButton, usePlugPopover } from "./plug-popover";
import { GameImage, StatIcon } from "./parts";
import { EnhancedMark, PerkIcon } from "./perk-icon";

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
  // Shaped weapons keep theirs in a socket that is only called "Mod".
  [/\.masterworks\.stat\./, "Masterwork"],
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
type Area = "frame" | "perks" | "masterwork" | "mods" | "more";
function area(s: Socket): Area {
  const title = socketTitle(s);
  // Some shaped Exotics choose between intrinsics, so those get a column.
  if (title === "Intrinsic") return options(s).length > 1 ? "perks" : "frame";
  if (socketGroup(s) === "Perks") return "perks";
  if (/^(Masterwork|Catalyst)$/.test(title)) return "masterwork";
  if (/^crafting\./.test(s.category ?? "")) return "more";
  return /mod$|^Artifice|^Tuning$/i.test(title) ? "mods" : "more";
}

export function reason(item: Item, s: Socket, p: Plug, next: Mod[]) {
  if (!s.isEnabled || !p.isEnabled) return "Inactive socket or perk";
  if (p === s) return "";
  if (
    item.location === "catalog" &&
    p.enhanced &&
    !canPreviewEnhanced(item, s.index, p.plugHash)
  )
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
// Golden Tricorn has the word at the end.
const plain = (p: Plug) => p.name.replace(/^Enhanced | Enhanced$/, "");
// Shaped weapons list two masterworks per stat under one name.
const tiered = (p: Plug) =>
  p.name.startsWith("Masterworked: ") &&
  !!p.description?.includes("equal to the weapon's tier");
// A frame keeps one name everywhere. Its card says when it is enhanced.
export const title = (p: Plug) =>
  p.category?.includes("intrinsic")
    ? plain(p)
    : (p.enhanced && plain(p) === p.name ? "Enhanced " : "") +
      p.name +
      (tiered(p) ? " (tiered)" : "");
export const options = (s: Socket): Plug[] => [
  s,
  ...s.reusablePlugs.filter((a) => a.plugHash !== s.plugHash && a.isVisible),
];

const blank = (p: Plug) =>
  !p.plugHash || /^Empty .+ Socket$|^Random Masterwork$/.test(p.name);
// Both versions of a perk in the pool of a definition. "Enhanced Battery" is the
// name of both of its versions, so only the flag tells them apart, and Pulse
// Monitor has two of each, which pair up in the order they are listed.
const base = (p: Plug) => p.name.replace(/ Enhanced$/, "");
const short = (p: Plug) =>
  p.category?.includes("intrinsic") ? plain(p) : base(p);
function versions(item: Item, s: Socket, p: Plug) {
  const same = options(s).filter(
    (o) => o.plugHash && o.category === p.category && base(o) === base(p),
  );
  return {
    normal: same.filter((o) => !o.enhanced),
    // The default can be the enhanced one. It needs no permission.
    better: same.filter(
      (o) =>
        o.enhanced &&
        (o === s || canPreviewEnhanced(item, s.index, o.plugHash)),
    ),
  };
}
const across = (from: Plug[], to: Plug[], p: Plug): Plug | undefined =>
  to[Math.min(from.indexOf(p), to.length - 1)];
// The enhanced version of a perk in the same pool.
export function twinOf(item: Item, s: Socket, p: Plug) {
  if (p.enhanced || !p.plugHash) return;
  if (item.location !== "catalog")
    return options(s).find((o) => o.enhanced && plain(o) === plain(p));
  const { normal, better } = versions(item, s, p);
  return across(normal, better, p);
}
function normalOf(item: Item, s: Socket, p: Plug) {
  if (!p.enhanced || item.location !== "catalog") return;
  const { normal, better } = versions(item, s, p);
  return across(better, normal, p);
}
const perkSlots = (item: Item) =>
  item.sockets.filter((s) => s.isVisible && area(s) === "perks");
// The roll with every perk swapped for its enhanced version, or back. A default
// that is enhanced stays, because the definition has it that way.
export function convertRoll(item: Item, mods: Mod[], enhanced: boolean): Mod[] {
  return perkSlots(item).reduce((roll, s) => {
    const p = choice(s, roll);
    const to = enhanced
      ? twinOf(item, s, p)
      : p === s
        ? undefined
        : normalOf(item, s, p);
    return s.isEnabled && to ? replaceChoice(roll, s, to) : roll;
  }, mods);
}
export const hasEnhanced = (item: Item, mods: Mod[]) =>
  perkSlots(item).some((s) => {
    const p = choice(s, mods);
    return p !== s && p.enhanced;
  });
const enhanceable = (item: Item, s: Socket) =>
  options(s).some((p) => twinOf(item, s, p));
// Tiers 1 to 9 lead to the same masterwork, and a shaped weapon also lists
// masterworks for stats it does not have.
function fits(item: Item, p: Plug) {
  const stat = p.name.match(/^Masterworked: (.+)$/)?.[1];
  const known = Object.keys(p.investments ?? {});
  return (
    !!stat &&
    (item.stats.some((s) => s.name === stat) ||
      (known.length > 0 &&
        known.every((h) => item.stats.some((s) => s.hash === +h))))
  );
}
// The choices worth a circle or a square of their own.
function faces(item: Item, s: Socket, mods: Mod[] = [], enhanced = false) {
  const active = choice(s, mods);
  const mw = socketTitle(s) === "Masterwork";
  const known = new Map<string, Plug>();
  for (const p of options(s)) {
    if (p !== s && p !== active) {
      if (blank(p)) continue;
      if (p.enhanced && item.location === "catalog") continue;
      if (mw && !fits(item, p)) continue;
    }
    const key = [
      p.enhanced,
      title(p),
      p.description,
      JSON.stringify(p.investments),
    ].join("|");
    if (!known.has(key) || p === active) known.set(key, p);
  }
  const plugs = Array.from(known.values());
  if (!enhanced) return plugs;
  // Enhanced versions take the place of the normal ones. A normal perk in use,
  // from a link that mixes both, stays beside its enhanced version.
  const swapped = plugs
    .filter((p) => p === s || !normalOf(item, s, p))
    .flatMap((p) => {
      const twin = twinOf(item, s, p);
      return twin ? (p === active ? [p, twin] : [twin]) : [p];
    });
  return Array.from(new Set([...swapped, active]));
}
export type PerkColumn = { slot: Socket; label: string; plugs: Plug[] };
// One column per perk socket, in the order the game shows them.
export function perkColumns(
  item: Item,
  mods: Mod[] = [],
  enhanced = false,
): PerkColumn[] {
  const slots = perkSlots(item);
  return slots.map((slot) => ({
    slot,
    label: labelIn(slots, slot),
    plugs: faces(item, slot, mods, enhanced),
  }));
}
export const tallest = (columns: { plugs: Plug[] }[]) =>
  ({
    "--tall": Math.max(1, ...columns.map((c) => c.plugs.length)),
  }) as CSSProperties;
// Two traits need two names.
function labelIn(sockets: Socket[], s: Socket) {
  const twins = sockets.filter((o) => socketTitle(o) === socketTitle(s));
  return (
    socketTitle(s) +
    (twins.length > 1 && socketTitle(s) !== "Intrinsic"
      ? " " + (twins.indexOf(s) + 1)
      : "")
  );
}

const reveal = (list: HTMLElement | null) =>
  list?.scrollIntoView?.({ block: "nearest" });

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
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-choice]"),
  );
  const index = choices.indexOf(e.target);
  if (index < 0) return;
  e.preventDefault();
  choices[(index + dx + choices.length) % choices.length].focus();
}
// In the columns, left and right go to the next slot instead.
function moveAcross(e: KeyboardEvent<HTMLElement>) {
  const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
  const column = (e.target as Element).closest?.(".perk-column");
  if (!dx || !column) return;
  const columns = Array.from(e.currentTarget.children);
  const next = columns[columns.indexOf(column) + dx];
  e.preventDefault();
  e.stopPropagation();
  next
    ?.querySelector<HTMLButtonElement>('[data-choice][tabindex="0"]')
    ?.focus();
}
export function Face({ plug, round }: { plug: Plug; round?: boolean }) {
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

const SHORT = 8;

export function useSocketBoard({
  item,
  mods,
  change,
  enhanced = false,
  enhance,
  drafted,
}: {
  item: Item;
  mods: Mod[];
  change: (mods: Mod[]) => void;
  // Shows the enhanced version of every perk that has one.
  enhanced?: boolean;
  // Left out for a copy, which has the perks it has.
  enhance?: (on: boolean) => void;
  // The plugs already planned for this copy.
  drafted?: Mod[];
}) {
  const catalog = item.location === "catalog";
  const sockets = item.sockets.filter((s) => s.isVisible);
  const popup = usePlugPopover();
  const [filter, narrow] = useState("");
  const [expanded, open] = useState<number>();
  const original = catalog ? "Default" : "Installed";
  const inArea = (name: Area) => sockets.filter((s) => area(s) === name);
  const label = (s: Socket) => labelIn(sockets, s);
  // What the socket holds in game, what is only planned in this app, or what is
  // being tried.
  const stateOf = (s: Socket, p: Plug) =>
    p === s
      ? original
      : drafted && choice(s, drafted).plugHash === p.plugHash
        ? "In draft"
        : "Preview";
  // One word for a group of sockets with a change.
  const changeIn = (slots: Socket[]) => {
    const words = slots
      .map((s) => stateOf(s, choice(s, mods)))
      .filter((w) => w !== original);
    return words.includes("Preview") ? "Preview" : words[0];
  };
  // Both look the same on a socket, so the key names the one on screen.
  const planned = sockets.map((s) => stateOf(s, choice(s, mods)));
  const keyed = !planned.includes("Preview")
    ? "Draft, planned in this app"
    : planned.includes("In draft")
      ? "Draft or preview, not in game"
      : "Preview, not saved yet";
  const blockedBy = (s: Socket, p: Plug) =>
    reason(item, s, p, replaceChoice(mods, s, p));
  function pick(s: Socket, p: Plug) {
    if (choice(s, mods).plugHash === p.plugHash || blockedBy(s, p)) return;
    change(replaceChoice(mods, s, p));
  }
  function expand(s?: Socket) {
    narrow("");
    open(s && s.index !== expanded ? s.index : undefined);
  }
  function detail(s: Socket, p: Plug) {
    const why = blockedBy(s, p);
    const isActive = choice(s, mods).plugHash === p.plugHash;
    const isOriginal = p === s;
    return (
      <>
        <PlugDescription
          item={item}
          label={label(s)}
          plug={p}
          twin={twinOf(item, s, p)}
          normal={normalOf(item, s, p)}
        />
        <p className="effect-action">
          {why ? (
            <span className="effect-why">{why}</span>
          ) : isActive ? (
            <>
              <Check size={14} aria-hidden="true" />
              {stateOf(s, p)}
              {!isOriginal && s.plugHash !== 0 && (
                <small>Replaces {title(s)}</small>
              )}
            </>
          ) : isOriginal ? (
            original + ". Select to restore."
          ) : (
            "Select to preview"
          )}
        </p>
      </>
    );
  }
  // What a choice says about itself besides its name.
  function facts(slot: Socket, plug: Plug) {
    const picked = choice(slot, mods).plugHash === plug.plugHash;
    const isOriginal = plug === slot;
    const blocked = blockedBy(slot, plug);
    const effect = impacts(item, plug)
      .slice(0, 3)
      .map((i) => brief(i.name) + " " + formatDelta(i.n))
      .join(", ");
    const tag =
      isOriginal && plug.plugHash
        ? original
        : picked && !isOriginal
          ? stateOf(slot, plug)
          : "";
    return { picked, isOriginal, blocked, effect, tag };
  }
  // One circle or square that is a choice by itself.
  function face(slot: Socket, plug: Plug, stop: boolean, round: boolean) {
    const { picked, isOriginal, blocked, effect, tag } = facts(slot, plug);
    return (
      <PlugButton
        popup={popup}
        detail={() => detail(slot, plug)}
        key={plug.plugHash}
        className={round ? "perk" : "mod-square"}
        tabIndex={stop ? 0 : -1}
        data-choice=""
        data-picked={picked || undefined}
        data-original={isOriginal || undefined}
        data-preview={(picked && !isOriginal) || undefined}
        data-enhanced={(round && plug.enhanced) || undefined}
        data-blocked={!!blocked || undefined}
        aria-pressed={picked}
        aria-label={[
          plug.plugHash ? title(plug) : "No " + label(slot).toLowerCase(),
          // Both versions of these have the same name.
          plug.enhanced && plug.name.startsWith("Enhanced ")
            ? "Enhanced version"
            : "",
          effect,
          tag || (blocked || catalog || isOriginal ? "" : "Available"),
          blocked,
        ]
          .filter(Boolean)
          .join(" · ")}
        onClick={() => pick(slot, plug)}
      >
        <Face plug={plug} round={round} />
        {(plug.enhanced || tiered(plug)) && <EnhancedMark />}
        {picked && (
          <Check
            className="perk-check"
            size={11}
            strokeWidth={3.5}
            aria-hidden="true"
          />
        )}
      </PlugButton>
    );
  }
  // The stop for Tab is the choice in use.
  function set(slot: Socket, plugs: Plug[], round: boolean) {
    const picked = choice(slot, mods).plugHash;
    const stop = plugs.find((p) => p.plugHash === picked) ?? plugs[0];
    return plugs.map((p) => face(slot, p, p === stop, round));
  }
  // A socket that shows only what it holds. More than one choice opens a list.
  function cell(slot: Socket, square: boolean) {
    const plug = choice(slot, mods);
    const many = options(slot).length > 1;
    const isOpen = many && expanded === slot.index;
    return (
      <PlugButton
        popup={popup}
        detail={() => detail(slot, plug)}
        key={slot.index}
        className={square ? "mod-square" : "socket-cell"}
        data-open={isOpen || undefined}
        data-preview={plug !== slot || undefined}
        data-empty={blank(plug) || undefined}
        aria-expanded={many ? isOpen : undefined}
        aria-label={[
          label(slot),
          plug.plugHash ? title(plug) : "Empty",
          plug.cost != null ? plug.cost + " energy" : "",
          plug !== slot ? stateOf(slot, plug) : "",
          !slot.isEnabled ? "Inactive" : "",
          many ? options(slot).length + " choices" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        onClick={() => many && expand(slot)}
      >
        <Face plug={plug} />
        {square ? (
          <>
            {!!plug.cost && <b className="mod-cost">{plug.cost}</b>}
            {many && (
              <ChevronDown
                className="mod-open"
                size={12}
                strokeWidth={3}
                aria-hidden="true"
              />
            )}
          </>
        ) : (
          <>
            <span className="socket-text">
              <small>{label(slot)}</small>
              <strong>
                {plug.plugHash ? title(plug) : many ? "Choose" : "Empty"}
              </strong>
            </span>
            {many && <ChevronDown size={15} aria-hidden="true" />}
          </>
        )}
      </PlugButton>
    );
  }
  function alternatives(slot: Socket) {
    const all = options(slot).filter(
      (p) => p === slot || socketTitle(slot) !== "Masterwork" || !blank(p),
    );
    const picked = choice(slot, mods).plugHash;
    const text = filter.trim().toLowerCase();
    const shown = all.filter(
      (p) =>
        !text ||
        (title(p) + " " + (p.description ?? "")).toLowerCase().includes(text),
    );
    const stop = shown.find((p) => p.plugHash === picked) ?? shown[0];
    return (
      <div className="alternatives" ref={reveal} key={slot.index}>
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
            const { picked, isOriginal, blocked, effect, tag } = facts(
              slot,
              plug,
            );
            return (
              <PlugButton
                popup={popup}
                detail={() => detail(slot, plug)}
                key={plug.plugHash}
                className="plug"
                tabIndex={plug === stop ? 0 : -1}
                data-choice=""
                data-picked={picked || undefined}
                data-preview={(picked && plug !== slot) || undefined}
                data-blocked={!!blocked || undefined}
                aria-pressed={picked}
                aria-label={[
                  plug.plugHash ? title(plug) : "No selection",
                  plug.cost != null ? plug.cost + " energy" : "",
                  effect,
                  tag || (blocked || catalog || isOriginal ? "" : "Available"),
                  blocked,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onClick={() => pick(slot, plug)}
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
                    {picked && <Check size={12} strokeWidth={3} />}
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
  // The open list goes under the row its socket is in.
  const listFor = (slots: Socket[]) => {
    const slot = slots.find((s) => s.index === expanded);
    return slot && options(slot).length > 1 ? alternatives(slot) : null;
  };
  const chosen = (s: Socket) => {
    const plug = choice(s, mods);
    if (blank(plug)) return "None";
    return title(plug).replace(/^Masterworked: /, "");
  };
  // One socket shows its choices in a row, several show what each one holds. The
  // list is a sibling, so it can use the full width under the columns.
  function squares(name: string, slots: Socket[]) {
    if (!slots.length) return null;
    const single = slots.length === 1 ? slots[0] : undefined;
    const all = single ? faces(item, single, mods) : [];
    const picked = single && choice(single, mods).plugHash;
    const long = all.length > SHORT + 1;
    const noun = name === "Mods" ? "mods" : name.toLowerCase() + " choices";
    const shown = long ? all.slice(0, SHORT) : all;
    if (!shown.some((p) => p.plugHash === picked))
      shown.splice(-1, 1, ...all.filter((p) => p.plugHash === picked));
    return (
      <>
        <div className="socket-group rise">
          <div className="rule">
            <h3>{name}</h3>
            {single ? (
              <span data-preview={choice(single, mods) !== single || undefined}>
                {chosen(single)}
              </span>
            ) : (
              changeIn(slots) && <span data-preview="">{changeIn(slots)}</span>
            )}
          </div>
          {single ? (
            <div
              className="mod-row"
              role="group"
              aria-label={name}
              onKeyDown={move}
            >
              {set(single, shown, false)}
              {long && (
                <button
                  className="mod-more"
                  aria-expanded={expanded === single.index}
                  aria-label={
                    expanded === single.index
                      ? "Less, close the list of " + noun
                      : all.length - shown.length + " more " + noun
                  }
                  onClick={() => expand(single)}
                >
                  {expanded === single.index
                    ? "Less"
                    : "+" + (all.length - shown.length)}
                </button>
              )}
            </div>
          ) : (
            <div className="mod-row" role="group" aria-label={name}>
              {slots.map((s) => cell(s, true))}
            </div>
          )}
        </div>
        {listFor(slots)}
      </>
    );
  }
  const frames = inArea("frame");
  const columns = perkColumns(item, mods, enhanced);
  // Beside short columns there is room to say what the main perks do.
  const effects =
    item.kind === "weapon" &&
    !catalog &&
    columns.every((c) => c.plugs.length <= 5)
      ? [
          ...(item.rarity === "Exotic" ? frames : []),
          ...columns
            .filter((c) => /^(Intrinsic|Trait)/.test(c.label))
            .map((c) => choice(c.slot, mods)),
        ].filter((p) => !blank(p) && p.description?.trim())
      : [];
  const lifts = columns.filter((c) => enhance && enhanceable(item, c.slot));
  const more = inArea("more");
  const frameButton = (slot: Socket, className: string) => (
    <PlugButton
      popup={popup}
      detail={() => (
        <PlugDescription item={item} label={label(slot)} plug={slot} />
      )}
      key={slot.index}
      className={className}
    >
      <PerkIcon plug={slot} />
      <span>{title(slot)}</span>
    </PlugButton>
  );
  return {
    // Weapons name their frame beside the title.
    frame:
      item.kind === "weapon"
        ? frames.map((s) => frameButton(s, "spec frame"))
        : null,
    board: sockets.length ? (
      <section className="sockets" aria-label="Perks and mods">
        {item.kind === "armor" &&
          frames.map((s) => (
            <div className="intrinsic rise" key={s.index}>
              <Face plug={s} />
              <div>
                <strong>{title(s)}</strong>
                {s.description && <p>{s.description}</p>}
              </div>
            </div>
          ))}
        {columns.length > 0 && (
          <div className="socket-group perk-group rise">
            <div className="rule">
              <h3>Perks</h3>
              {changeIn(columns.map((c) => c.slot)) ? (
                <span data-preview="">
                  {changeIn(columns.map((c) => c.slot))}
                </span>
              ) : (
                <span>{original}</span>
              )}
              {lifts.length > 0 ? (
                <>
                  <button
                    className="enhance"
                    role="switch"
                    aria-checked={enhanced}
                    title="Use the enhanced version of every perk that has one"
                    onClick={() => enhance?.(!enhanced)}
                  >
                    <ChevronsUp size={15} aria-hidden="true" /> Enhanced
                    <i aria-hidden="true" />
                  </button>
                  <span className="enhance-note" role="status">
                    {enhanced && !lifts.some((c) => /Trait/.test(c.label))
                      ? "No enhanced traits listed"
                      : ""}
                  </span>
                </>
              ) : (
                enhance &&
                columns.some((c) => c.plugs.length > 1) && (
                  <span>No enhanced perks listed</span>
                )
              )}
            </div>
            <div
              className="perk-columns"
              onKeyDown={moveAcross}
              style={tallest(columns)}
            >
              {columns.map(({ slot, label, plugs }) => (
                <div
                  className="perk-column"
                  role="group"
                  aria-label={label}
                  key={slot.index}
                  onKeyDown={move}
                >
                  <small aria-hidden="true">{label}</small>
                  <div>{set(slot, plugs, true)}</div>
                </div>
              ))}
            </div>
            {effects.length > 0 && (
              <ul
                className="perk-effects"
                role="list"
                aria-label="Perk effects"
              >
                {effects.map((p) => (
                  <li key={p.plugHash}>
                    <PerkIcon plug={p} />
                    <div>
                      <strong>{title(p)}</strong>
                      <p>{p.description?.trim()}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {columns.some((c) => !blank(choice(c.slot, mods))) && (
          // Each name beside the name of its column.
          <ul className="roll-line rise" role="list" aria-label="Active perks">
            {columns
              .filter((c) => !blank(choice(c.slot, mods)))
              .map(({ slot, label }) => {
                const plug = choice(slot, mods);
                return (
                  <li
                    key={slot.index}
                    data-preview={plug !== slot || undefined}
                  >
                    <small>{label}</small>
                    <span>
                      {plug.enhanced && (
                        <ChevronsUp size={14} aria-label="Enhanced" />
                      )}
                      {short(plug)}
                      {plug !== slot && " · " + stateOf(slot, plug)}
                    </span>
                  </li>
                );
              })}
          </ul>
        )}
        {squares("Masterwork", inArea("masterwork"))}
        {squares("Mods", inArea("mods"))}
        {item.kind === "armor" &&
          !catalog &&
          inArea("mods").some((s) => options(s).length > 1) && (
            <ul className="socket-key" role="list" aria-label="Socket states">
              <li>
                <i data-state="installed">
                  <Check size={9} strokeWidth={4} aria-hidden="true" />
                </i>
                Installed
              </li>
              <li>
                <i /> Available
              </li>
              <li>
                <i data-state="draft">
                  <Check size={9} strokeWidth={4} aria-hidden="true" />
                </i>
                {keyed}
              </li>
            </ul>
          )}
        {more.length > 0 && (
          <details className="fold rise">
            <summary>
              More sockets <small>{more.length}</small>
            </summary>
            <div className="socket-cells">
              {more.map((s) => cell(s, false))}
            </div>
            {listFor(more)}
          </details>
        )}
      </section>
    ) : (
      <p className="quiet">No visible sockets reported.</p>
    ),
  };
}

export function PlugDescription({
  item,
  label,
  plug: p,
  twin,
  normal,
}: {
  item: Item;
  label: string;
  plug: Plug;
  twin?: Plug;
  // The perk this one is the enhanced version of.
  normal?: Plug;
}) {
  const effects = impacts(item, p);
  const better = twin && impacts(item, twin);
  const gains = normal && impacts(item, gainOver(normal, p));
  return (
    <>
      <div className="effect-title">
        <PerkIcon plug={p} />
        <div>
          <strong>{p.plugHash ? title(p) : "No selection"}</strong>
          {item.tracker?.index === p.index &&
            item.sockets.some(
              (s) => s.index === p.index && s.plugHash === p.plugHash,
            ) && (
              <p>
                {item.tracker.label} · {item.tracker.count.toLocaleString("en")}
              </p>
            )}
          <small>
            {label}
            {p.cost != null ? " · " + p.cost + " energy" : ""}
            {p.enhanced ? " · Enhanced" : ""}
          </small>
        </div>
      </div>
      <div className="effect-body">
        <p>
          {p.description ||
            (!p.plugHash
              ? "Nothing selected in this socket."
              : effects.length
                ? ""
                : "No additional effect reported.")}
        </p>
        <Impacts list={effects} />
      </div>
      {normal && gains && (
        <div className="effect-enhanced">
          <strong>
            <ChevronsUp size={14} aria-hidden="true" /> Compared with{" "}
            {title(normal)}
          </strong>
          <Impacts list={gains} />
          {!gains.length && (
            <p>
              {p.description === normal.description
                ? "No difference reported."
                : "Same stats. Only the effect changes."}
            </p>
          )}
        </div>
      )}
      {twin && better && (
        <div className="effect-enhanced">
          <strong>
            <ChevronsUp size={14} aria-hidden="true" /> Enhanced
          </strong>
          {twin.description && twin.description !== p.description && (
            <p>{twin.description}</p>
          )}
          <Impacts list={better} />
          {twin.description === p.description && !better.length && (
            <p>No difference reported.</p>
          )}
        </div>
      )}
    </>
  );
}
function gainOver(from: Plug, to: Plug): Plug {
  const investments = { ...to.investments };
  for (const [hash, n] of Object.entries(from.investments ?? {}))
    investments[+hash] = (investments[+hash] ?? 0) - n;
  for (const hash of Object.keys(investments))
    if (!investments[+hash]) delete investments[+hash];
  return { ...to, investments };
}
function Impacts({ list }: { list: ReturnType<typeof impacts> }) {
  return list.length ? (
    <ul className="impacts" role="list">
      {list.map(({ hash, n, name }) => (
        <li key={hash} data-loss={n < 0 || undefined}>
          <StatIcon hash={hash} />
          {name} <b>{formatDelta(n)}</b>
        </li>
      ))}
    </ul>
  ) : null;
}
