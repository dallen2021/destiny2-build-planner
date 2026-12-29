import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { ItemTag } from "@/lib/destiny/tags";
import {
  armorHashes,
  asset,
  game,
  order,
  selectedRoll,
} from "@/lib/planner/gear";
import { reportedStat, setName, STATS, type Item } from "@/lib/planner/model";
import {
  champion,
  ChampionIcon,
  ElementIcon,
  isGear,
  TagIcon,
  tagOrder,
  Tier,
} from "./marks";
import { GameImage, StatIcon } from "./parts";
import { PerkIcon } from "./perk-icon";
import { pieceTotal } from "./stat-check";
import { frameOf } from "./vault-view";

// A summary of the tile the mouse rests on or the keyboard is at. It only
// repeats what the popup says, so touch and screen readers miss nothing.

const rest = 250;
type Peek = { key: string; name?: string; at: HTMLElement };
export function TilePeek({
  board,
  off,
  find,
  copies,
  tags,
}: {
  board: RefObject<HTMLElement | null>;
  // Something else is open or being moved.
  off: boolean;
  find: (id: string) => Item | undefined;
  copies: (item: Item) => number;
  tags: (item: Item) => ItemTag[];
}) {
  const [peek, show] = useState<Peek>();
  const box = useRef<HTMLDivElement>(null);
  const item = peek && !peek.name ? find(peek.key) : undefined;
  const visible = !off && !!peek && (!!peek.name || (!!item && isGear(item)));
  const quiet = useEffectEvent(
    () => off || "dragging" in (board.current?.dataset ?? {}),
  );
  useEffect(() => {
    const root = board.current;
    if (!root) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let now: HTMLElement | null = null;
    // Pressed tiles stay quiet until the pointer moves on.
    let pressed: HTMLElement | null = null;
    // Where the button went down, and where it came up after a drag. What lies
    // there then was not pointed at.
    let down: { x: number; y: number } | undefined;
    let left: typeof down;
    const away = (e: PointerEvent, from: { x: number; y: number }) =>
      Math.hypot(e.clientX - from.x, e.clientY - from.y) >= 6;
    let hid = 0;
    let shown = false;
    const hide = () => {
      clearTimeout(timer);
      if (shown) hid = performance.now();
      shown = false;
      now = null;
      show(undefined);
    };
    const near = (target: EventTarget | null) =>
      target instanceof Element
        ? target.closest<HTMLElement>(".tile, .tile-family")
        : null;
    function point(at: HTMLElement | null) {
      if (at === now) return;
      const warm = shown || performance.now() - hid < 200;
      hide();
      if (at !== pressed) pressed = null;
      if (!at || at === pressed || quiet()) return;
      now = at;
      const name = at.dataset.name;
      timer = setTimeout(
        () => {
          const { top, bottom } = at.getBoundingClientRect();
          if (quiet() || !at.isConnected) return;
          if (bottom < 0 || top > window.innerHeight) return;
          shown = true;
          show({ key: at.dataset.id ?? "", name, at });
        },
        // Once one is open the next follows at once.
        warm ? 40 : name ? 120 : rest,
      );
    }
    const stop = new AbortController();
    const options = { signal: stop.signal };
    root.addEventListener(
      "pointerover",
      (e) => {
        if (e.pointerType === "mouse" && !e.buttons && !left)
          point(near(e.target));
      },
      options,
    );
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!left || e.buttons || !away(e, left)) return;
        left = undefined;
        const at = near(e.target);
        if (at && root.contains(at)) point(at);
      },
      options,
    );
    window.addEventListener(
      "pointerup",
      (e) => {
        if (down && away(e, down)) left = { x: e.clientX, y: e.clientY };
        down = undefined;
      },
      options,
    );
    root.addEventListener("pointerleave", hide, options);
    root.addEventListener(
      "focusin",
      (e) => {
        const at = near(e.target);
        if (at?.matches(":focus-visible")) point(at);
        else hide();
      },
      options,
    );
    root.addEventListener("focusout", hide, options);
    root.addEventListener(
      "pointerdown",
      (e) => {
        hide();
        pressed = near(e.target);
        down = pressed ? { x: e.clientX, y: e.clientY } : undefined;
        left = undefined;
      },
      options,
    );
    root.addEventListener("click", hide, options);
    window.addEventListener(
      "scroll",
      () => {
        const at = now;
        hide();
        // Reaching a tile by keyboard is often what scrolled the page.
        if (at && at === document.activeElement) point(at);
      },
      { ...options, passive: true },
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [board]);
  // Above its tile, or below when there is no room. Never on it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !peek) return;
    const { left, width, top, bottom } = peek.at.getBoundingClientRect();
    const { clientWidth: w } = document.documentElement;
    const { offsetWidth, offsetHeight } = el;
    const x = left + width / 2 - offsetWidth / 2;
    const above = top - offsetHeight - 9;
    el.style.left = Math.max(8, Math.min(w - offsetWidth - 8, x)) + "px";
    el.style.top = (above < 8 ? bottom + 9 : above) + "px";
  });
  if (!visible) return null;
  return (
    <div
      className="tile-peek"
      ref={box}
      data-rarity={item?.rarity?.toLowerCase()}
      data-plain={!item || undefined}
      aria-hidden="true"
    >
      {item ? (
        <Summary item={item} copies={copies(item)} tags={tags(item)} />
      ) : (
        peek!.name
      )}
    </div>
  );
}

// The stats of a weapon that have an icon in game. Item detail lists them all.
const barStats = (item: Item) =>
  item.stats
    .filter(
      (s) =>
        s.maximum &&
        s.display !== "number" &&
        asset(game.stats[s.hash]?.icon) &&
        !/ Time$/.test(s.name),
    )
    .map((s) => ({ ...s, value: s.value as number | null }));

function Summary({
  item,
  copies,
  tags,
}: {
  item: Item;
  copies: number;
  tags: ItemTag[];
}) {
  const armor = item.kind === "armor";
  const frame = frameOf(item);
  const element = item.damageType.name;
  const perks = armor
    ? []
    : selectedRoll(item).filter(
        // An empty socket is no perk.
        (p) => p.name !== frame?.name && !/^(Default|Empty) /.test(p.name),
      );
  const stats = armor
    ? order.map((n) => ({
        hash: armorHashes[n] as number,
        name: STATS[n] as string,
        value: reportedStat(item, n),
        maximum: item.stats.find((s) => s.hash === armorHashes[n])?.maximum,
      }))
    : barStats(item);
  const total = pieceTotal(stats.map((s) => s.value));
  return (
    <>
      <header>
        <div>
          <strong>{item.name}</strong>
          <small>
            {[item.family ?? item.slotName, armor && item.className]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
        {item.power != null && <b>{item.power}</b>}
      </header>
      <p className="peek-line">
        <Tier item={item} />
        {!!item.gearTier && <span>Tier {item.gearTier}</span>}
        {element && (
          <span>
            <ElementIcon item={item} />
            {element}
          </span>
        )}
        <span>
          <ChampionIcon type={champion(item)} />
          {champion(item)}
        </span>
      </p>
      {frame && (
        <p className="peek-perk">
          {"plugHash" in frame ? (
            <PerkIcon plug={frame} />
          ) : (
            <GameImage path={frame.icon} />
          )}
          {frame.name}
        </p>
      )}
      {perks.map((p) => (
        <p className="peek-perk" key={p.index}>
          <PerkIcon plug={p} />
          {p.name}
        </p>
      ))}
      {stats.length > 0 && (
        <dl>
          {stats.map(({ hash, name, value, maximum }) => (
            <div key={hash}>
              <dt>
                <StatIcon hash={hash} />
                {name}
              </dt>
              <dd>{value ?? "—"}</dd>
              {value !== null && !!maximum && (
                <i>
                  <i
                    style={{
                      width:
                        Math.max(
                          0,
                          Math.min(
                            100,
                            Math.round((value * 1000) / maximum) / 10,
                          ),
                        ) + "%",
                    }}
                  />
                </i>
              )}
            </div>
          ))}
          {armor && (
            <div className="peek-total">
              <dt>{total.label}</dt>
              <dd>{total.value}</dd>
            </div>
          )}
        </dl>
      )}
      {(setName(item) || copies > 1 || tags.length > 0) && (
        <footer>
          {setName(item) && <span>{setName(item)}</span>}
          {copies > 1 && <span>{copies} copies</span>}
          {tagOrder(tags).map((tag) => (
            <span key={tag}>
              <TagIcon tag={tag} size={12} />
              {tag}
            </span>
          ))}
        </footer>
      )}
    </>
  );
}
