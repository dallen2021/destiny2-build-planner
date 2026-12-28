// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { failure } from "@/lib/destiny/action-contract";
import type { Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { areaAt, DragLayer, edgeSpeed, judge, vaultId } from "./drag-items";
import type { Snapshot } from "./moves";

vi.mock("next/image", () => ({ default: () => null }));

const characters = SAMPLE.characters.map((c, n) => ({
  ...c,
  id: "230584300900000000" + (n + 1),
}));
const [one, two] = characters;
const bucket = 1498876634;
const base = SAMPLE.items.find((i) => i.slotName === "Kinetic Weapons")!;
const make = (change: Partial<Item> = {}): Item => ({
  ...base,
  id: "6917529000000000001",
  itemInstanceId: "6917529000000000001",
  quantity: 1,
  classType: 3,
  rarity: "Legendary",
  characterId: null,
  isEquipped: false,
  location: "vault",
  missingState: undefined,
  slot: { ...base.slot, hash: bucket },
  state: { ...base.state, canEquip: true, canTransfer: true },
  ...change,
});
const snapshot = (item: Item, change: Partial<Snapshot> = {}) =>
  ({
    ...SAMPLE,
    characters,
    membershipId: "4611686018000000001",
    membershipType: 3,
    items: [item],
    itemActions: "ready",
    mintedAt: "2026-12-28T10:00:01.5Z",
    itemSpace: {
      vault: 5,
      carried: Object.fromEntries(
        characters.map((c) => [c.id, { [bucket]: 3 }]),
      ),
    },
    partial: false,
    ...change,
  }) as unknown as Snapshot;
const to = (store: string, equip = false) => ({ store, equip });

it("finds the first area under a point, and none where nothing drops", () => {
  const box = { left: 0, top: 0, right: 100, bottom: 100 };
  const areas = [
    { ...to("a", true), ...box, right: 20, bottom: 20 },
    { ...to(""), ...box, right: 50, bottom: 50 },
    { ...to("a"), ...box },
  ];
  expect(areaAt(areas, 10, 10)).toBe(areas[0]);
  expect(areaAt(areas, 40, 40)).toBeUndefined();
  expect(areaAt(areas, 80, 80)).toBe(areas[2]);
  expect(areaAt(areas, 101, 80)).toBeUndefined();
});

it("scrolls near the edges only, faster further in", () => {
  expect(edgeSpeed(400, 100, 800)).toBe(0);
  expect(edgeSpeed(799, 100, 800)).toBeGreaterThan(edgeSpeed(750, 100, 800));
  expect(edgeSpeed(110, 100, 800)).toBeLessThan(0);
  // Above the header nothing scrolls.
  expect(edgeSpeed(50, 100, 800)).toBe(0);
});

it("names what a drop does, and does nothing where the item is", () => {
  const vaulted = make();
  const data = snapshot(vaulted);
  expect(judge(vaulted, to(vaultId), data)).toBeUndefined();
  expect(judge(vaulted, to(two.id), data)).toEqual({
    label: "Move to " + two.className,
    target: { location: "carried", characterId: two.id },
    why: undefined,
  });
  expect(judge(vaulted, to(two.id, true), data)).toMatchObject({
    label: "Equip on " + two.className,
    target: { location: "equipped", characterId: two.id },
  });
  const carried = make({ location: "carried", characterId: one.id });
  const held = snapshot(carried);
  expect(judge(carried, to(one.id), held)).toBeUndefined();
  expect(judge(carried, to(one.id, true), held)?.why).toBeUndefined();
  expect(judge(carried, to(vaultId), held)).toMatchObject({
    label: "Move to vault",
    target: { location: "vault" },
    why: undefined,
  });
  const worn = make({
    location: "equipped",
    isEquipped: true,
    characterId: one.id,
  });
  expect(judge(worn, to(one.id, true), snapshot(worn))).toBeUndefined();
  expect(judge(worn, to(vaultId), snapshot(worn))?.why).toBeTruthy();
});

it("says why a drop can’t happen", () => {
  const item = make();
  const why = (change: Partial<Snapshot>, busy?: string, i = item) =>
    judge(i, to(two.id), snapshot(i, change), busy)?.why;
  expect(why({ itemActions: "off" })).toBe(failure("off").message);
  expect(why({}, "Wait for it.")).toBe("Wait for it.");
  expect(
    why({
      itemSpace: { vault: 5, carried: { [two.id]: { [bucket]: 0 } } },
    } as Partial<Snapshot>),
  ).toMatch(/room/i);
  expect(why({}, undefined, make({ kind: "ship" }))).toMatch(
    /weapons and armor/,
  );
});

// The pointer, on a board of three columns: two Guardians and the vault.
let root: Root;
let item: Item;
type Spy = Mock<(...args: unknown[]) => void>;
let drop: Spy;
let picked: Spy;
let clicked: Spy;
const rects: Record<string, [number, number, number, number]> = {
  "worn-0": [10, 110, 60, 60],
  "worn-1": [210, 110, 60, 60],
  "banner-0": [0, 0, 190, 40],
  "banner-1": [200, 0, 190, 40],
  "banner-2": [400, 0, 400, 40],
  tile: [450, 200, 60, 60],
  home: [400, 100, 400, 500],
};
function Page({ busy, change }: { busy?: string; change?: Partial<Snapshot> }) {
  const board = useRef<HTMLElement>(null);
  return (
    <section ref={board} onClick={() => clicked()}>
      <div className="banners">
        {[one.id, two.id, vaultId].map((id, n) => (
          <div
            key={id}
            className="store"
            data-store={id}
            data-box={"banner-" + n}
          />
        ))}
      </div>
      <div className="board-slot" data-slot={item.slotName}>
        {[one.id, two.id].map((id, n) => (
          <div key={id} className="store" data-store={id}>
            <div className="worn" data-box={"worn-" + n} />
          </div>
        ))}
        <div className="store" data-vault data-store={vaultId} data-box="home">
          <button className="tile" data-id="t" data-box="tile" />
        </div>
      </div>
      <DragLayer
        board={board}
        narrow={false}
        characters={characters}
        data={snapshot(item, change)}
        busy={busy}
        find={(id) => (id === "t" ? item : undefined)}
        picked={picked}
        drop={drop}
      />
    </section>
  );
}
const show = (props: Parameters<typeof Page>[0] = {}) =>
  act(async () => root.render(<Page {...props} />));
const tile = () => document.querySelector<HTMLElement>(".tile[data-id]")!;
const lifted = () => document.querySelectorAll(".ghost-tile").length;
const label = () =>
  document.querySelector<HTMLElement>(".drop-label:not([hidden])")?.textContent;
const frame = (ms = 40) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
async function send(
  type: string,
  x: number,
  y: number,
  init: PointerEventInit = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
    detail: 1,
    ...init,
  });
  Object.assign(event, {
    pointerId: 1,
    isPrimary: true,
    pointerType: init.pointerType ?? "mouse",
  });
  await act(async () => {
    (type === "pointerdown" ? tile() : window).dispatchEvent(event);
  });
}
// What a browser sends once a button comes up over the tile it went down on.
const release = async (x: number, y: number, init?: PointerEventInit) => {
  await send("pointerup", x, y, init);
  await act(async () => {
    tile().dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
    );
  });
};
async function drag(x: number, y: number) {
  await send("pointerdown", 470, 220);
  await send("pointermove", 460, 220);
  await send("pointermove", x, y);
  await frame();
}

beforeEach(async () => {
  item = make();
  drop = vi.fn();
  picked = vi.fn();
  clicked = vi.fn();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("scrollBy", () => {});
  const box = (el: Element) => {
    const [x, y, w, h] = rects[(el as HTMLElement).dataset.box ?? ""] ?? [];
    return new DOMRect(x, y, w, h);
  };
  vi.stubGlobal(
    "DOMRect",
    class {
      left: number;
      top: number;
      right: number;
      bottom: number;
      constructor(
        x = 0,
        y = 0,
        public width = 0,
        public height = 0,
      ) {
        this.left = x;
        this.top = y;
        this.right = x + width;
        this.bottom = y + height;
      }
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return box(this);
    },
  );
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (
    this: Element,
  ) {
    return ((this as HTMLElement).dataset.box ? [box(this)] : []) as never;
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await show();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("asks for one move when dropped on a Guardian", async () => {
  await drag(300, 400);
  expect(picked).toHaveBeenCalledTimes(1);
  expect(lifted()).toBe(1);
  expect(label()).toBe("Move to " + two.className);
  expect(drop).not.toHaveBeenCalled();
  await release(300, 400);
  await send("pointerup", 300, 400);
  await send("pointercancel", 300, 400);
  await frame();
  expect(drop.mock.calls).toEqual([
    [item, { location: "carried", characterId: two.id }],
  ]);
  expect(clicked).not.toHaveBeenCalled();
  expect(lifted()).toBe(0);
});

it("equips when dropped on the equipped slot", async () => {
  await drag(240, 140);
  expect(label()).toBe("Equip on " + two.className);
  await release(240, 140);
  expect(drop.mock.calls).toEqual([
    [item, { location: "equipped", characterId: two.id }],
  ]);
});

it("leaves a click that hardly moves alone", async () => {
  await send("pointerdown", 470, 220);
  await send("pointermove", 473, 222);
  await release(473, 222);
  expect(clicked).toHaveBeenCalledTimes(1);
  expect(picked).not.toHaveBeenCalled();
  expect(drop).not.toHaveBeenCalled();
});

it("moves nothing on Escape, a cancel, a lost button or its own store", async () => {
  await drag(300, 400);
  await act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(lifted()).toBe(0);
  await release(300, 400);
  await drag(300, 400);
  await send("pointercancel", 300, 400);
  await drag(300, 400);
  await send("pointermove", 300, 401, { buttons: 0 });
  expect(lifted()).toBe(0);
  await release(300, 400);
  await drag(600, 300);
  expect(label()).toBeUndefined();
  await release(600, 300);
  expect(drop).not.toHaveBeenCalled();
  expect(clicked).not.toHaveBeenCalled();
});

it("keeps a slip in the Postmaster from pulling the item", async () => {
  item = make({ location: "postmaster", characterId: two.id });
  await show();
  await drag(500, 220);
  await release(500, 220);
  expect(drop).not.toHaveBeenCalled();
});

it("sends nothing while a move runs, or with moves switched off", async () => {
  await show({ busy: "Wait for the current move to finish." });
  await drag(300, 400);
  expect(label()).toContain("Wait for the current move");
  await release(300, 400);
  await show({ change: { itemActions: "off" } });
  await drag(300, 400);
  expect(label()).toContain(failure("off").message);
  await release(300, 400);
  expect(drop).not.toHaveBeenCalled();
});

it("judges the drop by the inventory at that moment", async () => {
  await drag(300, 400);
  item = make({ location: "carried", characterId: two.id });
  await show();
  await release(300, 400);
  expect(drop).not.toHaveBeenCalled();
});

it("needs a long press on touch, and lets a swipe scroll", async () => {
  const touch = { pointerType: "touch" };
  await send("pointerdown", 470, 220, touch);
  await send("pointermove", 470, 200, touch);
  await frame(400);
  expect(lifted()).toBe(0);
  await send("pointercancel", 470, 200, touch);
  await send("pointerdown", 470, 220, touch);
  await frame(400);
  expect(lifted()).toBe(1);
  const move = new Event("touchmove", { bubbles: true, cancelable: true });
  tile().dispatchEvent(move);
  expect(move.defaultPrevented).toBe(true);
  await send("pointermove", 300, 400, touch);
  await frame();
  await release(300, 400, touch);
  expect(drop).toHaveBeenCalledTimes(1);
  expect(clicked).not.toHaveBeenCalled();
});
