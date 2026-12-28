import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Archive } from "lucide-react";
import { failure } from "@/lib/destiny/action-contract";
import type { CharacterSummary } from "@/lib/destiny/inventory";
import type { ItemDropTarget } from "@/lib/destiny/item-actions";
import type { Item } from "@/lib/planner/model";
import { isGear } from "./marks";
import { guardianName, obstacle, type Snapshot } from "./moves";
import { ClassIcon } from "./parts";

// Picking an item up and dropping it on a Guardian or the vault. A drop only
// asks for the move that the popup's buttons ask for. Nothing here moves gear.

export const vaultId = "vault";
type Box = { left: number; top: number; right: number; bottom: number };
// A place to drop on: a store, or the slot a Guardian has equipped.
export type Zone = { store: string; equip: boolean };
type Area = Zone & Box;
// The first area under the point wins, so the smaller ones come first. One
// without a store takes nothing.
export function areaAt(areas: Area[], x: number, y: number) {
  const area = areas.find(
    (a) => x >= a.left && x <= a.right && y >= a.top && y <= a.bottom,
  );
  return area?.store ? area : undefined;
}
// How far the page scrolls each frame with the pointer near an edge.
export function edgeSpeed(y: number, top: number, bottom: number) {
  const reach = 70;
  const most = 18;
  const into =
    y > bottom - reach
      ? y - (bottom - reach)
      : y >= top && y < top + reach
        ? y - (top + reach)
        : 0;
  const speed = Math.min(1, Math.abs(into) / reach) ** 1.5 * most;
  return Math.sign(into) * Math.ceil(speed);
}
export type Verdict = {
  label: string;
  // Why it can't be dropped there.
  why?: string;
  target: ItemDropTarget;
};
// What a drop would do. Nothing at all where the item already is.
export function judge(
  item: Item,
  { store, equip }: Zone,
  data: Snapshot,
  busy?: string,
): Verdict | undefined {
  const inVault = store === vaultId;
  const here =
    item.location === "vault"
      ? inVault
      : item.location !== "postmaster" && item.characterId === store;
  if (here && (!equip || item.isEquipped)) return;
  const name = guardianName(data.characters, store);
  const target: ItemDropTarget = inVault
    ? { location: "vault", characterId: item.characterId ?? "" }
    : { location: equip ? "equipped" : "carried", characterId: store };
  return {
    label: inVault
      ? "Move to vault"
      : (equip ? "Equip on " : "Move to ") + name,
    target,
    why:
      (data.itemActions === "off"
        ? failure("off").message
        : isGear(item)
          ? obstacle(item, target, data, busy)
          : "Only weapons and armor can be moved here.") || undefined,
  };
}

const lift = 6;
const holdFor = 350;
const same = (a?: Zone, b?: Zone) =>
  a?.store === b?.store && a?.equip === b?.equip;
const boxOf = (el: Element, grow = 0): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return {
    left: left - grow,
    top: top - grow,
    right: right + grow,
    bottom: bottom + grow,
  };
};
type Held = {
  id: string;
  slot: string;
  touch: boolean;
  // Where the dock goes on a narrow screen: away from the finger.
  low: boolean;
};

export function DragLayer({
  board,
  narrow,
  characters,
  data,
  busy,
  find,
  picked,
  drop,
}: {
  board: RefObject<HTMLElement | null>;
  // One column at a time, so the other stores show in a dock.
  narrow: boolean;
  characters: CharacterSummary[];
  data: Snapshot;
  // Why no move can start now.
  busy?: string;
  // The item of a tile, as it is now.
  find: (id: string) => Item | undefined;
  // An item was lifted.
  picked: () => void;
  drop: (item: Item, target: ItemDropTarget) => void;
}) {
  const [held, hold] = useState<Held>();
  const [over, enter] = useState<Zone>();
  const layer = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLElement>(null);
  const areas = useRef<Area[]>([]);
  // Where the pointer is, and how far into the tile it took hold.
  const at = useRef({ x: 0, y: 0, dx: 0, dy: 0 });
  const item = held && find(held.id);
  const verdict = item && over && judge(item, over, data, busy);

  function measure() {
    const root = board.current;
    if (!root || !held) return;
    const { id, slot } = held;
    const { innerHeight: h } = window;
    const on = (el: HTMLElement, equip = false) => ({
      store: el.dataset.store!,
      equip,
    });
    const list: Area[] = [];
    for (const el of layer.current?.querySelectorAll<HTMLElement>(
      ".drop-dock [data-store]",
    ) ?? [])
      list.push({ ...on(el, !!el.dataset.equip), ...boxOf(el) });
    // Only the part that isn't scrolled under the header.
    const { top } = edges();
    const seen = (zone: Zone, el: Element) => {
      const box = boxOf(el, 6);
      if (box.bottom > top)
        list.push({ ...zone, ...box, top: Math.max(top, box.top) });
    };
    const row = Array.from(
      root.querySelectorAll<HTMLElement>(".board-slot"),
    ).find((r) => r.dataset.slot === slot);
    for (const el of row?.querySelectorAll<HTMLElement>(
      ".store:not([data-vault])",
    ) ?? []) {
      const worn = el.querySelector(".worn");
      if (worn?.getClientRects().length) seen(on(el, true), worn);
    }
    // Where it was lifted is no choice, so a slip of the hand moves nothing.
    const home = Array.from(root.querySelectorAll<HTMLElement>(".tile"))
      .find((t) => t.dataset.id === id)
      ?.closest(".store");
    if (home) seen({ store: "", equip: false }, home);
    if (narrow) {
      for (const el of root.querySelectorAll<HTMLElement>(
        ".store-tabs [data-store]",
      ))
        list.push({ ...on(el), ...boxOf(el) });
    } else
      for (const el of root.querySelectorAll<HTMLElement>(
        ".banners .store[data-store]",
      )) {
        const { left, right } = boxOf(el, 10);
        list.push({ ...on(el), left, right, top: 0, bottom: h });
      }
    areas.current = list;
  }
  // The page can only scroll under what is not pinned over it.
  function edges() {
    const { innerHeight: h } = window;
    const header = board.current?.querySelector(".board-top");
    const pinned =
      header && !narrow && getComputedStyle(header).position === "sticky";
    const dock = layer.current?.querySelector(".drop-dock");
    const box = dock?.getBoundingClientRect();
    return {
      top: Math.max(
        0,
        pinned ? header.getBoundingClientRect().bottom : 0,
        box && !held?.low ? box.bottom : 0,
      ),
      bottom: box && held?.low ? box.top : narrow ? h - 58 : h,
    };
  }
  const place = useEffectEvent((moved: boolean) => {
    if (!held) return;
    const { x, y, dx, dy } = at.current;
    if (ghost.current)
      ghost.current.style.transform =
        "translate3d(" +
        (x - dx) +
        "px," +
        (y - dy - (held.touch ? 34 : 0)) +
        "px,0) scale(1.1)";
    // A dock that appears under a resting finger is not a choice yet.
    const next = moved ? areaAt(areas.current, x, y) : undefined;
    enter((now) =>
      same(now, next) ? now : next && { store: next.store, equip: next.equip },
    );
    const box = label.current;
    if (box && !narrow) {
      const left = Math.min(x + 22, window.innerWidth - box.offsetWidth - 10);
      // Above a finger, below a mouse.
      const top = held.touch
        ? Math.max(8, y - dy - 44 - box.offsetHeight)
        : Math.min(y + 26, window.innerHeight - box.offsetHeight - 10);
      box.style.transform = "translate3d(" + left + "px," + top + "px,0)";
    }
  });
  const scroll = useEffectEvent(() => {
    const { top, bottom } = edges();
    const by = edgeSpeed(at.current.y, top, bottom);
    if (!by || !held) return;
    const was = window.scrollY;
    window.scrollBy(0, by);
    if (window.scrollY !== was) measure();
  });
  const release = useEffectEvent((x: number, y: number, moved: boolean) => {
    const zone = moved ? areaAt(areas.current, x, y) : undefined;
    // Judged again, from the inventory as it is now.
    const now = held && find(held.id);
    const last = now && zone && judge(now, zone, data, busy);
    if (last && !last.why) drop(now, last.target);
    return !!last && !last.why;
  });
  const look = useEffectEvent(find);
  const tell = useEffectEvent(picked);

  useEffect(() => {
    const root = board.current;
    if (!root) return;
    type Press = {
      id: string;
      tile: HTMLElement;
      pointer: number;
      touch: boolean;
      x: number;
      y: number;
      timer?: ReturnType<typeof setTimeout>;
    };
    let press: Press | undefined;
    let lifted = false;
    // Far enough from where it was lifted to mean it.
    let moved = false;
    let frame = 0;
    // Set while a click that belongs to a drag may still come.
    let swallow = false;

    const stop = new AbortController();
    const always = { signal: stop.signal };
    function forget() {
      clearTimeout(press?.timer);
      cancelAnimationFrame(frame);
      press = undefined;
      lifted = false;
      moved = false;
    }
    function putDown(dropped: boolean) {
      const copy = ghost.current;
      const tile = press?.tile;
      ghost.current = null;
      delete tile?.dataset.lifted;
      delete root!.dataset.dragging;
      hold(undefined);
      enter(undefined);
      if (!copy) return;
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (calm || !copy.animate) return copy.remove();
      const home = tile?.isConnected && tile.getBoundingClientRect();
      const go = copy.animate(
        dropped || !home
          ? { opacity: 0 }
          : {
              opacity: 0.5,
              transform:
                "translate3d(" + home.left + "px," + home.top + "px,0)",
            },
        { duration: 150, easing: "ease-out" },
      );
      go.onfinish = go.oncancel = () => copy.remove();
    }
    // A cancelled drag still ends in a click when the button comes up.
    const cancel = () => {
      if (lifted) putDown(false);
      forget();
    };
    function begin() {
      if (!press) return;
      const { tile, id, x, y, touch } = press;
      const item = look(id);
      if (!item || !tile.isConnected) return forget();
      lifted = true;
      swallow = true;
      tell();
      const box = tile.getBoundingClientRect();
      const copy = tile.cloneNode(true) as HTMLElement;
      for (const name of ["data-id", "aria-label", "aria-expanded", "title"])
        copy.removeAttribute(name);
      copy.setAttribute("aria-hidden", "true");
      copy.tabIndex = -1;
      copy.classList.add("ghost-tile");
      layer.current!.append(copy);
      ghost.current = copy;
      at.current = { ...at.current, dx: x - box.left, dy: y - box.top };
      tile.dataset.lifted = "";
      root!.dataset.dragging = "";
      try {
        tile.setPointerCapture?.(press.pointer);
      } catch {
        // The pointer is already gone, and its last event ends the drag.
      }
      hold({
        id,
        slot: item.slotName,
        touch,
        low: y < window.innerHeight * 0.4,
      });
      const tick = () => {
        scroll();
        place(moved);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    window.addEventListener("pointerdown", () => (swallow = false), {
      ...always,
      capture: true,
    });
    root.addEventListener(
      "pointerdown",
      (e) => {
        const tile = (e.target as Element).closest<HTMLElement>(".tile");
        if (press || !tile?.dataset.id || !e.isPrimary || e.button) return;
        if (e.ctrlKey || e.metaKey) return;
        const touch = e.pointerType === "touch";
        at.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        press = {
          id: tile.dataset.id,
          tile,
          pointer: e.pointerId,
          touch,
          x: e.clientX,
          y: e.clientY,
          timer: touch ? setTimeout(begin, holdFor) : undefined,
        };
      },
      always,
    );
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!press || e.pointerId !== press.pointer) return;
        // The button came up outside the window.
        if (!press.touch && !e.buttons) return cancel();
        at.current.x = e.clientX;
        at.current.y = e.clientY;
        const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
        if (!lifted && far >= (press.touch ? 10 : lift)) {
          // A finger that moves first is scrolling.
          if (press.touch) return forget();
          begin();
        }
        if (lifted && far >= (press?.touch ? 12 : lift)) moved = true;
      },
      always,
    );
    window.addEventListener(
      "pointerup",
      (e) => {
        if (!press || e.pointerId !== press.pointer) return;
        if (lifted) putDown(release(e.clientX, e.clientY, moved));
        forget();
      },
      always,
    );
    window.addEventListener(
      "pointercancel",
      (e) => {
        if (e.pointerId === press?.pointer) cancel();
      },
      always,
    );
    window.addEventListener("blur", cancel, always);
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || !lifted) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        cancel();
      },
      { ...always, capture: true },
    );
    window.addEventListener(
      "click",
      (e) => {
        // Only the click that ends the drag. One from the keyboard has no
        // detail, and a later one starts with a pointerdown.
        if (!swallow || !e.detail) return;
        swallow = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      { ...always, capture: true },
    );
    // A long press would open the browser's own menu.
    root.addEventListener(
      "contextmenu",
      (e) => {
        if (press?.touch) e.preventDefault();
      },
      always,
    );
    // Not passive, so a lifted item keeps the page still. Without one a swipe
    // scrolls as usual.
    root.addEventListener(
      "touchmove",
      (e) => {
        if (lifted && e.cancelable) e.preventDefault();
      },
      { ...always, passive: false },
    );
    const turn = () => {
      if (lifted) cancel();
    };
    window.addEventListener("resize", turn, always);
    return () => {
      cancel();
      stop.abort();
    };
  }, [board]);

  // The dock has to be on the page before it can be measured.
  const slot = held?.slot;
  const remeasure = useEffectEvent(measure);
  useLayoutEffect(() => {
    if (slot == null) return;
    remeasure();
    const again = () => remeasure();
    window.addEventListener("scroll", again, { passive: true });
    return () => window.removeEventListener("scroll", again);
  }, [slot, narrow]);

  // The equipped slots and tabs belong to the board, so they are marked there.
  const verdictFor = (zone: Zone) =>
    item ? judge(item, zone, data, busy) : undefined;
  const state = (zone: Zone) => {
    const v = verdictFor(zone);
    return !v ? "same" : v.why ? "no" : "ok";
  };
  const stores = [...characters.map((c) => c.id), vaultId];
  const paint = held
    ? stores
        .flatMap((store) =>
          [false, true].map((equip) =>
            equip && store === vaultId ? "" : state({ store, equip }),
          ),
        )
        .join()
    : "";
  const mark = useEffectEvent(() => {
    const root = board.current!;
    const els: HTMLElement[] = [];
    const set = (el: Element | null | undefined, zone: Zone) => {
      if (!(el instanceof HTMLElement)) return;
      el.dataset.drop = state(zone);
      if (same(over, zone)) el.dataset.over = "";
      els.push(el);
    };
    const row = Array.from(
      root.querySelectorAll<HTMLElement>(".board-slot"),
    ).find((r) => r.dataset.slot === slot);
    for (const store of stores) {
      const here = '[data-store="' + store + '"]';
      set(root.querySelector(".store-tabs " + here), { store, equip: false });
      if (store !== vaultId)
        set(row?.querySelector(here + " .worn"), { store, equip: true });
    }
    return () => {
      for (const el of els) {
        delete el.dataset.drop;
        delete el.dataset.over;
      }
    };
  });
  useLayoutEffect(() => {
    if (slot == null) return;
    return mark();
  }, [slot, paint, over]);

  const cell = (
    store: string,
    equip: boolean,
    name: string,
    cls?: number | null,
  ) => (
    <span
      key={store}
      data-store={store}
      data-equip={equip || undefined}
      data-drop={state({ store, equip })}
      data-over={same(over, { store, equip }) || undefined}
    >
      {cls === undefined ? <Archive size={19} /> : <ClassIcon cls={cls} />}
      {name}
    </span>
  );
  return (
    <div className="drag-layer" ref={layer} aria-hidden="true">
      {held && !narrow && (
        <Columns
          board={board}
          stores={stores}
          state={(store) => state({ store, equip: false })}
          over={over?.store}
        />
      )}
      {held && narrow && (
        <div className="drop-dock" data-low={held.low || undefined}>
          <small>Move to</small>
          <div>
            {characters.map((c) =>
              cell(c.id, false, guardianName(characters, c.id), c.classType),
            )}
            {cell(vaultId, false, "Vault")}
          </div>
          <small>Equip on</small>
          <div>
            {characters.map((c) =>
              cell(c.id, true, guardianName(characters, c.id), c.classType),
            )}
          </div>
          <p data-tone={verdict?.why ? "no" : undefined}>
            {verdict
              ? (verdict.why ?? verdict.label)
              : "Drop it on a Guardian or the vault."}
          </p>
        </div>
      )}
      {held && !narrow && (
        <div
          ref={label}
          className="drop-label"
          data-tone={verdict?.why ? "no" : undefined}
          hidden={!verdict}
        >
          <strong>{verdict?.label}</strong>
          {verdict?.why && <span>{verdict.why}</span>}
        </div>
      )}
    </div>
  );
}

// One band of light down each store that takes the item.
function Columns({
  board,
  stores,
  state,
  over,
}: {
  board: RefObject<HTMLElement | null>;
  stores: string[];
  state: (store: string) => string;
  over?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    for (const band of box.current!.children as Iterable<Element>) {
      const el = band as HTMLElement;
      const store = board.current?.querySelector(
        '.banners .store[data-store="' + el.dataset.band + '"]',
      );
      if (!store) continue;
      const { left, width, top } = store.getBoundingClientRect();
      el.style.left = left - 7 + "px";
      el.style.width = width + 14 + "px";
      el.style.top = Math.max(0, top - 5) + "px";
    }
  });
  return (
    <div ref={box}>
      {stores.map((store) => (
        <i
          key={store}
          className="drop-band"
          data-band={store}
          data-drop={state(store)}
          data-over={over === store || undefined}
        />
      ))}
    </div>
  );
}
