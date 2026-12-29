// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STATS, type Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { ItemPopup } from "./item-popup";
import { champion } from "./marks";
import { Planner } from "./planner";

vi.mock("./stage3d", () => ({ Stage3D: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

let root: Root;
let narrow: boolean;
let screens: EventTarget[];
let items: Item[];
let calls: string[];
let sync: object;
const all = <T extends HTMLElement>(selector: string) =>
  Array.from(document.querySelectorAll<T>(selector));
const popup = () => document.querySelector<HTMLDialogElement>(".item-popup");
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ") ?? "";
const wait = (ms = 5) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
const button = (name: string, within: ParentNode = document) => {
  const found = Array.from(within.querySelectorAll("button")).find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent!.trim()) === name,
  );
  if (!found) throw Error("No button " + name);
  return found;
};
const click = (target: HTMLElement) =>
  act(async () => {
    target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    target.focus();
    target.click();
  });
const tile = (id: string) => {
  const found = all(".tile").find((t) => t.dataset.id === id);
  if (!found) throw Error("No tile " + id);
  return found;
};
const key = (name: string, target: Element = document.activeElement!) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
  });
async function type(value: string) {
  const input = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search gear and perks"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function open() {
  await act(async () =>
    root.render(
      <Planner signedIn membership="1000" accounts={[]} view="inventory" />,
    ),
  );
  for (let i = 0; i < 50 && !document.querySelector(".tile"); i++) await wait();
}

beforeEach(() => {
  narrow = false;
  screens = [];
  items = SAMPLE.items;
  calls = [];
  sync = {};
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => {
    const media = new EventTarget();
    Object.defineProperty(media, "matches", {
      get: () => narrow && query.includes("max-width"),
    });
    screens.push(media);
    return media;
  });
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(String(url));
    return Response.json({
      ...SAMPLE,
      items,
      currencies: [
        { itemHash: 1, name: "Glimmer", icon: null, quantity: 185129 },
      ],
      membershipId: "1000",
      membershipType: 3,
      loadoutItems: [],
      partial: false,
      manifestMissingDefinitionCount: 0,
      fetchedAt: new Date(0).toISOString(),
      ...sync,
    });
  });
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

const gear = () =>
  items.filter((i) => i.kind === "weapon" || i.kind === "armor");
const weapon = () =>
  items.find((i) => i.kind === "weapon" && i.location === "vault")!;
// A weapon with a second trait to choose, as a rolled copy in game has.
function withChoice() {
  const w = weapon();
  const s = w.sockets.find((s) => s.category === "frames")!;
  const other = {
    ...s,
    name: "Other Trait",
    plugHash: 987654,
    description: "Does something else.",
    canInsert: true,
    isEnabled: true,
    isVisible: true,
  };
  const changed: Item = {
    ...w,
    sockets: w.sockets.map((x) =>
      x === s
        ? { ...s, reusablePlugs: [other], reusablePlugHashes: [987654] }
        : x,
    ),
  };
  items = items.map((i) => (i === w ? changed : i));
  return changed;
}

it("shows every Guardian, the vault and the Postmaster on one page", async () => {
  const lost = { ...weapon(), id: "77", itemInstanceId: "77" };
  items = [
    ...items,
    {
      ...lost,
      location: "postmaster",
      characterId: SAMPLE.characters[1].id,
      isEquipped: false,
    },
  ];
  await open();
  expect(all(".tile")).toHaveLength(gear().length);
  expect(text(".banners")).toContain("Vault");
  for (const c of SAMPLE.characters)
    expect(text(".banners")).toContain(c.className);
  expect(text(".currencies")).toContain("185,129");
  const mail = document.querySelector('[aria-label="Postmaster"]')!;
  expect(mail.contains(tile("77"))).toBe(true);
  expect(mail.textContent).toContain("1/21");
});

describe("the Postmaster", () => {
  const head = () =>
    document.querySelector<HTMLButtonElement>(
      '[aria-label="Postmaster"] .board-heading button',
    )!;
  const isOpen = () => head().getAttribute("aria-expanded") === "true";
  const refresh = async (next: Item[], more: object = {}) => {
    items = next;
    sync = more;
    await click(button("Refresh inventory"));
    await wait(20);
  };
  const lost = (): Item => ({
    ...weapon(),
    id: "77",
    itemInstanceId: "77",
    location: "postmaster",
    characterId: SAMPLE.characters[1].id,
    isEquipped: false,
  });

  it("is one line while empty, and the player can open it", async () => {
    await open();
    expect(isOpen()).toBe(false);
    expect(head().textContent).toContain("Empty");
    expect(document.querySelector(".mail-count")).toBeNull();
    await click(head());
    expect(isOpen()).toBe(true);
    expect(text(".mail-count")).toBe("0/21");
    await refresh([...items]);
    expect(isOpen()).toBe(true);
    await click(head());
    expect(isOpen()).toBe(false);
  });

  it("still names engrams, which show nowhere else", async () => {
    items = [
      ...items,
      {
        ...lost(),
        id: "78",
        itemInstanceId: "78",
        kind: "engram",
        location: "carried",
      },
    ];
    await open();
    expect(isOpen()).toBe(false);
    expect(head().textContent).toContain("Empty · 1 engram held");
  });

  it("says it counts every Guardian where only one is on screen", async () => {
    const before = items;
    items = [...before, lost()];
    await open();
    expect(head().textContent).toBe("Postmaster1 item");
    narrow = true;
    await act(async () =>
      screens.forEach((s) => s.dispatchEvent(new Event("change"))),
    );
    expect(head().textContent).toBe("Postmaster1 item across all Guardians");
    await refresh(before);
    expect(head().textContent).toBe("PostmasterEmpty");
  });

  it("opens for items, and stays shut once shut until it was empty", async () => {
    const before = items;
    items = [...before, lost()];
    await open();
    expect(isOpen()).toBe(true);
    expect(head().textContent).toContain("1 item");
    await click(head());
    expect(isOpen()).toBe(false);
    await refresh([...before, lost()]);
    expect(isOpen()).toBe(false);
    await refresh(before);
    expect(isOpen()).toBe(false);
    await refresh([...before, lost()]);
    expect(isOpen()).toBe(true);
  });

  it.each([{ partial: true }, { manifestMissingDefinitionCount: 1 }])(
    "never calls itself empty after an incomplete sync %o",
    async (more) => {
      sync = more;
      const before = items;
      await open();
      expect(isOpen()).toBe(true);
      expect(head().textContent).toContain("Contents unknown");
      expect(text('[aria-label="Postmaster"]')).not.toMatch(/Empty|0\/21/);
      await refresh([...before, lost()], more);
      expect(head().textContent).toContain("At least 1 item");
      expect(text('[aria-label="Postmaster"]')).toContain("At least 1/21");
    },
  );
});

it("marks only the active Guardian’s column, in words too", async () => {
  await open();
  const banners = all(".board .banner[data-active]");
  expect(banners).toHaveLength(1);
  expect(banners[0].textContent).toContain(SAMPLE.characters[0].className);
  expect(banners[0].textContent).toContain("Active");
  // The class icon does not hang on a color or on the emblem.
  expect(all(".banners .banner > svg")).toHaveLength(
    SAMPLE.characters.length + 1,
  );
  const lane = () => document.querySelector<HTMLElement>(".lane")!;
  expect(lane().style.getPropertyValue("--lane")).toBe("0");
  expect(lane().dataset.on).toBe("true");
  // A phone that shows another column shows no stripe beside it.
  await click(
    all(".store-tabs button").find((b) => b.textContent === "Vault")!,
  );
  expect(lane().dataset.on).toBeUndefined();
});

it("marks a masterwork without the letters MW", async () => {
  await open();
  const done = gear().find((i) => i.state.masterworked)!;
  expect(tile(done.id).dataset.masterwork).toBe("true");
  expect(tile(done.id).getAttribute("aria-label")).toContain("Masterwork");
  expect(document.body.textContent).not.toMatch(/\bMW\b/);
});

it("knows which Champion a frame stuns, and never guesses", () => {
  const w = weapon();
  const frame = (plugHash: number) => ({
    ...w,
    sockets: [{ ...w.sockets[0], plugHash }],
  });
  expect(champion(frame(918679156))).toBe("Barrier");
  expect(champion(frame(2928496916))).toBe("Unstoppable");
  expect(champion(frame(1))).toBeUndefined();
});

it("opens a popup and not the full page", async () => {
  const w = withChoice();
  await open();
  await click(tile(w.id));
  expect(popup()).toBeTruthy();
  expect(document.querySelector(".item-screen")).toBeNull();
  expect(text(".item-popup h2")).toBe(w.name);
  expect(tile(w.id).getAttribute("aria-expanded")).toBe("true");
  // Only perks on this copy.
  const traits = Array.from(
    popup()!.querySelectorAll('[aria-label^="Other Trait"]'),
  );
  expect(traits).toHaveLength(1);
  await click(button("Full details"));
  expect(popup()).toBeNull();
  expect(document.querySelector(".item-screen")).toBeTruthy();
});

it("keeps the enhanced mark on the owned perk through summary, popup, inspection and comparison", async () => {
  const w = withChoice();
  const sockets = w.sockets.map((s) =>
    s.category === "frames" ? { ...s, enhanced: true } : s,
  );
  items = items.map((i) => (i === w ? { ...w, sockets } : i));
  await open();
  const peek = await summary(w.id);
  expect(peek.querySelector(".perk-emblem .perk-enhanced")).toBeTruthy();
  await click(tile(w.id));
  const active = popup()!.querySelector(".pop-perk[data-enhanced][data-on]")!;
  expect(active.getAttribute("aria-pressed")).toBe("true");
  expect(active.querySelector(".tier-arrow")).toBeTruthy();
  expect(active.querySelector(".perk-check")).toBeNull();
  expect(
    button("Other Trait", popup()!).querySelector(".perk-enhanced"),
  ).toBeNull();
  await click(button("Full details"));
  expect(document.querySelector(".item-screen .planner-top")).toBeNull();
  expect(
    document.querySelector(
      ".item-screen .perk[data-enhanced][data-original] .perk-check",
    ),
  ).toBeTruthy();
  const compare = document.querySelector<HTMLSelectElement>(
    'select[aria-label="Comparison gear"]',
  )!;
  await act(async () => {
    compare.selectedIndex = 1;
    compare.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(
    document.querySelector(".pair-plug .perk-emblem .perk-enhanced"),
  ).toBeTruthy();
});

it("swaps to another tile, and closes on Escape or a click outside", async () => {
  await open();
  const [a, b] = gear().filter((i) => i.location === "vault");
  await click(tile(a.id));
  await click(tile(b.id));
  expect(all(".item-popup")).toHaveLength(1);
  expect(text(".item-popup h2")).toBe(b.name);
  await key("Escape");
  expect(popup()).toBeNull();
  expect(document.activeElement).toBe(tile(b.id));
  await click(tile(a.id));
  await click(document.querySelector<HTMLElement>(".board-top")!);
  expect(popup()).toBeNull();
});

it("previews a perk and adds the item to the build with it", async () => {
  const w = withChoice();
  await open();
  await click(tile(w.id));
  await click(button("Other Trait"));
  expect(text(".pop-preview")).toContain("Preview only");
  await click(button("Add to build"));
  expect(popup()).toBeNull();
  expect(window.location.search).toBe("");
  expect(text(".weapons")).toContain(w.name);
});

it("keeps every in-game move switched off", async () => {
  await open();
  await click(tile(weapon().id));
  const moves = Array.from(
    popup()!.querySelectorAll<HTMLButtonElement>(".pop-moves button"),
  );
  expect(moves).toHaveLength(2 + 2 * SAMPLE.characters.length);
  expect(moves.every((b) => b.disabled)).toBe(true);
  for (const b of moves) await click(b);
  expect(calls.some((url) => url.includes("item-actions"))).toBe(false);
});

it("says why armor for another Guardian can’t join this build", async () => {
  await open();
  const [first, second] = SAMPLE.characters;
  const other = items.find(
    (i) => i.kind === "armor" && i.classType === second.classType,
  )!;
  expect(first.classType).not.toBe(second.classType);
  await click(tile(other.id));
  expect(button("Add to build").disabled).toBe(true);
  expect(text(".pop-acts")).toContain(
    "Switch the build to your " + second.className,
  );
});

it("lists stronger gear for the same slot as infusion material", async () => {
  const w = weapon();
  const donor = {
    ...w,
    id: "88",
    itemInstanceId: "88",
    name: "Stronger",
    power: (w.power ?? 0) + 10,
  };
  items = [...items, donor];
  await open();
  await click(tile(w.id));
  await click(button("Infuse"));
  expect(text(".pop-fuel")).toContain("Stronger");
  await click(tile("88"));
  await click(button("Infuse"));
  expect(text(".pop-fuel")).not.toContain("Stronger");
});

it("compares with the next item picked from the same slot", async () => {
  await open();
  const helmets = items.filter(
    (i) => i.slotName === "Helmet" && i.classType === 1,
  );
  await click(tile(helmets[0].id));
  await click(button("Compare"));
  expect(popup()).toBeNull();
  expect(text(".pair-rail")).toContain(helmets[0].name);
  expect(tile(weapon().id).dataset.faded).toBe("true");
  await click(tile(helmets[1].id));
  expect(document.querySelector(".item-screen.paired")).toBeTruthy();
});

it("fades what a search leaves out, or hides it", async () => {
  await open();
  const w = weapon();
  await type(w.name);
  expect(tile(w.id).dataset.faded).toBeUndefined();
  const faded = all(".tile[data-faded]").length;
  expect(faded).toBeGreaterThan(0);
  const hide = all<HTMLInputElement>('.chips input[type="checkbox"]')[1];
  await click(hide);
  expect(all(".tile")).toHaveLength(gear().length - faded);
  await type("nothing is called this");
  expect(text(".blank")).toContain("No gear matches");
});

it("is one Tab stop, and arrow keys move between tiles", async () => {
  await open();
  const stops = all(".tile").filter((t) => t.tabIndex === 0);
  expect(stops).toHaveLength(1);
  await act(async () => stops[0].focus());
  await key("ArrowRight");
  const next = document.activeElement as HTMLElement;
  expect(next.className).toBe("tile");
  expect(next).not.toBe(stops[0]);
  expect(all(".tile").filter((t) => t.tabIndex === 0)).toEqual([next]);
});

it("closes a phone’s sheet with Back and stays in the inventory", async () => {
  narrow = true;
  window.history.replaceState(null, "", "/?view=inventory");
  await open();
  await click(tile(weapon().id));
  expect(popup()!.open).toBe(true);
  expect(window.history.state.gearCard).toBe(true);
  await act(async () => {
    const done = new Promise((r) =>
      window.addEventListener("popstate", r, { once: true }),
    );
    window.history.back();
    await done;
  });
  expect(popup()).toBeNull();
  expect(document.querySelector(".board")).toBeTruthy();
});

const resize = (to: boolean) =>
  act(async () => {
    narrow = to;
    for (const s of screens) s.dispatchEvent(new Event("change"));
  });

it("turns an open popup into a sheet and back, and keeps what it holds", async () => {
  const modal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
  window.history.replaceState(null, "", "/?view=inventory");
  const w = withChoice();
  await open();
  await click(tile(w.id));
  await click(button("Other Trait", popup()!));
  const dialog = popup()!;
  const held = document.activeElement;
  const kept = () => {
    expect(popup()).toBe(dialog);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(held);
    expect(text(".pop-preview")).toContain("Preview only.");
  };
  expect(window.history.state?.gearCard).toBeFalsy();

  await resize(true);
  kept();
  expect(modal).toHaveBeenCalledTimes(1);
  expect(dialog.dataset.sheet).toBe("true");
  // Back closes a sheet, and the column behind it is the one with the item.
  expect(window.history.state.gearCard).toBe(true);
  expect(tile(w.id).closest(".store")!.hasAttribute("data-current")).toBe(true);

  await resize(false);
  kept();
  expect(modal).toHaveBeenCalledTimes(1);
  expect(dialog.dataset.sheet).toBeUndefined();
  // Beside its tile again, a click outside closes it at once.
  const entries = window.history.length;
  await act(async () => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(popup()).toBeNull();
  expect(document.activeElement).toBe(tile(w.id));
  // The next sheet gets its own history entry, not the one left from before.
  expect(window.history.state.gearCard).toBe(false);
  await resize(true);
  await click(tile(w.id));
  expect(window.history.state.gearCard).toBe(true);
  expect(window.history.length).toBe(entries + 1);
});

it("closes with Back once it has turned into a sheet", async () => {
  window.history.replaceState(null, "", "/?view=inventory");
  await open();
  await click(tile(weapon().id));
  await resize(true);
  await act(async () => {
    const done = new Promise((r) =>
      window.addEventListener("popstate", r, { once: true }),
    );
    window.history.back();
    await done;
  });
  expect(popup()).toBeNull();
  expect(document.querySelector(".board")).toBeTruthy();
  expect(document.activeElement).toBe(tile(weapon().id));
});

it("tells two stacks of one material apart", async () => {
  const stack = {
    ...weapon(),
    id: "555:profile",
    itemInstanceId: null,
    itemHash: 555,
    name: "Strange Coin",
    kind: "consumable" as const,
    location: "vault" as const,
    characterId: null,
    sockets: [],
    quantity: 99,
  };
  items = [...items, stack, { ...stack, quantity: 3 }];
  await open();
  await click(button("Consumables"));
  await type("strange coin");
  const stacks = () => all(".tile").filter((t) => t.title === "Strange Coin");
  const [large, small] = [99, 3].map(
    (n) =>
      stacks().find((t) =>
        t.getAttribute("aria-label")!.includes("· " + n + " held"),
      )!,
  );
  const stops = () => all(".tile").filter((t) => t.tabIndex === 0);
  const opened = () =>
    stacks().filter((t) => t.getAttribute("aria-expanded") === "true");
  expect(stops()).toHaveLength(1);
  expect(large.dataset.id).not.toBe(small.dataset.id);

  await click(small);
  expect(stops()).toEqual([small]);
  expect(opened()).toEqual([small]);
  await key("Escape");
  expect(document.activeElement).toBe(small);
  await click(large);
  expect(opened()).toEqual([large]);
});

const helmet = (classType: number | null, nth = 0) =>
  items.filter((i) => i.slotName === "Helmet" && i.classType === classType)[
    nth
  ];
async function refresh(next: Item[]) {
  items = next;
  await click(button("Refresh inventory"));
  await wait(20);
}

it("compares armor of one class only", async () => {
  await open();
  const [mine, theirs] = [helmet(1), helmet(2)];
  await click(tile(mine.id));
  await click(button("Compare"));
  expect(tile(theirs.id).dataset.faded).toBe("true");
  expect(tile(theirs.id).getAttribute("aria-label")).toContain(
    "Can’t be compared",
  );
  await click(tile(theirs.id));
  expect(document.querySelector(".item-screen")).toBeNull();
  expect(text(".item-popup h2")).toBe(theirs.name);
  // One Escape closes the popup, and the next one ends the comparison.
  await key("Escape");
  expect(popup()).toBeNull();
  expect(document.querySelector(".pair-rail")).toBeTruthy();
  await key("Escape");
  expect(document.querySelector(".pair-rail")).toBeNull();
});

it("takes a tried perk to the full page", async () => {
  const w = withChoice();
  await open();
  await click(tile(w.id));
  await click(button("Other Trait"));
  await click(button("Full details"));
  expect(text(".item-screen")).toContain("Other Trait");
  await click(button("Use in draft"));
  await click(
    all("nav button").find((b) => b.textContent!.includes("Inventory"))!,
  );
  await click(tile(w.id));
  expect(button("In build").disabled).toBe(true);
  expect(text(".pop-acts")).not.toContain("Preview only");
});

it("keeps another Guardian’s armor out of this build’s totals", async () => {
  await open();
  const second = SAMPLE.characters[1];
  await click(tile(helmet(second.classType).id));
  await click(button("Full details"));
  expect(button("Exclude").disabled).toBe(true);
  expect(text(".detail-stats")).not.toContain("Draft");
});

it("counts only what the board shows", async () => {
  items = [
    ...items,
    {
      ...weapon(),
      id: "99",
      itemInstanceId: "99",
      kind: "unknown",
      slotName: "Subclass",
      name: "Zedcaster",
      family: "Subclass",
    },
  ];
  await open();
  await type("zedcaster");
  expect(text(".blank")).toContain("No gear matches");
});

it("says what a closed section holds, and what a tile is", async () => {
  const bucket = { ...weapon(), quantity: 5, kind: "consumable" as const };
  items = [
    ...items,
    {
      ...bucket,
      id: "h1",
      itemInstanceId: null,
      name: "Zed Shard",
      bucketHash: 1469714392,
    },
    {
      ...weapon(),
      id: "v1",
      itemInstanceId: "v1",
      kind: "vehicle",
      name: "Fast Bike",
      power: 160,
    },
  ];
  await open();
  const vaulted = items.filter((i) => i.location === "vault").length - 1;
  expect(text(".banners [data-vault] b")).toBe(String(vaulted));
  expect(tile("v1").getAttribute("aria-label")).not.toContain("Power");
  await type("zed shard");
  expect(text('section[aria-label="Consumables"] h2')).toContain("1 found");
  await click(
    document.querySelector<HTMLElement>(
      'section[aria-label="Consumables"] h2 button',
    )!,
  );
  expect(tile("h1:vault:0").getAttribute("aria-label")).toContain("Account");
});

it("keeps the search when the Guardian changes", async () => {
  await open();
  await type("helmet");
  const faded = all(".tile[data-faded]").length;
  await click(
    all('[aria-label="Guardian"] button').find((b) =>
      b.textContent!.includes(SAMPLE.characters[1].className),
    )!,
  );
  expect(all(".tile[data-faded]")).toHaveLength(faded);
});

it("drops the popup for good when a sync loses its item", async () => {
  await open();
  const [w, every] = [weapon(), items];
  // A pointer press would close the popup before the sync does.
  const sync = async (next: Item[]) => {
    items = next;
    await act(async () => button("Refresh inventory").click());
    await wait(60);
  };
  await click(tile(w.id));
  await sync(every);
  expect(popup()).toBeTruthy();
  await sync(every.filter((i) => i.id !== w.id));
  expect(popup()).toBeNull();
  await sync(every);
  expect(tile(w.id)).toBeTruthy();
  expect(popup()).toBeNull();
});

it("drops a comparison for good when a sync loses its item", async () => {
  await open();
  const [w, every] = [weapon(), items];
  await click(tile(w.id));
  await click(button("Compare"));
  await refresh(every.filter((i) => i.id !== w.id));
  await refresh(every);
  expect(document.querySelector(".pair-rail")).toBeNull();
  expect(all(".tile[data-faded]")).toHaveLength(0);
});

it("searches within a comparison", async () => {
  await open();
  const [a, b] = [helmet(1), helmet(1, 1)];
  await click(tile(a.id));
  await click(button("Compare"));
  expect(tile(b.id).dataset.faded).toBeUndefined();
  await type(a.name);
  expect(tile(a.id).dataset.faded).toBeUndefined();
  expect(tile(b.id).getAttribute("aria-label")).toContain("Not a match");
});

it("keeps the Tab stop on a faded tile the arrow keys reached", async () => {
  await open();
  await type(weapon().name);
  const stop = () => all(".tile, .tile-family").filter((t) => t.tabIndex === 0);
  await act(async () => stop()[0].focus());
  for (let n = 0; n < 9 && !stop()[0].dataset.faded; n++)
    await key("ArrowRight");
  expect(stop()[0].dataset.faded).toBe("true");
  expect(stop()).toEqual([document.activeElement]);
});

it("opens a phone on the Guardian being built", async () => {
  narrow = true;
  await open();
  const { className } = SAMPLE.characters[1];
  const pressed = () => text('.store-tabs [aria-pressed="true"]');
  expect(pressed()).toBe(SAMPLE.characters[0].className);
  await click(
    all('[aria-label="Guardian"] button').find((b) =>
      b.textContent!.includes(className),
    )!,
  );
  expect(pressed()).toBe(className);
  await click(button("Vault"));
  expect(pressed()).toBe("Vault");
});

it("goes back to the tile when Tab leaves the popup", async () => {
  await open();
  await click(tile(weapon().id));
  await act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
      }),
    );
  });
  expect(popup()).toBeNull();
  expect(document.activeElement).toBe(tile(weapon().id));
});

it("gives the column on screen a Tab stop on a phone", async () => {
  narrow = true;
  await open();
  await click(button("Vault"));
  const stop = all(".tile").find((t) => t.tabIndex === 0)!;
  expect(stop.closest(".store")!.hasAttribute("data-vault")).toBe(true);
});

it("marks a planned mod and spends its energy", async () => {
  const base = items.find(
    (i) =>
      i.kind === "armor" &&
      i.classType === SAMPLE.characters[0].classType &&
      i.inspector?.energy,
  )!;
  const general = {
    ...base.sockets[0],
    index: 50,
    category: "enhancements.v2_general",
    isEnabled: true,
    isVisible: true,
    canInsert: true,
    reusablePlugs: [],
    reusablePlugHashes: [],
  };
  const wanted = {
    ...general,
    name: "Minor Health Mod",
    plugHash: 777,
    changes: { Health: 5 },
    cost: 1,
  };
  const chest: Item = {
    ...base,
    inspector: {
      ...base.inspector!,
      energy: { ...base.inspector!.energy!, capacity: 10, used: 7 },
    },
    sockets: [
      ...base.sockets,
      // Bungie's empty general socket.
      { ...general, name: "Empty Mod Socket", plugHash: 1980618587 },
    ],
  };
  const socket = chest.sockets[chest.sockets.length - 1];
  socket.reusablePlugs = [wanted];
  socket.reusablePlugHashes = [777];
  const view = (roll: { index: number; hash: number }[]) =>
    act(async () =>
      root.render(
        <ItemPopup
          key={roll.length}
          item={chest}
          tile={chest.id}
          anchor={document.body}
          characters={SAMPLE.characters}
          character={chest.classType}
          active=""
          roll={roll}
          inDraft
          buildName="Build"
          identify={() => "Vault"}
          actions={() => ({ issue: null, tags: [], swap: () => {} })}
          data={SAMPLE}
          moves={{ start() {}, again() {}, dismiss() {} }}
          fuel={[]}
          used={[]}
          close={() => {}}
          compare={() => {}}
          inspect={() => {}}
          show={() => {}}
        />,
      ),
    );
  const energy = () =>
    popup()!.querySelector(".pop-energy")!.getAttribute("aria-label");
  await view([]);
  expect(energy()).toBe("7 of 10 energy used");
  expect(popup()!.querySelector(".pop-mods [data-planned]")).toBeNull();
  await view([{ index: 50, hash: 777 }]);
  expect(energy()).toBe("8 of 10 energy used");
  expect(
    popup()!
      .querySelector(".pop-mods [data-planned]")!
      .getAttribute("aria-label"),
  ).toContain("Minor Health Mod · Planned");
  // Already planned is not a change to apply.
  expect(button("In build").disabled).toBe(true);
});

it("doesn’t guess when Bungie leaves Power or lock out", async () => {
  const w = weapon();
  items = items.map((i) =>
    i === w ? { ...w, power: null, missingState: true } : i,
  );
  await open();
  await click(tile(w.id));
  expect(text(".pop-moves")).toContain("Lock unknown");
  await click(button("Infuse"));
  expect(text(".pop-fuel")).toContain("Bungie sent no Power");
});

const headings = () => all<HTMLButtonElement>(".tile-family");
const named = (name: string) =>
  headings().find((h) => h.dataset.name === name)!;
const row = (name: string) =>
  document.querySelector<HTMLElement>(
    '.board-slot[aria-label="' + name + '"]',
  )!;

it("folds a vault group and remembers it", async () => {
  await open();
  const { family } = weapon();
  const h = named(family!);
  // The count shows, and the name is there for screen readers.
  expect(h.getAttribute("aria-label")).toMatch(
    new RegExp("^" + family + " · \\d+$"),
  );
  expect(h.textContent).toMatch(/^\D*\d+$/);
  const id = h.dataset.group;
  await click(h);
  const again = () => headings().find((x) => x.dataset.group === id)!;
  expect(again().getAttribute("aria-expanded")).toBe("false");
  expect(all(".tile").some((t) => t.dataset.id === weapon().id)).toBe(false);
  expect(popup()).toBeNull();
  act(() => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await open();
  expect(again().getAttribute("aria-expanded")).toBe("false");
  // A search still says what the folded group holds.
  await type(weapon().name);
  expect(again().getAttribute("aria-label")).toMatch(/ · \d+ found$/);
  // Also when the rest is hidden, where the row would look empty.
  const rest = all(".toggle").find((l) => l.textContent === "Hide the rest")!;
  await click(rest.querySelector("input")!);
  expect(again().getAttribute("aria-label")).toMatch(/ · \d+ found$/);
  expect(again().textContent).toMatch(/\d+\/\d+$/);
  await click(again());
  tile(weapon().id);
});

it("starts each row with its name, and armor also with the game’s glyph", async () => {
  await open();
  const start = (name: string) => row(name).querySelector("h3")!;
  for (const name of ["Helmet", "Gauntlets", "Chest", "Legs", "Class Item"]) {
    expect(start(name).textContent).toBe(name);
    expect(start(name).querySelector(".slot-glyph img")).not.toBeNull();
  }
  // Bungie has no icon for a weapon slot.
  expect(start("Kinetic").textContent).toBe("Kinetic");
  expect(start("Kinetic").querySelector("img")).toBeNull();
});

it("names frames, which share icons, and leaves types to theirs", async () => {
  await open();
  expect(row("Energy").querySelector(".tile-family .group-name")).toBeNull();
  await click(button("View"));
  const chips = document.querySelector('[aria-label="Group weapons by"]')!;
  await click(button("Frame", chips));
  const frames = Array.from(
    row("Energy").querySelectorAll<HTMLElement>(".tile-family"),
  );
  expect(frames.length).toBeGreaterThan(0);
  for (const h of frames)
    expect(h.querySelector(".group-name")!.textContent).toBe(
      h.dataset.name!.replace(/ (Frame|Weapon)$/, ""),
    );
});

describe("after a drag", () => {
  const point = (type: string, x: number, buttons: number, to: Element) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: x,
      buttons,
    });
    Object.assign(event, {
      pointerId: 1,
      isPrimary: true,
      pointerType: "mouse",
    });
    return act(async () => void to.dispatchEvent(event));
  };
  // Every area covers the page, so the first equipped slot takes the drop.
  async function drop() {
    const box = { left: 0, top: 0, right: 700, bottom: 700, width: 700 };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      box as DOMRect,
    );
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      box,
    ] as never);
    await point("pointerdown", 10, 1, tile(weapon().id));
    await point("pointermove", 200, 1, tile(weapon().id));
    await point("pointerup", 200, 0, tile(weapon().id));
  }
  it("says at the foot of the page why nothing moved", async () => {
    await open();
    await drop();
    const bar = document.querySelector(".foot-notes .move-bar")!;
    expect(bar.getAttribute("role")).toBe("status");
    expect(bar.textContent).toMatch(new RegExp("^" + weapon().name + " · .+"));
    expect(calls.some((url) => url.includes("item-actions"))).toBe(false);
    // The next drag starts clean.
    await point("pointerdown", 10, 1, tile(weapon().id));
    await point("pointermove", 200, 1, tile(weapon().id));
    expect(bar.textContent).toBe("");
  });
  it("shows no summary until the pointer moves again", async () => {
    await open();
    const other = gear().find((i) => i.location === "vault" && i !== weapon())!;
    await drop();
    await point("pointerover", 200, 0, tile(other.id));
    await wait(350);
    expect(document.querySelector(".tile-peek")).toBeNull();
    await point("pointermove", 203, 0, tile(other.id));
    await wait(350);
    expect(document.querySelector(".tile-peek")).toBeNull();
    await point("pointermove", 220, 0, tile(other.id));
    await wait(350);
    expect(text(".tile-peek")).toContain(other.name);
  });
});

it("regroups and resorts the vault from one menu", async () => {
  await open();
  await click(button("View"));
  const chips = document.querySelector('[aria-label="Group weapons by"]')!;
  await click(button("Element", chips));
  const element = weapon().damageType.name!;
  expect(named(element)).toBeDefined();
  await click(button("Nothing", chips));
  expect(
    row(weapon().slotName.replace(" Weapons", "")).querySelector(
      ".tile-family",
    ),
  ).toBeNull();
  await key("Escape");
  expect(document.querySelector(".view-panel")).toBeNull();
  expect(document.activeElement).toBe(button("View"));
  const sort = document.querySelector<HTMLSelectElement>(
    'select[aria-label="Sort gear"]',
  )!;
  await act(async () => {
    sort.value = "name";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const names = () =>
    Array.from(
      row("Energy").querySelectorAll<HTMLElement>("[data-vault] .tile"),
      (t) => items.find((i) => i.id === t.dataset.id)!.name,
    );
  const first = names();
  expect(first).toEqual([...first].sort((a, b) => a.localeCompare(b)));
  await click(button("Sort gear, reversed"));
  expect(names()[0]).toBe(first.at(-1));
});

it("finds the search with a slash and clears it with Escape", async () => {
  await open();
  await key("/", document.body);
  const input = document.activeElement as HTMLInputElement;
  expect(input.getAttribute("aria-label")).toBe("Search gear and perks");
  await type("zzz");
  await key("Escape");
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
});

it("shows only what you own more than once", async () => {
  const twin = {
    ...weapon(),
    id: "69175290999",
    itemInstanceId: "69175290999",
  };
  items = [...items, twin];
  await open();
  await click(button("Duplicates"));
  expect(button("Duplicates").getAttribute("aria-pressed")).toBe("true");
  expect(tile(twin.id).dataset.faded).toBeUndefined();
  expect(tile(weapon().id).dataset.faded).toBeUndefined();
  await click(button("Duplicates"));
  expect(button("Duplicates").getAttribute("aria-pressed")).toBe("false");
});

it("shows a summary beside a focused tile", async () => {
  await open();
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    return selector === ":focus-visible" || matches.call(this, selector);
  });
  await act(async () => tile(weapon().id).focus());
  await wait(300);
  expect(text(".tile-peek")).toContain(weapon().name);
  expect(document.querySelector(".tile-peek")!.ariaHidden).not.toBe("false");
  await click(tile(weapon().id));
  await wait(300);
  expect(document.querySelector(".tile-peek")).toBeNull();
  expect(popup()).not.toBeNull();
});

const tagKey = "d2bp:item-tags:v1:3:1000";
const mark = (box: Element) =>
  box.querySelector(".tag-mark svg")?.getAttribute("class");

it("shows the star before any older tag, and hints at the rest", async () => {
  const [a, b] = gear().filter((i) => i.location === "vault");
  localStorage.setItem(
    tagKey,
    JSON.stringify({ [a.id]: ["keep", "infusion", "peak"], [b.id]: ["keep"] }),
  );
  await open();
  await wait();
  expect(mark(tile(a.id))).toContain("lucide-star");
  expect(tile(a.id).querySelector(".tag-mark")!.hasAttribute("data-more")).toBe(
    true,
  );
  expect(mark(tile(b.id))).toContain("lucide-thumbs-up");
  expect(tile(b.id).querySelector(".tag-mark")!.hasAttribute("data-more")).toBe(
    false,
  );
});

// Opens the summary the way a keyboard does.
async function summary(id: string) {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    return selector === ":focus-visible" || matches.call(this, selector);
  });
  await act(async () => tile(id).focus());
  await wait(300);
  return document.querySelector(".tile-peek")!;
}
const readings = (box: Element, row: string) =>
  Array.from(box.querySelectorAll<HTMLElement>(row)).map((r) =>
    r.textContent!.replace(/\s+/g, " ").trim(),
  );
const storedArmor = () =>
  items.find((i) => i.kind === "armor" && i.location === "vault")!;
function without(...names: string[]) {
  const piece = storedArmor();
  const kept = piece.stats
    .filter((s) => !names.includes(s.name))
    .map((s) => (s.name === "Weapons" ? { ...s, value: 34 } : s));
  items = items.map((i) => (i === piece ? { ...i, stats: kept } : i));
  return { ...piece, stats: kept };
}

it("fills a summary bar against the reported maximum", async () => {
  const piece = without();
  await open();
  const box = await summary(piece.id);
  const row = Array.from(box.querySelectorAll("dl > div")).find((r) =>
    r.textContent!.startsWith("Weapons"),
  )!;
  expect(row.querySelector<HTMLElement>("i i")!.style.width).toBe("75.6%");
  expect(readings(box, ".peek-total")).toEqual([
    "Total" + piece.stats.reduce((n, s) => n + s.value, 0),
  ]);
});

it("shows a dash and a partial total for a missing reading", async () => {
  const piece = without("Grenade");
  const sum = piece.stats.reduce((n, s) => n + s.value, 0);
  await open();
  const box = await summary(piece.id);
  expect(readings(box, "dl > div")).toContain("Grenade—");
  expect(readings(box, ".peek-total")).toEqual(["5 of 6 stats" + sum]);
  await click(tile(piece.id));
  expect(readings(popup()!, ".pop-stats > .measure")).toContain("Grenade—");
  expect(readings(popup()!, ".pop-total")).toEqual(["5 of 6 stats" + sum]);
  await click(button("Full details"));
  expect(
    readings(document.body, ".armor-measure").some((r) =>
      r.startsWith("Grenade—"),
    ),
  ).toBe(true);
  expect(text(".measure-total")).toMatch(new RegExp("^5 of 6 stats.*" + sum));
});

it("doesn’t add up armor without any reading", async () => {
  const piece = without(...STATS);
  await open();
  const box = await summary(piece.id);
  expect(readings(box, ".peek-total")).toEqual(["Total—"]);
  await click(tile(piece.id));
  expect(readings(popup()!, ".pop-total")).toEqual(["Total—"]);
});

it("puts the game’s icon beside a weapon stat, and none where it has none", async () => {
  const w = items.find(
    (i) =>
      i.kind === "weapon" &&
      i.location === "vault" &&
      i.stats.some((s) => s.name === "Range") &&
      i.stats.some((s) => s.name === "Zoom"),
  )!;
  await open();
  const box = await summary(w.id);
  expect(readings(box, "dl > div").join()).toContain("Range");
  expect(readings(box, "dl > div").join()).not.toContain("Zoom");
  await click(tile(w.id));
  const row = (name: string) =>
    Array.from(popup()!.querySelectorAll(".pop-stats > div")).find((r) =>
      r.textContent!.startsWith(name),
    )!;
  expect(row("Range").querySelector("img")!.src).toContain("range");
  expect(row("Zoom").querySelector("img")).toBeNull();
});

it("separates account material searches and vault-only results, independently of raw capacity", async () => {
  const add = (
    hash: number,
    name: string,
    quantity: number,
    account: boolean,
  ): Item => ({
    ...weapon(),
    itemInstanceId: null,
    itemHash: hash,
    characterId: null,
    id: hash + ":profile",
    isEquipped: false,
    location: account ? "account" : "vault",
    bucketHash: account ? 1469714392 : 138197802,
    sockets: [],
    name,
    quantity,
    kind: "currency",
  });
  items = [
    ...items,
    add(1, "Dark Fragment", 85, true),
    add(2, "Spoils of Conquest", 240, true),
    add(3, "Ascendant Alloy", 17, true),
    add(4, "Scout Report: EDZ", 1, false),
    {
      ...add(5, "Salvage", 12, true),
      bucket: {
        hash: 3703306570,
        name: "Resources",
        scope: "account",
        disabled: true,
      },
    },
  ];
  sync = { vaultSummary: { itemCount: 1004, capacity: 1300 } };
  await open();
  expect(text(".banner[data-full],.store[data-vault] .banner")).toContain(
    "1004/ 1300",
  );
  await click(button("Consumables"));
  for (const name of ["Dark Fragment", "Spoils of Conquest"]) {
    await type(name);
    expect(all(".stack-stores .tile").some((t) => t.title === name)).toBe(true);
  }
  await type("");
  expect(text(".stack-stores h3")).toContain("Account · 3");
  await click(button("Other resources"));
  expect(
    all('[aria-label="Account Other resources"] .tile').map((i) => i.title),
  ).toEqual(["Salvage"]);
  expect(
    all(".stack-stores [aria-label='Vault Consumables'] .tile").map(
      (t) => t.title,
    ),
  ).toEqual(["Scout Report: EDZ"]);
  await click(button("Materials ›"));
  expect(text(".power-report")).toContain("Account 17");
});
it("explains a character stat, a subclass, active set and a currency, and shows the slot breakdown read only", async () => {
  const c = SAMPLE.characters[0];
  const worn = items.find(
    (i) => i.isEquipped && i.kind === "armor" && i.characterId === c.id,
  )!;
  const bonus = {
    name: "Luminopotent",
    equippedCount: 2,
    requiredForFull: 4,
    perks: [
      {
        name: "Ionic Overclock",
        active: true,
        description: "Example description",
        requiredCount: 2,
      },
    ],
  };
  items = [
    ...items.map((i) =>
      i === worn
        ? {
            ...i,
            sockets: [
              ...i.sockets,
              {
                ...i.sockets[0],
                index: 50,
                plugHash: 633101315,
                isEnabled: true,
              },
            ],
            inspector: { ...i.inspector, setBonus: bonus },
          }
        : i,
    ),
    {
      ...worn,
      id: "subclass",
      slotName: "Subclass",
      kind: "unknown",
      name: "Stormcaller",
    },
  ];
  sync = {
    characters: [
      {
        ...c,
        stats: [
          {
            hash: 4244567218,
            name: "Melee",
            value: 75,
            description: "Reduces your melee cooldown.",
          },
        ],
        gameLoadouts: [
          { slot: 1, gear: [worn.id], missing: 0, name: "Support" },
        ],
      },
      ...SAMPLE.characters.slice(1),
    ],
    currencies: [
      {
        itemHash: 321,
        name: "Fixture currency",
        icon: null,
        quantity: 9,
        description: "Used at vendors.",
      },
    ],
  };
  await open();
  const melee = button("Melee 75");
  await act(async () => melee.focus());
  expect(text('[role="tooltip"]')).toContain("75 / 200");
  expect(text('[role="tooltip"]')).toContain("melee cooldown");
  expect(text('[role="tooltip"]')).toContain("With Armor Charge · 95");
  await act(async () => {
    melee.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(document.querySelector('[role="tooltip"]')).toBeNull();
  // Its name is on the page too, and a missing reading says so.
  expect(melee.textContent).toBe("75Melee");
  await act(async () => button("Health unavailable").focus());
  expect(text('[role="tooltip"]')).toContain("Health · Unavailable");
  expect(text('[role="tooltip"]')).not.toContain("/ 200");
  await click(button("Luminopotent · 2 equipped"));
  expect(text('[role="tooltip"]')).toContain(
    "2 Piece · Ionic Overclock · Active",
  );
  await click(button("Fixture currency 9"));
  expect(text('[role="tooltip"]')).toContain("Fixture currency · 9");
  expect(text('[role="tooltip"]')).toContain("Used at vendors.");
  await click(all("button.banner")[0]);
  expect(text(".power-report")).toContain("Kinetic Weapons");
  expect(all(".power-slots .report-name")).toHaveLength(8);
  expect(all(".power-slots [data-low]")).toHaveLength(0);
  expect(text(".live-loadouts")).toContain("Loadout 1 · Support");
  expect(calls.every((url) => url.includes("/inventory"))).toBe(true);
});

it("explains verified tuning and masterwork contributions in the popup and full details", async () => {
  const piece = storedArmor();
  const example =
    piece.sockets[0] ?? items.find((i) => i.sockets.length)!.sockets[0];
  const armor: Item = {
    ...piece,
    gearTier: 5,
    sockets: [
      {
        ...example,
        index: 50,
        name: "Balanced Tuning",
        category: "armor.tuning",
      },
      {
        ...example,
        index: 51,
        name: "MW Stat",
        category: "v460.plugs.armor.masterworks",
      },
    ],
    stats: piece.stats.map((s) =>
      s.name === "Health"
        ? {
            ...s,
            value: 6,
            base: 0,
            sources: [
              [50, 1],
              [51, 5],
            ],
          }
        : s,
    ),
  };
  items = items.map((i) => (i === piece ? armor : i));
  await open();
  await click(tile(armor.id));
  for (const selector of [".pop-stats", ".measures"]) {
    const row = button("Health 6", document.querySelector(selector)!);
    expect(row.querySelector('.bonus[data-source="tuning"]')).not.toBeNull();
    expect(
      row.querySelector('.bonus[data-source="masterwork"]'),
    ).not.toBeNull();
    await click(row);
    const detail = text('[role="tooltip"]');
    expect(detail).toContain("0 base");
    expect(detail).toContain("+1 Balanced Tuning");
    expect(detail).toContain("+5 Masterwork · MW Stat");
    await click(row);
    if (selector === ".pop-stats") await click(button("Full details"));
  }
  expect(text(".item-identity .specs")).toContain("Tier 5");
  expect(all(".item-identity .pips i")).toHaveLength(5);
});

it("shows the positive part of a weapon reading even when another plug takes more away", async () => {
  const piece = items.find(
    (i) =>
      i.kind === "weapon" &&
      i.location === "vault" &&
      i.stats.some((s) => s.name === "Handling"),
  )!;
  const example =
    piece.sockets[0] ?? items.find((i) => i.sockets.length)!.sockets[0];
  const gun: Item = {
    ...piece,
    sockets: [
      { ...example, index: 50, name: "Stock" },
      {
        ...example,
        index: 51,
        name: "MW Stat",
        category: "weapons.masterworks.stat.handling",
      },
    ],
    stats: piece.stats.map((s) =>
      s.name === "Handling"
        ? {
            ...s,
            maximum: 100,
            value: 31,
            sources: [
              [50, -9],
              [51, 5],
            ],
            tierBonus: 5,
            reported: 26,
          }
        : s,
    ),
  };
  items = items.map((i) => (i === piece ? gun : i));
  await open();
  await click(tile(gun.id));
  for (const selector of [".pop-stats", ".measures"]) {
    const row = button("Handling 31", document.querySelector(selector)!);
    expect(row.querySelector<HTMLElement>(".bonus")?.style.width).toBe("5%");
    await click(row);
    const detail = text('[role="tooltip"]');
    expect(detail).toContain("35 base");
    expect(detail).toMatch(/[-−]9 Stock/);
    expect(detail).toContain("+5 Masterwork");
    expect(detail).toContain("Bungie reading 26");
    await click(row);
    if (selector === ".pop-stats") await click(button("Full details"));
  }
});
