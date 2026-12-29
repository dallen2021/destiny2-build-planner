// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NormalizedPlug as Plug } from "@/lib/destiny/inventory";
import { STATS, type Draft, type Item, type Mod } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { Inspector } from "./inspection";
import { ItemPopup } from "./item-popup";
import { Bar, Comparison, energyOf } from "./item-stats";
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

it("folds the moves when nothing can move, but not over the last result", async () => {
  const gear = { ...weapon, id: "1" };
  const ready = { ...SAMPLE, itemActions: "ready" as const };
  const link = () =>
    all<HTMLAnchorElement>('a[href="/api/auth/login"]').filter(
      (a) => !a.closest("details"),
    );
  await popup(gear, { data: { ...ready, partial: true } });
  expect(text("details.pop-moves summary")).toBe(
    "In game Inventory is incomplete. Refresh first.",
  );
  expect(link()).toHaveLength(0);
  const signIn = { ...ready, itemActions: "reauth" as const };
  await popup(gear, { data: signIn });
  expect(text("details.pop-moves summary")).toBe(
    "In game Needs a new Bungie sign-in.",
  );
  expect(link().map(say)).toEqual(["Sign in again"]);
  expect(all('a[href="/api/auth/login"]')).toHaveLength(1);
  const last = {
    id: "1",
    name: gear.name,
    steps: [],
    confirmed: 0,
    since: null,
    state: "settled",
  };
  for (const data of [signIn, { ...ready, partial: true }]) {
    await popup(gear, {
      data,
      moves: { start() {}, again() {}, dismiss() {}, move: last },
    });
    expect(document.querySelector("details.pop-moves")).toBeNull();
  }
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
    // The popup has the fire rate with the frame.
    if (item === weapon) {
      const [speed] = full.filter(([name]) => name === "Rounds Per Minute");
      await popup(item);
      expect(text(".pop-frame small")).toBe(speed[1] + " rpm");
      small.unshift(speed);
    }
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

it("tells two Guardians of one class apart", async () => {
  const [one, two] = SAMPLE.characters;
  const twins = [
    { ...one, className: "Titan", light: 550 },
    { ...two, className: "Titan", light: 545 },
  ];
  const a = { ...weapon, id: "1", characterId: one.id };
  const b = { ...weapon, id: "2", characterId: two.id };
  const stored = {
    ...weapon,
    id: "3",
    characterId: null,
    location: "vault" as const,
  };
  const places: Record<string, string> = {
    1: "Titan · Copy 1",
    2: "Titan · Copy 2",
    3: "Vault · Copy 3",
  };
  await render(
    <Inspector
      item={a}
      all={[a, b, stored]}
      draft={draft}
      gear={[]}
      compareId="2"
      close={() => {}}
      identify={(i) => places[i.id]}
      characters={twins}
    />,
  );
  const named = ["Titan 550 · Copy 1", "Titan 545 · Copy 2"];
  expect(all(".pair-head small").map(say)).toEqual(named);
  expect(all(".foot-target small").map(say)).toEqual(named);
  expect(all('[aria-label="Comparison gear"] option').map(say)).toEqual([
    "Compare",
    weapon.name + " · Titan 545 · Copy 2",
    weapon.name + " · Vault · Copy 3",
  ]);
});

it("names the Guardian in the popup, its Infuse list and its moves", async () => {
  const [one, two] = SAMPLE.characters;
  const twins = [
    { ...one, className: "Titan", light: 550 },
    { ...two, className: "Titan", light: 545 },
  ];
  const mine = {
    ...weapon,
    id: "1",
    characterId: two.id,
    location: "carried" as const,
    isEquipped: false,
  };
  const better = { ...mine, id: "2", characterId: one.id, power: 999 };
  await popup(mine, {
    characters: twins,
    fuel: [better],
    data: { ...SAMPLE, characters: twins, itemActions: "ready" },
    identify: (i: Item) => "Titan · Copy " + i.id,
  });
  expect(text("header .pop-place")).toContain("Titan 545 · Copy 1");
  expect(document.querySelector("header .tile-icon")).toBeTruthy();
  await act(async () => button("Infuse").click());
  expect(text(".pop-fuel button small")).toContain("Titan 550 · Copy 2");
  expect(say(button("Equip on Titan 550"))).toBe("Titan 550");
  expect(say(button("Pull to Titan 545"))).toBe("Titan 545");
});

const trait = weapon.sockets.find((s) => s.category === "frames")!;
const otherTrait = {
  ...trait,
  name: "Other Trait",
  description: "Does something else.",
  plugHash: 987654,
  canInsert: true,
};
const choosy: Item = {
  ...weapon,
  sockets: weapon.sockets.map((s) =>
    s === trait
      ? { ...s, reusablePlugs: [otherTrait], reusablePlugHashes: [987654] }
      : s,
  ),
};

it("only previews a perk that is tapped", async () => {
  const swap = vi.fn();
  const actions = () => ({ issue: null, tags: [], swap, pin() {} });
  const tap = (name: string) => act(async () => button(name).click());
  await popup(choosy, { actions, inDraft: true });
  await tap("Other Trait");
  expect(text(".perk-tip small")).toContain("Preview");
  expect(text(".pop-preview")).toContain("Preview only.");
  const reset = button("Reset");
  reset.focus();
  await tap("Reset");
  expect(document.activeElement).toBe(document.querySelector(".pop-body"));
  expect(document.querySelector(".pop-preview")).toBeNull();

  const view = (item: Item, tryPiece = () => {}) => (
    <Inspector
      key={item.id}
      item={item}
      all={[item]}
      draft={draft}
      gear={[]}
      current={item}
      close={() => {}}
      identify={owner}
      actions={() => ({ ...actions(), tryPiece })}
    />
  );
  const note = (name: string) =>
    document.getElementById(button(name).getAttribute("aria-describedby")!)!
      .textContent;
  await render(view(choosy));
  expect(say(button("Close item details"))).toBe("Back");
  expect(note("Done")).toBe("No changes to apply");
  expect(text(".perk-effects")).toContain(trait.name);
  await tap("Other Trait · Available");
  expect(text(".perk-effects")).toContain("Does something else.");
  expect(say(button("Discard preview"))).toBe("Discard preview");
  expect(note("Apply preview")).toBe("Goes to the Planner");
  expect(swap).not.toHaveBeenCalled();
  await tap("Undo choice");
  expect(button("Discard preview")).toBeUndefined();
  await tap("Other Trait · Available");
  await tap("Apply preview");
  expect(swap).toHaveBeenCalledExactlyOnceWith([
    { index: trait.index, hash: 987654 },
  ]);
  await render(view(armor));
  expect(note("Try this piece")).toBe("Opens the optimizer");
});

it("says that Done drops the preview on the other copy", async () => {
  const other = { ...choosy, id: "2" };
  await render(
    <Inspector
      item={choosy}
      all={[choosy, other]}
      draft={draft}
      gear={[]}
      current={other}
      compareId="2"
      start={[{ index: trait.index, hash: 987654 }]}
      close={() => {}}
      identify={owner}
      actions={() => ({
        issue: null,
        tags: [],
        swap() {},
        pin() {},
        tryPiece() {},
      })}
    />,
  );
  await act(async () =>
    all<HTMLButtonElement>(".foot-target button")[1].click(),
  );
  const done = button("Done");
  expect(say(button("Discard preview"))).toBe("Discard preview");
  expect(
    document.getElementById(done.getAttribute("aria-describedby")!)!
      .textContent,
  ).toBe("Discards the preview");
});

it("says how many more mods there are, and keeps focus and choice", async () => {
  const own = {
    ...armor.sockets[0],
    index: 0,
    plugHash: 100,
    role: undefined,
    name: "Own Mod",
    category: "enhancements.v2_general",
    cost: 0,
    changes: { Health: 0 },
    investments: {},
    isVisible: true,
    isEnabled: true,
    canInsert: true,
    reusablePlugs: [] as Plug[],
    reusablePlugHashes: [] as number[],
  };
  const pool = Array.from({ length: 12 }, (_, n) => ({
    ...own,
    name: "Mod " + (n + 1),
    plugHash: 101 + n,
  }));
  await page({
    ...armor,
    sockets: [
      {
        ...own,
        reusablePlugs: pool,
        reusablePlugHashes: pool.map((p) => p.plugHash),
      },
    ],
  });
  const more = button("5 more mods");
  expect(say(more)).toBe("+5");
  more.focus();
  await act(async () => more.click());
  expect(document.activeElement).toBe(more);
  const last = all<HTMLButtonElement>(".plug").at(-1)!;
  await act(async () => last.click());
  more.focus();
  await act(async () => more.click());
  expect(document.activeElement).toBe(more);
  expect(more.getAttribute("aria-label")).toBe("5 more mods");
  expect(text(".mod-row")).toBe("+5");
  expect(button("Mod 12 · Preview").getAttribute("aria-pressed")).toBe("true");
});

// jsdom has no layout. Both rules are needed: the first one sets the wrap.
it("doesn’t wrap the column footer of a comparison on a phone", () => {
  const css = readFileSync("src/components/planner/inspect.css", "utf8");
  const wraps = Array.from(
    css.matchAll(/\.paired \.inspect-foot \{\s*flex-wrap: (\w+)/g),
    (m) => m[1],
  );
  expect(wraps).toEqual(["wrap", "nowrap"]);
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
    reusablePlugs: [] as Plug[],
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

  // More than fits leaves nothing to call free.
  await popup(piece(11, [mod]));
  expect(text(".energy-line")).toBe("Energy 11 used");
  await page(piece(11, [mod]));
  expect(text(".energy .rule span")).toBe("11 of 10 used");
  // A plan that no longer fits is not added up beside the count in game.
  const costly = { ...mod, plugHash: 6, cost: 8, canInsert: true };
  const full = piece(10, [{ ...mod, reusablePlugs: [costly] }]);
  expect(energyOf(full, [{ index: 90, hash: 6 }])).toEqual({
    capacity: 10,
    used: 10,
    free: 0,
    note: "In game now. The planned mods don’t fit or can’t be checked.",
  });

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

it("tells a preview from a draft in the key, and calls no empty choice available", async () => {
  const general = (index: number, plugHash: number) => ({
    ...armor.sockets[0],
    index,
    plugHash,
    role: undefined,
    name: plugHash ? "Own Mod" : "",
    category: "enhancements.v2_general",
    cost: 0,
    changes: { Health: 0 },
    investments: {},
    isVisible: true,
    isEnabled: true,
    canInsert: true,
    reusablePlugs: [],
    reusablePlugHashes: [],
  });
  const socket = (index: number, plugHash = 0) => {
    const own = general(index, plugHash);
    const other = { ...own, name: "Other Mod", plugHash: 7 };
    return { ...own, reusablePlugs: [other], reusablePlugHashes: [7] };
  };
  const piece = { ...armor, sockets: [socket(0)] };
  const again = () => {
    act(() => root.unmount());
    root = createRoot(document.body.firstElementChild!);
  };
  const key = () => all(".socket-key li").map(say)[2];
  await page(piece);
  const names = () =>
    all(".mod-square").map((b) => b.getAttribute("aria-label"));
  expect(names()).toEqual(["No general mod", "Other Mod · Available"]);
  again();
  const [first, second] = [0, 1].map((index) => ({ index, hash: 7 }));
  await page(piece, [], [first]);
  expect(key()).toBe("Preview, not saved yet");
  again();
  await page(piece, [first]);
  expect(key()).toBe("Draft, planned in this app");
  again();
  const two = { ...armor, sockets: [socket(0, 3), socket(1, 3)] };
  await page(two, [first], [second]);
  expect(key()).toBe("Draft or preview, not in game");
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

it("distinguishes installed armor contributions without coloring a changed preview as equipped", async () => {
  const stat = {
    ...armor.stats[0],
    display: "bar" as const,
    maximum: 40,
    value: 16,
  };
  const armorParts = { base: 5, mods: 5, tuning: 1, rest: 5 };
  await render(<Bar stat={stat} armorParts={armorParts} />);
  expect(all(".gauge .bonus").map((s) => s.dataset.source)).toEqual([
    "mod",
    "tuning",
    "masterwork",
  ]);
  await render(<Bar stat={stat} armorParts={armorParts} baseline={11} />);
  expect(all(".gauge [data-source]")).toHaveLength(0);
});
