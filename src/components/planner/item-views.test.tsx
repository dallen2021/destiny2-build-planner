// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STATS, type Draft, type Item, type Mod } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { Inspector } from "./inspection";
import { ItemPopup } from "./item-popup";
import { Comparison, energyOf } from "./item-stats";
import { Planner } from "./planner";

vi.mock("./stage3d", () => ({ Stage3D: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

let root: Root;
let narrow = false;
const all = <T extends HTMLElement>(selector: string) =>
  Array.from(document.querySelectorAll<T>(selector));
const say = (e?: Element | null) =>
  e?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const text = (selector: string) => say(document.querySelector(selector));
const button = (name: string) =>
  all<HTMLButtonElement>("button").find(
    (b) => (b.getAttribute("aria-label") ?? say(b)) === name,
  )!;
const render = (view: React.ReactNode) => act(async () => root.render(view));
beforeEach(() => {
  narrow = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), {
      matches: narrow && query.includes("max-width"),
    }),
  );
  vi.stubGlobal("scrollTo", () => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const weapon = SAMPLE.items.find(
  (i) => i.kind === "weapon" && i.stats.some((s) => s.name === "Zoom"),
)!;
const armor = SAMPLE.items.find(
  (i) => i.kind === "armor" && i.inspector?.energy,
)!;
const draft = {
  name: "Build",
  selected: {},
  mods: {},
  pins: [],
  excluded: [],
  sets: {},
} as unknown as Draft;
const owner = (i: Item) => (i.location === "vault" ? "Vault" : "Hunter");
const popup = (item: Item, over: object = {}) =>
  render(
    <ItemPopup
      item={item}
      tile={item.id}
      anchor={document.body}
      characters={SAMPLE.characters}
      character={item.classType}
      active={SAMPLE.characters[0].id}
      roll={[]}
      inDraft={false}
      buildName="Build"
      identify={owner}
      actions={() => ({
        issue: null,
        tags: [],
        swap: () => {},
        pin: () => {},
      })}
      data={SAMPLE}
      moves={{ start() {}, again() {}, dismiss() {} }}
      fuel={[]}
      used={[]}
      close={() => {}}
      compare={() => {}}
      inspect={() => {}}
      show={() => {}}
      {...over}
    />,
  );
const page = (item: Item, roll: Mod[] = [], start: Mod[] = []) =>
  render(
    <Inspector
      item={item}
      all={[item]}
      draft={{ ...draft, mods: { [item.id]: roll } }}
      gear={[]}
      start={start}
      close={() => {}}
      identify={owner}
    />,
  );
const compare = (a: Item, b: Item) =>
  render(
    <Comparison
      a={a}
      b={b}
      mods={[]}
      draft={draft}
      identify={owner}
      flip={false}
    />,
  );

it("folds moves that don’t work into one line with the reason", async () => {
  await popup(weapon);
  const line = document.querySelector<HTMLDetailsElement>("details.pop-moves")!;
  expect(line.open).toBe(false);
  expect(say(line.querySelector("summary"))).toBe(
    "In game Sample gear can’t be moved.",
  );
  await popup({ ...weapon, id: "1" });
  expect(text(".pop-moves summary")).toBe("In game Not switched on yet.");
  await popup(
    { ...weapon, id: "1" },
    { data: { ...SAMPLE, itemActions: "ready" } },
  );
  expect(document.querySelector("details.pop-moves")).toBeNull();
  const local = document.querySelector(
    '[role=group][aria-label="In this app"]',
  )!;
  const live = document.querySelector(
    '[role=group][aria-label="In-game moves"]',
  )!;
  expect(say(local)).toMatch(/Add to build.*Compare/);
  expect(say(live)).not.toContain("Compare");
  expect(local.contains(live)).toBe(false);
});

it("has one Full details, right after Close", async () => {
  await popup(weapon);
  const names = all("button").map(
    (b) => b.getAttribute("aria-label") ?? say(b),
  );
  expect(names.slice(0, 2)).toEqual(["Close", "Full details"]);
  expect(names.filter((n) => n === "Full details")).toHaveLength(1);
});

it("shows In build as a status on a phone, under Full details", async () => {
  narrow = true;
  await popup(armor, { inDraft: true });
  expect(button("In build")).toBeUndefined();
  expect(text(".pop-state")).toBe("In build");
  expect(all(".pop-main").map(say)).toEqual(["Full details"]);
  await popup(armor);
  expect(button("Add to build").disabled).toBe(false);
  expect(all(".pop-main").map(say)).toEqual(["Full details"]);
});

it("gives the popup, the page and a comparison the same stats", async () => {
  const read = (rows: string, name: string) =>
    all(rows).map((r) => [
      say(r.querySelector(name)),
      say(r.querySelector("b")),
      r.querySelector<HTMLImageElement>(".stat-glyph img")?.src,
    ]);
  for (const item of [weapon, armor]) {
    await popup(item);
    const small = read(".pop-stats > .measure", "span:nth-child(2)");
    await page(item);
    const full = read(".measures > .measure", "span:nth-child(2)");
    await compare(item, { ...item, id: "2" });
    const pair = read(".compare-stat:not(.compare-key)", "span:nth-child(3)");
    expect(small.length).toBeGreaterThan(5);
    expect(full).toEqual(small);
    expect(pair).toEqual(small);
    if (item !== weapon) continue;
    // The game has no icon for these.
    for (const name of ["Aim Assistance", "Zoom"])
      expect(small.find((r) => r[0] === name)![2]).toBeUndefined();
  }
});

it("keeps one order when only one weapon has a stat", async () => {
  const at = weapon.stats.findIndex((s) => s.name === "Zoom");
  const names = weapon.stats.map((s) => s.name);
  const less = {
    ...weapon,
    id: "2",
    stats: weapon.stats.filter((_, i) => i !== at),
  };
  await compare(less, weapon);
  const rows = all(".compare-stat:not(.compare-key)");
  expect(rows.map((r) => say(r.querySelector("span:nth-child(3)")))).toEqual(
    names,
  );
  // Not sent, so a dash and no difference.
  expect(say(rows[at].querySelector("b"))).toBe("—");
  expect(say(rows[at].querySelector("small"))).toBe("—");
  expect(text(".comparison")).toContain("— Value not available.");
  await compare(weapon, { ...weapon, id: "2" });
  expect(text(".comparison")).not.toContain("Value not available");
});

it("says what A and B are and where each copy is", async () => {
  await compare(
    { ...weapon, location: "postmaster", isEquipped: false },
    { ...weapon, id: "2", location: "vault", isEquipped: false },
  );
  expect(
    all(".pair-head section").map((s) => s.getAttribute("aria-label")),
  ).toEqual([
    "A · " + weapon.name + " · Postmaster · Hunter",
    "B · " + weapon.name + " · Vault",
  ]);
  expect(all(".pair-head small").map(say)).toEqual([
    "Postmaster · Hunter",
    "Vault",
  ]);
  expect(text(".pair-head p")).not.toMatch(/postmaster/i);
});

it("names each active perk beside its column", async () => {
  const slot = weapon.sockets.find((s) => s.category === "frames")!;
  const other = {
    ...slot,
    name: "Other Trait",
    plugHash: 987654,
    canInsert: true,
  };
  const item = {
    ...weapon,
    sockets: weapon.sockets.map((s) =>
      s === slot
        ? { ...s, reusablePlugs: [other], reusablePlugHashes: [987654] }
        : s,
    ),
  };
  const pick = [{ index: slot.index, hash: 987654 }];
  const lines = () => all(".roll-line li").map(say);
  await page(item);
  const columns = all(".perk-column").map((c) => c.getAttribute("aria-label"));
  expect(all(".roll-line small").map(say)).toEqual(columns);
  expect(lines().join()).toContain(slot.name);
  expect(button("Other Trait · Available")).toBeTruthy();
  act(() => root.unmount());
  root = createRoot(document.body.firstElementChild!);
  await page(item, [], pick);
  expect(lines().join()).toContain("Other Trait · Preview");
  act(() => root.unmount());
  root = createRoot(document.body.firstElementChild!);
  await page(item, pick);
  expect(lines().join()).toContain("Other Trait · In draft");
});

it("explains armor energy, and says when the mods in view don’t add up to it", async () => {
  const mod = {
    ...armor.sockets[0],
    index: 90,
    role: undefined,
    name: "Paid Mod",
    plugHash: 5,
    category: "enhancements.v2_head",
    cost: 3 as number | undefined,
    isVisible: true,
    isEnabled: true,
    reusablePlugs: [],
    reusablePlugHashes: [],
  };
  const piece = (used: number, sockets: (typeof mod)[]): Item => ({
    ...armor,
    sockets,
    inspector: { ...armor.inspector, energy: { capacity: 10, used } },
  });
  expect(energyOf(piece(3, [mod]), [])).toEqual({
    capacity: 10,
    used: 3,
    free: 7,
    note: undefined,
  });
  expect(energyOf(piece(9, [mod]), [])!.note).toBe("The mods shown use 3.");
  // Without every cost there is no sum to compare.
  const unknown = { ...mod, index: 91, cost: undefined };
  expect(energyOf(piece(9, [mod, unknown]), [])!.note).toBeUndefined();
  expect(energyOf(weapon, [])).toBeUndefined();

  await popup(piece(9, [mod]));
  expect(text(".energy-line")).toBe("Energy 9 used · 1 free");
  expect(button("Helmet mod · Paid Mod · Installed")).toBeTruthy();
  await page(piece(9, [mod]));
  expect(text(".energy")).toContain("9 of 10 used · 1 free");
  expect(all(".energy .paid")).toHaveLength(9);
});

it("names the states of armor sockets", async () => {
  const slots = armor.sockets.filter((s) => s.reusablePlugs.length > 1);
  expect(slots.length).toBeGreaterThan(0);
  await page(armor);
  expect(all(".socket-key li").map(say)).toEqual([
    "Installed",
    "Available",
    "Draft, planned in this app",
  ]);
});

it("puts the six stats by the name of armor only", async () => {
  await page(armor);
  const line = document.querySelector(".item-identity .stat-summary")!;
  for (const name of STATS) expect(say(line)).toContain(name);
  expect(line.querySelectorAll("li")).toHaveLength(7);
  await page(weapon);
  expect(document.querySelector(".stat-summary")).toBeNull();
  await popup(armor);
  expect(document.querySelector(".stat-summary")).toBeNull();
  act(() => root.unmount());
  root = createRoot(document.body.firstElementChild!);
  narrow = true;
  await popup(armor);
  expect(document.querySelector(".stat-summary")).toBeTruthy();
});

it("gives the focus back to the item when the full page closes", async () => {
  window.history.replaceState(null, "", "/?view=inventory");
  const wait = () => act(async () => new Promise((r) => setTimeout(r, 20)));
  await render(<Planner signedIn={false} accounts={[]} view="inventory" />);
  for (let i = 0; i < 50 && !document.querySelector(".tile"); i++) await wait();
  const tile = all(".tile").find((t) => t.dataset.kind === "weapon")!;
  for (const target of [tile, null]) {
    const b = target ?? button("Full details");
    await act(async () => {
      b.focus();
      b.click();
    });
  }
  expect(document.querySelector(".item-screen")).toBeTruthy();
  await act(async () => button("Close item details").click());
  await wait();
  expect(document.querySelector(".item-screen")).toBeNull();
  expect(document.activeElement).toBe(tile);
});
