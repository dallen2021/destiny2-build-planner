import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as KeyPress,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronsUp,
  Expand,
  Pin,
  LockKeyhole,
  LockKeyholeOpen,
  Plus,
  Tags,
  Vault,
  X,
} from "lucide-react";
import type {
  CharacterSummary,
  NormalizedPlug as Plug,
  NormalizedSocket as Socket,
} from "@/lib/destiny/inventory";
import type { GearActionTarget } from "@/lib/destiny/item-actions";
import { failure } from "@/lib/destiny/action-contract";
import { ITEM_TAGS, type ItemTag } from "@/lib/destiny/tags";
import { choice, replaceChoice } from "@/lib/planner/gear";
import { selectedOption, type Item, type Mod } from "@/lib/planner/model";
import { addPicks, overlay, sameMods, touched } from "./draft-changes";
import {
  energyOf,
  nameOwners,
  Speed,
  StatSummary,
  StatTable,
} from "./item-stats";
import {
  champion,
  ChampionIcon,
  ElementIcon,
  isGear,
  TagIcon,
  Tier,
  whereabouts,
} from "./marks";
import {
  describe,
  guardianName,
  obstacle,
  type Move,
  type Moves,
  type Snapshot,
} from "./moves";
import { ClassIcon, GameImage, Icon } from "./parts";
import { PerkIcon } from "./perk-icon";
import {
  options,
  reason,
  socketGroup,
  socketTitle,
  title,
} from "./socket-board";

// Below this width the popup is a sheet from the bottom edge.
const sheet = "(max-width: 1000px)";
export const useSheet = () =>
  useSyncExternalStore(
    (update) => {
      const media = matchMedia(sheet);
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    },
    () => matchMedia(sheet).matches,
    () => false,
  );
// What opens a popup: a tile, a gear slot of the build, gear in its tray.
const openers = ".tile, .slot-open, .open-gear";
// A sync can draw a tile again in another column.
const tileAt = (id: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(openers)).find(
    (t) => t.dataset.id === id,
  );
// Beside the planner's gear, a popup may be this narrow to fit on the right.
const slim = 400;
type Tip = {
  plug: Plug;
  role: string;
  // Installed, planned or available.
  state?: string;
  why?: string;
  at: DOMRect;
};

const covering =
  ".planner-modal[open], .item-screen[open], .item-popup[data-sheet]";
// How the last in-game move went, in the popup or at the foot of the page.
export function MoveNote({
  moves: { move, again, dismiss },
  characters,
  named,
}: {
  moves: Moves;
  characters: CharacterSummary[];
  named?: boolean;
}) {
  // Good news leaves by itself, once no dialog is in front of it. Anything
  // else waits to be read.
  const good = !!move && settledWell(move);
  const leave = useEffectEvent(dismiss);
  // The button pressed is about to go, so focus moves to what holds it.
  function press(e: MouseEvent<HTMLElement>, act: () => void) {
    const box = e.currentTarget.closest<HTMLElement>(".pop-body");
    (box ?? document.getElementById("planner-content"))?.focus({
      preventScroll: true,
    });
    act();
  }
  useEffect(() => {
    if (!good) return;
    const id = setInterval(() => {
      if (!named || !document.querySelector(covering)) leave();
    }, 4000);
    return () => clearInterval(id);
  }, [good, named]);
  if (!move) return null;
  const unsure = move.state === "unsure";
  return (
    <div className="move-note" data-tone={tone(move)}>
      <p>
        {named && <strong>{move.name} · </strong>}
        {describe(move, characters)}
      </p>
      {unsure && <button onClick={(e) => press(e, again)}>Check again</button>}
      {move.failure?.code === "reauth" && (
        <a href="/api/auth/login">Sign in again</a>
      )}
      {(unsure || (move.state === "settled" && !good)) && (
        <button onClick={(e) => press(e, dismiss)}>
          {unsure ? "Carry on" : "Dismiss"}
        </button>
      )}
    </div>
  );
}
// What changes the game stays apart from what only changes this app. While none
// of it works, one line says why and the buttons are folded away.
function MoveGroup({ off, children }: { off?: string; children: ReactNode }) {
  return off ? (
    <details className="pop-moves">
      <summary>
        In game <small>{off}</small>
      </summary>
      {children}
    </details>
  ) : (
    <div className="pop-moves" data-on role="group" aria-label="In-game moves">
      <small aria-hidden="true">In game</small>
      {children}
    </div>
  );
}
const settledWell = (move: Move) => move.state === "settled" && !move.failure;
const tone = ({ state, failure }: Move) =>
  failure || state === "unsure"
    ? "warn"
    : state === "settled"
      ? "good"
      : undefined;

export type PopupActions = {
  issue: string | null;
  tags: ItemTag[];
  toggle?: (tag: ItemTag) => void;
  swap: (picks: Mod[]) => void;
  pin?: () => void;
};
export function ItemPopup({
  item,
  tile,
  anchor,
  characters,
  character,
  active,
  roll,
  inDraft,
  standing,
  buildName,
  identify: placed,
  actions,
  data,
  moves,
  fuel,
  used,
  close,
  compare,
  inspect,
  show,
}: {
  item: Item;
  // The key of its tile, and the tile it was opened from.
  tile: string;
  anchor: HTMLElement;
  characters: CharacterSummary[];
  // The class the open build is for.
  character: number | null;
  // The Guardian picked on the page.
  active: string;
  // The perks this build already plans for this copy.
  roll: Mod[];
  inDraft: boolean;
  // How the optimizer treats it: pinned or excluded.
  standing?: string;
  buildName: string;
  identify: (i: Item) => string;
  actions: (item: Item) => PopupActions;
  // The inventory that in-game moves are planned from.
  data: Snapshot;
  moves: Moves;
  // Gear that could raise this item's Power.
  fuel: Item[];
  used: string[];
  close: () => void;
  // Both keep the perks being tried.
  compare: (picks: Mod[]) => void;
  inspect: (picks: Mod[]) => void;
  show: (item: Item) => void;
}) {
  const identify = nameOwners(placed, characters);
  const box = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const heading = useId();
  const tipId = useId();
  const asSheet = useSheet();
  // What had the focus when the dialog last closed, if that was part of it.
  const held = useRef<Element | null>(null);
  const turned = useRef(false);
  const [picks, setPicks] = useState<Mod[]>([]);
  const [tip, showTip] = useState<Tip>();
  const [pane, open] = useState<"tags" | "fuel">();
  // Why the move just pressed can't be made.
  // It goes as soon as anything it was based on changes.
  const [why, explain] = useState<{
    text: string;
    move?: Move;
    busy?: string;
    data: Snapshot;
  }>();
  const mods = overlay(roll, picks, item);
  const changed = !sameMods(roll, mods);
  const gear = isGear(item);
  const weapon = item.kind === "weapon";
  const { issue, tags, toggle, swap, pin } = actions(item);
  const pinned = standing === "Pinned";
  const type = champion(item);
  const wearer = characters.find((c) => c.classType === item.classType);
  const blocked =
    item.location === "postmaster"
      ? "Collect it from the Postmaster first."
      : issue && item.kind === "armor" && character !== item.classType && wearer
        ? "Switch the build to your " + wearer.className + " first."
        : issue;

  // Turning a tablet or resizing a window switches between the two while it is
  // open. Only a sheet covers the page, so the dialog opens again.
  useLayoutEffect(() => {
    const dialog = box.current!;
    if (asSheet) {
      // The place beside the tile doesn't apply to a sheet.
      dialog.removeAttribute("style");
      dialog.showModal();
    } else dialog.open = true;
    return () => {
      const at = document.activeElement;
      held.current = at === document.body || dialog.contains(at) ? at : null;
      dialog.close();
    };
  }, [asSheet]);

  // Beside its tile. In the inventory that is on the right for the left half of
  // the screen, else on the left. On the planner it is on the right wherever it
  // fits. It moves with the page, and starts fully in view.
  useLayoutEffect(() => {
    const dialog = box.current!;
    const parent = dialog.offsetParent;
    if (asSheet || !parent) return;
    function place() {
      const from = anchor.isConnected ? anchor : tileAt(tile);
      if (!from) return;
      const origin = parent!.getBoundingClientRect();
      // A slot has a second button, which stays clear too.
      const spot = (from.closest(".slot") ?? from).getBoundingClientRect();
      const { clientWidth: w, clientHeight: h } = document.documentElement;
      let right = spot.left + spot.width / 2 < w / 2;
      if (!from.matches(".tile")) {
        const room = w - spot.right - 22;
        right = room >= slim || room >= spot.left - 22;
        dialog.style.maxWidth =
          Math.max(slim, right ? room : spot.left - 22) + "px";
      }
      const width = dialog.offsetWidth;
      const x = Math.max(
        8,
        Math.min(
          w - width - 8,
          right ? spot.right + 14 : spot.left - width - 14,
        ),
      );
      const middle = spot.top + spot.height / 2;
      const y = Math.max(
        8,
        Math.min(h - dialog.offsetHeight - 8, middle - 120),
      );
      dialog.style.left = x - origin.left + "px";
      dialog.style.top = y - origin.top + "px";
      dialog.style.setProperty("--point", middle - y + "px");
      dialog.dataset.side = right ? "right" : "left";
    }
    place();
    window.addEventListener("resize", place);
    // What a move has to say can make it taller.
    const watch =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(place);
    watch?.observe(dialog);
    return () => {
      window.removeEventListener("resize", place);
      watch?.disconnect();
    };
    // A new item object means a sync, which can move the tile.
  }, [anchor, asSheet, pane, item, tile]);

  // After it is placed, so a perk explains itself in the right spot.
  useLayoutEffect(() => {
    const at = held.current;
    if (at) turned.current = true;
    held.current = null;
    // Else the part that scrolls, so Page Down moves the item and not the page.
    (at instanceof HTMLElement && box.current!.contains(at)
      ? at
      : body.current!
    ).focus({ preventScroll: true });
  }, [asSheet]);
  useLayoutEffect(
    () => () => {
      // A click on another control keeps the focus it is about to take.
      if (!held.current) return;
      for (const to of [anchor, tileAt(tile)]) {
        // The page may have been laid out again since the tile was used.
        to?.focus({ preventScroll: !turned.current });
        // A tile in a column that is hidden can't take it.
        if (to && document.activeElement === to) return;
      }
    },
    [anchor, tile],
  );

  const leave = useEffectEvent((e: Event) => {
    const target = e.target as Element;
    if (e instanceof KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) close();
      // Another tile opens in place of this one.
    } else if (!box.current?.contains(target) && !target.closest?.(openers)) {
      // Scrolling now would move what is being pressed from under the pointer.
      turned.current = false;
      close();
    }
  });
  useEffect(() => {
    if (asSheet) return;
    const listen = (e: Event) => leave(e);
    document.addEventListener("pointerdown", listen);
    document.addEventListener("keydown", listen);
    return () => {
      document.removeEventListener("pointerdown", listen);
      document.removeEventListener("keydown", listen);
    };
  }, [asSheet]);

  const sockets = item.sockets.filter((s) => s.isVisible && s.plugHash > 0);
  const perks = sockets.filter((s) => socketGroup(s) === "Perks");
  const extras = sockets.filter(
    (s) => !/^(Perks|Intrinsic)$/.test(socketGroup(s)),
  );
  const intrinsic = sockets.filter((s) => socketGroup(s) === "Intrinsic");
  const archetype =
    item.kind === "armor" ? item.inspector?.archetype : undefined;
  const energy = energyOf(item, mods);
  const set = item.inspector?.setBonus;
  const option = selectedOption(item, mods);
  // Tab past either end goes back to the tile, not to the end of the board.
  function leaveByTab(e: KeyPress) {
    if (e.key !== "Tab" || asSheet) return;
    const stops = box.current!.querySelectorAll<HTMLElement>(
      "button:not(:disabled), a[href], summary",
    );
    const at = document.activeElement;
    if (
      e.shiftKey
        ? at === body.current || at === stops[0]
        : at === stops[stops.length - 1]
    ) {
      e.preventDefault();
      close();
    }
  }

  function hints(plug: Plug, role: string, state?: string, why?: string) {
    const at = (e: { currentTarget: HTMLElement }) =>
      showTip({ plug, role, state, why, at: rect(e.currentTarget) });
    return {
      "aria-describedby": tip?.plug === plug ? tipId : undefined,
      onPointerEnter: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType === "mouse") at(e);
      },
      onPointerLeave: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType === "mouse") showTip(undefined);
      },
      onFocus: at,
      onBlur: () => showTip(undefined),
    };
  }
  // A plug on the copy, one only planned here, or one it could hold.
  const stateOf = (s: Socket, p: Plug, planned = mods) =>
    p.plugHash === s.plugHash
      ? "Installed"
      : choice(s, planned).plugHash !== p.plugHash
        ? "Available"
        : choice(s, roll).plugHash === p.plugHash
          ? "Planned in draft"
          : "Preview";
  function perk(s: Socket, p: Plug) {
    const on = choice(s, mods).plugHash === p.plugHash;
    const next = replaceChoice(mods, s, p);
    const why = on ? "" : reason(item, s, p, next);
    const planned = on && p !== s;
    const role = socketTitle(s);
    const state = why ? undefined : stateOf(s, p);
    return (
      <button
        key={p.plugHash}
        className="pop-perk"
        data-on={on || undefined}
        data-planned={planned || undefined}
        data-enhanced={p.enhanced || undefined}
        aria-pressed={on}
        aria-disabled={!!why || undefined}
        aria-label={[
          title(p),
          p.enhanced && p.name.startsWith("Enhanced ")
            ? "Enhanced version"
            : "",
          planned || p === s ? state : "",
          why,
        ]
          .filter(Boolean)
          .join(" · ")}
        {...hints(p, role, state, why)}
        onClick={(e) => {
          // A tap has no hover, so it also explains the perk.
          showTip({
            plug: p,
            role,
            state: why ? undefined : stateOf(s, p, next),
            why,
            at: rect(e.currentTarget),
          });
          if (!why && !on)
            setPicks(addPicks(picks, touched(mods, next, item), roll, item));
        }}
      >
        <GameImage
          path={p.icon}
          fallback={<span aria-hidden="true">{p.name.slice(0, 2)}</span>}
        />
        {p.enhanced && (
          <svg
            aria-hidden="true"
            className="tier-arrow"
            viewBox="0 0 12 20"
            width="12"
            height="20"
          >
            <path
              fill="currentColor"
              stroke="#131a26"
              d="M0 9 6 0 12 9H8V20H4V9Z"
            />
          </svg>
        )}
      </button>
    );
  }
  const again =
    data.itemActions === "reauth" ? failure("reauth").message : undefined;
  const refusal =
    why &&
    why.move === moves.move &&
    why.busy === moves.busy &&
    why.data === data
      ? why.text
      : moves.move && !settledWell(moves.move)
        ? undefined
        : again;
  // The last move is still told after the server switches moves off.
  const off = data.itemActions === "off" && !moves.move;
  // Why no move works at all, once the last one has been told.
  const noMoves = moves.move
    ? undefined
    : off
      ? item.id.startsWith("sample-")
        ? "Sample gear can’t be moved."
        : "Not switched on yet."
      : again
        ? "Needs a new Bungie sign-in."
        : data.partial
          ? "Inventory is incomplete. Refresh first."
          : undefined;
  const ownerId = item.location === "vault" ? undefined : item.characterId;
  // The Guardian an action goes through when it isn't about one.
  const via = ownerId ?? active;
  const lock = item.missingState
    ? "Lock unknown"
    : item.state.locked
      ? "Unlock"
      : "Lock";
  function move(label: string, target: GearActionTarget, content: ReactNode) {
    const issue = off ? "" : obstacle(item, target, data, moves.busy);
    return (
      <button
        // Not the label. Lock becomes Unlock and must keep its focus.
        key={target.location + target.characterId}
        disabled={off}
        // Stays reachable, so it can say why and keeps focus during a move.
        aria-disabled={!!issue || undefined}
        aria-label={label}
        title={issue || label}
        onClick={() => {
          explain(
            issue
              ? { text: issue, move: moves.move, busy: moves.busy, data }
              : undefined,
          );
          if (!issue) moves.start(item, target);
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <dialog
      ref={box}
      className="item-popup"
      data-sheet={asSheet || undefined}
      data-rarity={item.rarity?.toLowerCase()}
      data-masterwork={(gear && item.state.masterworked) || undefined}
      aria-labelledby={heading}
      onKeyDown={leaveByTab}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (asSheet && e.target === box.current) close();
      }}
    >
      <div className="pop-body" ref={body} tabIndex={-1}>
        <header>
          <Icon item={item} small />
          <div>
            <h2 id={heading}>{item.name}</h2>
            <p>
              {item.family ?? item.slotName}
              {item.inspector?.ammoType && " · " + item.inspector.ammoType}
              {gear && !weapon && " · " + item.className}
            </p>
          </div>
          <span className="pop-power">
            <ChampionIcon type={type} />
            <ElementIcon item={item} />
            {gear && item.power != null && <b>{item.power}</b>}
          </span>
          <button className="pop-close" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
          <p className="pop-place">
            <Tier item={item} />
            {!!item.gearTier && <b>Tier {item.gearTier}</b>}
            <span>
              {[whereabouts(item, identify), standing]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </p>
        </header>
        {asSheet && <StatSummary item={item} mods={mods} />}
        <div className="pop-columns">
          {gear && (
            <aside aria-label="Actions">
              <div className="pop-acts" role="group" aria-label="In this app">
                <small aria-hidden="true">In this app</small>
                {/* First, and on a phone the one that stands out. */}
                <button
                  className={asSheet ? "pop-main" : "pop-details"}
                  onClick={() => inspect(picks)}
                >
                  <Expand size={16} aria-hidden="true" />
                  Full details
                </button>
                {asSheet && inDraft && !changed ? (
                  <p className="pop-state">
                    <Check size={16} aria-hidden="true" />
                    In build
                  </p>
                ) : (
                  <button
                    className={asSheet ? "pop-add" : "pop-main"}
                    disabled={!!issue || !option || (inDraft && !changed)}
                    onClick={() => swap(picks)}
                  >
                    {inDraft && !changed ? (
                      <Check size={16} aria-hidden="true" />
                    ) : (
                      <Plus size={16} aria-hidden="true" />
                    )}
                    {inDraft
                      ? changed
                        ? "Update build"
                        : "In build"
                      : "Add to build"}
                  </button>
                )}
                {changed ? (
                  <small className="pop-preview" role="status">
                    Preview only.
                    <button
                      onClick={() => {
                        // This button goes with the preview.
                        body.current?.focus({ preventScroll: true });
                        setPicks([]);
                      }}
                    >
                      Reset
                    </button>
                  </small>
                ) : (
                  <small>{blocked ?? buildName}</small>
                )}
                <div className="pop-tools">
                  {pin && (
                    <button
                      aria-pressed={pinned}
                      disabled={!!issue && !pinned}
                      onClick={pin}
                    >
                      <Pin size={16} aria-hidden="true" />
                      {pinned ? "Unpin" : "Pin"}
                    </button>
                  )}
                  <button
                    aria-expanded={pane === "tags"}
                    onClick={() => open(pane === "tags" ? undefined : "tags")}
                  >
                    <Tags size={16} aria-hidden="true" />
                    Tag
                  </button>
                  <button onClick={() => compare(picks)}>
                    <ArrowLeftRight size={16} aria-hidden="true" />
                    Compare
                  </button>
                  <button
                    aria-expanded={pane === "fuel"}
                    onClick={() => open(pane === "fuel" ? undefined : "fuel")}
                  >
                    <ChevronsUp size={16} aria-hidden="true" />
                    Infuse
                  </button>
                </div>
              </div>
              <MoveGroup off={noMoves}>
                {move(
                  lock,
                  {
                    location: "lock",
                    characterId: via,
                    locked: !item.state.locked,
                  },
                  <>
                    {item.state.locked ? (
                      <LockKeyhole size={16} aria-hidden="true" />
                    ) : (
                      <LockKeyholeOpen size={16} aria-hidden="true" />
                    )}
                    {lock}
                  </>,
                )}
                {move(
                  "Send to vault",
                  { location: "vault", characterId: via },
                  <>
                    <Vault size={16} aria-hidden="true" /> Vault
                  </>,
                )}
                {(
                  [
                    ["Equip on", "equipped"],
                    ["Pull to", "carried"],
                  ] as const
                ).map(([verb, location]) => (
                  <div key={verb}>
                    <span>{verb}</span>
                    {characters.map((c) => {
                      const name = guardianName(characters, c.id);
                      return move(
                        verb + " " + name,
                        { location, characterId: c.id },
                        <>
                          <ClassIcon cls={c.classType} />
                          <small>{name}</small>
                        </>,
                      );
                    })}
                  </div>
                ))}
                {!off && (
                  // Always here, so screen readers hear what changes in it.
                  <div role="status" className="move-status">
                    {refusal && <p>{refusal}</p>}
                    {!noMoves && refusal && refusal === again && (
                      <a className="move-link" href="/api/auth/login">
                        Sign in again
                      </a>
                    )}
                    {/* A finished move makes way for a newer answer. */}
                    {!(refusal && moves.move?.state === "settled") && (
                      <MoveNote
                        moves={moves}
                        characters={characters}
                        named={moves.move?.id !== item.id}
                      />
                    )}
                  </div>
                )}
              </MoveGroup>
              {noMoves && again && (
                <a className="move-link" href="/api/auth/login">
                  Sign in again
                </a>
              )}
            </aside>
          )}
          <div className="pop-main-column">
            {pane === "tags" && (
              <div className="pop-tags" role="group" aria-label="Tags">
                {ITEM_TAGS.map((tag) => {
                  return (
                    <button
                      key={tag}
                      className="chip"
                      aria-pressed={tags.includes(tag)}
                      disabled={!toggle}
                      onClick={() => toggle?.(tag)}
                    >
                      <TagIcon tag={tag} size={14} />
                      {tag}
                    </button>
                  );
                })}
                <small>Stored on this device only.</small>
              </div>
            )}
            {pane === "fuel" && (
              <div className="pop-fuel" role="group" aria-label="Infusion">
                <p>
                  {item.power == null
                    ? "Bungie sent no Power for this item, so there is nothing to compare."
                    : fuel.length
                      ? "Higher Power gear for this slot. Infuse it in game."
                      : "No higher Power gear found for this slot."}
                </p>
                {fuel.slice(0, 8).map((i) => (
                  <button key={i.id} onClick={() => show(i)}>
                    <Icon item={i} small />
                    <span>
                      <strong>{i.name}</strong>
                      <small>
                        {identify(i)}
                        {i.location === "postmaster" && " · In the Postmaster"}
                        {i.state.locked && " · Locked"}
                      </small>
                    </span>
                    <b>{i.power}</b>
                  </button>
                ))}
                {fuel.length > 8 && <small>{fuel.length - 8} more</small>}
              </div>
            )}
            {!gear && item.stackLimit && (
              <p>
                Stack · {item.quantity.toLocaleString("en")} /{" "}
                {item.stackLimit.toLocaleString("en")}
              </p>
            )}
            {!gear && item.description && <p>{item.description}</p>}
            {gear && (
              <StatTable
                item={item}
                mods={mods}
                compact
                framed={intrinsic.length > 0}
              />
            )}
            {item.tracker && (
              <p className="tracker-reading">
                {item.tracker.label} ·{" "}
                <b>{item.tracker.count.toLocaleString("en")}</b>
              </p>
            )}
            {item.kind === "weapon" && intrinsic.length > 0 && (
              <h3 className="pop-section intrinsic-heading">
                Intrinsic Traits
              </h3>
            )}
            {intrinsic.map((s) => (
              <button
                key={s.index}
                className="pop-frame"
                {...hints(s, "Intrinsic")}
                onClick={(e) =>
                  showTip({
                    plug: s,
                    role: "Intrinsic",
                    at: rect(e.currentTarget),
                  })
                }
              >
                <PerkIcon plug={s} />
                <span>
                  <strong>{title(s)}</strong>
                  {s === intrinsic[0] && <Speed item={item} mods={mods} />}
                </span>
              </button>
            ))}
            {archetype && (
              <div className="pop-frame">
                <GameImage path={archetype.icon} />
                <span>
                  <strong>{archetype.name}</strong>
                  <small>
                    {[archetype.primaryStat, archetype.secondaryStat]
                      .filter(Boolean)
                      .join(", ")}
                  </small>
                </span>
              </div>
            )}
            {item.kind === "weapon" && perks.length > 0 && (
              <h3 className="pop-section">Weapon Perks</h3>
            )}
            {perks.length > 0 && (
              <div className="pop-perks">
                {perks.map((s) => (
                  <div key={s.index} role="group" aria-label={socketTitle(s)}>
                    {options(s).map((p) => perk(s, p))}
                  </div>
                ))}
              </div>
            )}
            {energy && (
              <div>
                <p className="energy-line">
                  <b>Energy</b> {energy.used} used
                  {energy.free != null && " · " + energy.free + " free"}
                </p>
                <div
                  className="pop-energy"
                  role="img"
                  aria-label={
                    energy.used + " of " + energy.capacity + " energy used"
                  }
                >
                  {Array.from({ length: energy.capacity }, (_, i) => (
                    <i key={i} data-on={i < energy.used || undefined} />
                  ))}
                </div>
                {energy.note && <p className="quiet">{energy.note}</p>}
              </div>
            )}
            {item.kind === "weapon" &&
              extras.some((s) => socketGroup(s) === "Mods & upgrades") && (
                <h3 className="pop-section">Weapon Mods</h3>
              )}
            {extras.length > 0 && (
              <div
                className="pop-mods"
                role="group"
                aria-label="Mods and looks"
              >
                {extras.map((s) => (
                  <button
                    key={s.index}
                    data-planned={choice(s, mods) !== s || undefined}
                    aria-label={
                      socketTitle(s) +
                      " · " +
                      title(choice(s, mods)) +
                      " · " +
                      stateOf(s, choice(s, mods))
                    }
                    {...hints(
                      choice(s, mods),
                      socketTitle(s),
                      stateOf(s, choice(s, mods)),
                    )}
                    onClick={(e) =>
                      showTip({
                        plug: choice(s, mods),
                        role: socketTitle(s),
                        state: stateOf(s, choice(s, mods)),
                        at: rect(e.currentTarget),
                      })
                    }
                  >
                    <GameImage path={choice(s, mods).icon} />
                  </button>
                ))}
              </div>
            )}
            {set && (
              <p className="pop-set">
                <strong>{set.name}</strong>
                {set.perks.map((p) => (
                  <span key={p.requiredCount}>
                    <b>{p.requiredCount}</b> {p.name}
                  </span>
                ))}
              </p>
            )}
            {used.length > 0 && (
              <p className="quiet">Saved in {used.join(", ")}</p>
            )}
          </div>
        </div>
      </div>
      {tip && <PerkTip tip={tip} id={tipId} />}
    </dialog>
  );
}
const rect = (e: Element) => e.getBoundingClientRect();

// Fixed, so the scrolling popup never cuts it off.
function PerkTip({ tip, id }: { tip: Tip; id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const { clientWidth: w, clientHeight: h } = document.documentElement;
    const { offsetWidth: width, offsetHeight: height } = el;
    const { left, bottom, top } = tip.at;
    el.style.left =
      Math.max(
        8,
        Math.min(w - width - 8, left + tip.at.width / 2 - width / 2),
      ) + "px";
    el.style.top =
      (bottom + 8 + height < h ? bottom + 8 : Math.max(8, top - height - 8)) +
      "px";
  }, [tip]);
  const text = tip.plug.description?.trim();
  return (
    <div className="perk-tip" role="tooltip" id={id} ref={ref}>
      <strong>{title(tip.plug)}</strong>
      <small>
        {tip.role}
        {tip.state && " · " + tip.state}
        {tip.plug.enhanced &&
          tip.plug.name.startsWith("Enhanced ") &&
          " · Enhanced version"}
      </small>
      {text && <p>{text}</p>}
      {tip.why && <em>{tip.why}</em>}
    </div>
  );
}
