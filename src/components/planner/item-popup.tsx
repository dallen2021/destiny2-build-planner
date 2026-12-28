import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as KeyPress,
  type PointerEvent,
} from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronsUp,
  Expand,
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
import { ITEM_TAGS, type ItemTag } from "@/lib/destiny/tags";
import { choice, replaceChoice } from "@/lib/planner/gear";
import { selectedOption, type Item, type Mod } from "@/lib/planner/model";
import { addPicks, overlay, sameMods, touched } from "./draft-changes";
import { Delta, rows } from "./item-stats";
import {
  champion,
  ChampionIcon,
  ElementIcon,
  isGear,
  Season,
  tagIcons,
  Tier,
  whereabouts,
} from "./marks";
import { ClassIcon, GameImage, Icon } from "./parts";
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
// A sync can draw a tile again in another column.
const tileAt = (id: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(".board .tile")).find(
    (t) => t.dataset.id === id,
  );
const rate = /^(Rounds Per Minute|Charge Time|Draw Time|Swing Speed)$/;
const units: Record<string, string> = {
  "Rounds Per Minute": "rpm",
  "Charge Time": "ms charge",
  "Draw Time": "ms draw",
  "Swing Speed": "swing speed",
};

type Tip = { plug: Plug; role: string; why?: string; at: DOMRect };

// How far and to which side a weapon kicks, drawn the way item managers do.
function Recoil({ value }: { value: number }) {
  const lean = Math.sin(((value + 5) * Math.PI) / 10) * (100 - value);
  const angle = (lean * 0.8 * Math.PI) / 180;
  const half = Math.max(0.05, ((100 - value) / 100) * (Math.PI / 2));
  const point = (a: number) => Math.sin(a) + 1 + " " + (1 - Math.cos(a));
  return (
    <svg className="recoil" viewBox="0 0 2 1" aria-hidden="true">
      <path d="M0 1a1 1 0 0 1 2 0z" />
      <path
        d={
          "M1 1L" +
          point(Math.max(-Math.PI / 2, angle - half)) +
          "A1 1 0 0 1 " +
          point(Math.min(Math.PI / 2, angle + half)) +
          "z"
        }
      />
    </svg>
  );
}

function Stats({ item, mods }: { item: Item; mods: Mod[] }) {
  const before = rows(item, []);
  const after = rows(item, mods);
  // "Masterworked: Range" says which bar the masterwork raises.
  const raised = item.masterwork?.name.match(/^Masterworked: (.+)$/)?.[1];
  const shown = after.flatMap((s, i) =>
    rate.test(s.name) ? [] : [{ ...s, was: before[i].value }],
  );
  if (!shown.length) return null;
  return (
    <div className="pop-stats">
      {shown.map((s) => {
        const max = s.maximum || 100;
        const width = (n: number) =>
          Math.max(0, Math.min(100, (n * 100) / max)) + "%";
        // Armor says how much of a stat comes from mods and the masterwork.
        const base = Math.min(s.base ?? s.was, s.was, s.value);
        const bonus = Math.min(s.was, s.value) - base;
        return (
          <div
            key={s.hash}
            data-raised={(raised && s.name.startsWith(raised)) || undefined}
          >
            <span>{s.name}</span>
            <b>{s.unsupported ? "—" : s.value}</b>
            {s.name === "Recoil Direction" ? (
              <Recoil value={s.value} />
            ) : s.display === "number" || s.unsupported ? (
              <span />
            ) : (
              <span className="pop-bar">
                <i style={{ width: width(base) }} />
                <i className="bonus" style={{ width: width(bonus) }} />
                <i
                  className={s.value < s.was ? "loss" : "gain"}
                  style={{ width: width(Math.abs(s.value - s.was)) }}
                />
              </span>
            )}
            <Delta amount={s.unsupported ? 0 : s.value - s.was} />
          </div>
        );
      })}
      {item.kind === "armor" && (
        <div className="pop-total">
          <span>Total</span>
          <b>{shown.reduce((sum, s) => sum + s.value, 0)}</b>
        </div>
      )}
    </div>
  );
}

export type PopupActions = {
  issue: string | null;
  tags: ItemTag[];
  toggle?: (tag: ItemTag) => void;
  swap: (picks: Mod[]) => void;
};
export function ItemPopup({
  item,
  tile,
  anchor,
  characters,
  character,
  roll,
  inDraft,
  standing,
  buildName,
  identify,
  actions,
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
  // The perks this build already plans for this copy.
  roll: Mod[];
  inDraft: boolean;
  // How the optimizer treats it: pinned or excluded.
  standing?: string;
  buildName: string;
  identify: (i: Item) => string;
  actions: (item: Item) => PopupActions;
  // Gear that could raise this item's Power.
  fuel: Item[];
  used: string[];
  close: () => void;
  // Both keep the perks being tried.
  compare: (picks: Mod[]) => void;
  inspect: (picks: Mod[]) => void;
  show: (item: Item) => void;
}) {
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
  const mods = overlay(roll, picks, item);
  const changed = !sameMods(roll, mods);
  const gear = isGear(item);
  const weapon = item.kind === "weapon";
  const { issue, tags, toggle, swap } = actions(item);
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

  // Beside its tile: on the right for the left half of the screen, else on the
  // left. It moves with the page, and starts fully in view.
  useLayoutEffect(() => {
    const dialog = box.current!;
    const parent = dialog.offsetParent;
    if (asSheet || !parent) return;
    function place() {
      const from = anchor.isConnected ? anchor : tileAt(tile);
      if (!from) return;
      const origin = parent!.getBoundingClientRect();
      const spot = from.getBoundingClientRect();
      const { clientWidth: w, clientHeight: h } = document.documentElement;
      const width = dialog.offsetWidth;
      const right = spot.left + spot.width / 2 < w / 2;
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
    return () => window.removeEventListener("resize", place);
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
    } else if (!box.current?.contains(target) && !target.closest?.(".tile")) {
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
  const before = rows(item, []);
  // A second rate counts only where the game gives it a bar.
  const speeds = rows(item, mods).filter(
    (s) => rate.test(s.name) && (s.value || s.unsupported),
  );
  const speed = speeds.filter((s, i) => !i || s.maximum != null);
  const archetype =
    item.kind === "armor" ? item.inspector?.archetype : undefined;
  const energy = item.inspector?.energy;
  const set = item.inspector?.setBonus;
  const option = selectedOption(item, mods);
  const spent =
    energy &&
    (option?.free != null ? energy.capacity - option.free : energy.used);
  // Tab past either end goes back to the tile, not to the end of the board.
  function leaveByTab(e: KeyPress) {
    if (e.key !== "Tab" || asSheet) return;
    const stops = box.current!.querySelectorAll<HTMLElement>(
      "button:not(:disabled)",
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

  function hints(plug: Plug, role: string, why?: string) {
    const at = (e: { currentTarget: HTMLElement }) =>
      showTip({ plug, role, why, at: e.currentTarget.getBoundingClientRect() });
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
  function perk(s: Socket, p: Plug) {
    const on = choice(s, mods).plugHash === p.plugHash;
    const next = replaceChoice(mods, s, p);
    const why = on ? "" : reason(item, s, p, next);
    const planned = on && p !== s;
    const role = socketTitle(s);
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
          planned ? "Preview" : p === s ? "Selected in game" : "",
          why,
        ]
          .filter(Boolean)
          .join(" · ")}
        {...hints(p, role, why)}
        onClick={(e) => {
          // A tap has no hover, so it also explains the perk.
          showTip({ plug: p, role, why, at: rect(e.currentTarget) });
          if (!why && !on)
            setPicks(addPicks(picks, touched(mods, next, item), roll, item));
        }}
      >
        <GameImage
          path={p.icon}
          fallback={<span aria-hidden="true">{p.name.slice(0, 2)}</span>}
        />
        {p.enhanced && <ChevronsUp size={12} aria-hidden="true" />}
      </button>
    );
  }
  const move = (label: string, icon: React.ReactNode) => (
    <button disabled aria-label={label} title={label}>
      {icon}
    </button>
  );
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
          <span className="pop-season" aria-hidden="true">
            <Season item={item} />
          </span>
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
        </header>
        <div className="pop-columns">
          {gear && (
            <aside aria-label="Actions">
              <div className="pop-acts">
                <button
                  className="pop-main"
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
                {changed ? (
                  <small className="pop-preview" role="status">
                    Preview only.
                    <button onClick={() => setPicks([])}>Reset</button>
                  </small>
                ) : (
                  <small>{blocked ?? buildName}</small>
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
                <button onClick={() => inspect(picks)}>
                  <Expand size={16} aria-hidden="true" />
                  Full details
                </button>
              </div>
              <div
                className="pop-moves"
                role="group"
                aria-label="In-game moves"
              >
                {move(
                  item.state.locked ? "Unlock" : "Lock",
                  <>
                    {item.state.locked ? (
                      <LockKeyhole size={16} />
                    ) : (
                      <LockKeyholeOpen size={16} />
                    )}
                    {item.missingState
                      ? "Lock unknown"
                      : item.state.locked
                        ? "Locked"
                        : "Unlocked"}
                  </>,
                )}
                {move(
                  "Send to vault",
                  <>
                    <Vault size={16} /> Vault
                  </>,
                )}
                {["Equip on", "Pull to"].map((verb) => (
                  <div key={verb}>
                    <span>{verb}</span>
                    {characters.map((c) => (
                      <button
                        key={c.id}
                        disabled
                        aria-label={verb + " " + c.className}
                        title={verb + " " + c.className}
                      >
                        <ClassIcon cls={c.classType} />
                      </button>
                    ))}
                  </div>
                ))}
                <small>
                  Not switched on yet. This app can’t move, equip or lock your
                  gear.
                </small>
              </div>
            </aside>
          )}
          <div className="pop-main-column">
            {pane === "tags" && (
              <div className="pop-tags" role="group" aria-label="Tags">
                {ITEM_TAGS.map((tag) => {
                  const Mark = tagIcons[tag];
                  return (
                    <button
                      key={tag}
                      className="chip"
                      aria-pressed={tags.includes(tag)}
                      disabled={!toggle}
                      onClick={() => toggle?.(tag)}
                    >
                      <Mark size={14} aria-hidden="true" />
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
            <p className="pop-place">
              <Tier item={item} />
              {!!item.gearTier && <b>Tier {item.gearTier}</b>}
              <span>
                {[whereabouts(item, identify), standing]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </p>
            {!gear && item.description && <p>{item.description}</p>}
            {gear && <Stats item={item} mods={mods} />}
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
                <GameImage path={s.icon} />
                <span>
                  <strong>{title(s)}</strong>
                  {s === intrinsic[0] &&
                    speed.map((r) => (
                      <small key={r.hash}>
                        {r.unsupported ? "—" : r.value} {units[r.name]}{" "}
                        <Delta
                          amount={
                            r.unsupported
                              ? 0
                              : r.value -
                                (before.find((b) => b.hash === r.hash)?.value ??
                                  r.value)
                          }
                        />
                      </small>
                    ))}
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
            {perks.length > 0 && (
              <div className="pop-perks">
                {perks.map((s) => (
                  <div key={s.index} role="group" aria-label={socketTitle(s)}>
                    {options(s).map((p) => perk(s, p))}
                  </div>
                ))}
              </div>
            )}
            {energy && item.kind === "armor" && (
              <div
                className="pop-energy"
                role="img"
                aria-label={spent + " of " + energy.capacity + " energy used"}
              >
                <b>
                  {spent}/{energy.capacity}
                </b>
                {Array.from({ length: energy.capacity }, (_, i) => (
                  <i key={i} data-on={i < spent! || undefined} />
                ))}
              </div>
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
                      (choice(s, mods) !== s ? " · Planned" : "")
                    }
                    {...hints(choice(s, mods), socketTitle(s))}
                    onClick={(e) =>
                      showTip({
                        plug: choice(s, mods),
                        role: socketTitle(s),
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
      <small>{tip.role}</small>
      {text && <p>{text}</p>}
      {tip.why && <em>{tip.why}</em>}
    </div>
  );
}
