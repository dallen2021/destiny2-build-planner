// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  catalogDetail,
  catalogIndex,
  catalogSearch,
  type Summary,
} from "@/lib/planner/catalog";
import { createCatalogSearch } from "@/lib/planner/catalog-search";
import type { Draft, Item } from "@/lib/planner/model";
import { choice } from "@/lib/planner/gear";
import { rollLink } from "@/lib/planner/roll-link";
import {
  ALL,
  copyHas,
  countOwned,
  details,
  dropIndex,
  isTheoretical,
  loadIndex,
  matches,
  noFilters,
  ownedText,
  plan,
  rarities,
  read,
  request,
  searches,
  seasonMark,
  sourceNote,
  Store,
  toggled,
  types,
  unidentified,
  versionsOf,
} from "./database-data";
import { Database } from "./database";
import { frameOf } from "./marks";
import { Planner } from "./planner";
import { convertRoll, perkColumns, title, twinOf } from "./socket-board";

vi.mock("./stage3d", () => ({ Stage3D: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

const TRUST = 810474118;
const ODDS = 2194955522;
let root: Root;
let wide: boolean;
// The height of the list, which decides how many rows are drawn.
let tall: number;
let offline: boolean;
let broken: string;
// While set, answers wait until answer() is called.
let asked: Promise<void> | undefined;
let answer: () => void;
// Whether the browser gets its own copy of the Database.
let indexed: boolean;
let calls: URLSearchParams[];
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ") ?? "";
const rows = () =>
  Array.from(document.querySelectorAll<HTMLElement>(".entry[data-hash]"));
const wait = (ms = 5) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
async function until(ready: () => unknown) {
  for (let i = 0; i < 200 && !ready(); i++) await wait();
  expect(ready()).toBeTruthy();
}
const button = (name: RegExp) => {
  const found = Array.from(document.querySelectorAll("button")).find((b) =>
    name.test(b.getAttribute("aria-label") ?? b.textContent!.trim()),
  );
  if (!found) throw Error("No button " + name);
  return found;
};
const press = (name: RegExp) => act(async () => button(name).click());
const key = (name: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
const fill = (label: string, value: string) =>
  act(async () => {
    const field = document.querySelector<HTMLInputElement>(
      `[aria-label="${label}"]`,
    )!;
    const type =
      field.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(type.prototype, "value")!.set!.call(
      field,
      value,
    );
    field.dispatchEvent(
      new Event(field.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      }),
    );
  });
const hover = (row: HTMLElement) =>
  act(async () => {
    row.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
async function open(search = "") {
  history.replaceState(null, "", "/?view=catalog" + search);
  await act(async () =>
    root.render(
      <Planner signedIn={false} membership="" accounts={[]} view="catalog" />,
    ),
  );
  await until(() => rows().length);
}
const scrollList = (row: number) =>
  act(async () => {
    const list = document.querySelector(".entries")!;
    list.scrollTop = row * 56;
    list.dispatchEvent(new Event("scroll"));
  });
const place = (el: Element) =>
  Number(el.closest("li")!.getAttribute("aria-posinset"));
// Stops the answers, however slow the machine is.
const holdAnswers = () => {
  asked = new Promise((done) => (answer = done));
};
const searchCalls = () =>
  calls.filter((c) => !c.has("hash") && !c.has("index"));

beforeEach(() => {
  wide = true;
  tall = 560;
  offline = false;
  broken = "";
  indexed = false;
  dropIndex();
  asked = undefined;
  calls = [];
  searches.clear();
  details.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => {
    const media = new EventTarget();
    Object.defineProperty(media, "matches", {
      value: query.includes("reduced-motion")
        ? true
        : query.includes("min-width") === wide,
    });
    return media;
  });
  vi.stubGlobal("scrollTo", () => {});
  vi.spyOn(
    HTMLUListElement.prototype,
    "clientHeight",
    "get",
  ).mockImplementation(() => tall);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const params = new URL(url, "http://localhost").searchParams;
    if (!url.includes("/catalog")) return Response.json({}, { status: 401 });
    calls.push(params);
    await new Promise((done) => setTimeout(done, 1));
    await asked;
    if (init?.signal?.aborted) throw new DOMException("", "AbortError");
    if (offline || (broken && params.get("offset") === broken))
      return Response.json({}, { status: 500 });
    if (params.has("index"))
      return indexed
        ? Response.json(catalogIndex())
        : Response.json({}, { status: 409 });
    const hash = params.get("hash");
    return Response.json(
      hash
        ? catalogDetail(+hash)
        : catalogSearch(
            params.get("q")!,
            params.get("perks")!.split(",").filter(Boolean),
            params.get("kind")!,
            Number(params.get("offset")),
          ),
    );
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
  history.replaceState(null, "", "/");
});

describe("Database list", () => {
  it("is called Database everywhere", async () => {
    await open();
    expect(text("nav[aria-label=Main] [aria-current]")).toBe("DatabaseData");
    expect(text(".database h1")).toBe("Database");
    expect(document.body.textContent).not.toMatch(/armory/i);
  });

  it("lists everything at first, and draws only the rows near the view", async () => {
    indexed = true;
    await open();
    await act(loadIndex);
    const list = document.querySelector<HTMLElement>(".entries")!;
    expect(list.style.getPropertyValue("--rows")).toBe("8237");
    expect(text(".browser-foot")).toContain("All 8,237 on one page");
    expect(
      document.querySelector("nav[aria-label='Results pages']"),
    ).toBeNull();
    expect(rows().length).toBeLessThan(40);
    expect(rows()[0].closest("li")!.getAttribute("aria-setsize")).toBe("8237");
    calls = [];
    await scrollList(5000);
    const places = rows().map(place);
    // The picked row stays, in its place, for the Tab key to go back to.
    expect(places[0]).toBe(1);
    expect(places).toContain(5001);
    expect(places).toContain(5010);
    expect(places.length).toBeLessThan(40);
    expect(searchCalls()).toEqual([]);
  });

  it("keeps the focused row while the list scrolls away and back", async () => {
    indexed = true;
    await open();
    await act(loadIndex);
    const row = rows()[4];
    await act(async () => row.focus());
    await scrollList(5000);
    expect(document.activeElement).toBe(row);
    await hover(rows().find((r) => place(r) === 5003)!);
    expect(document.activeElement).toBe(row);
    await key("ArrowDown");
    expect(place(document.activeElement!)).toBe(6);
    await key("End");
    expect(place(document.activeElement!)).toBe(8237);
    await key("PageUp");
    expect(place(document.activeElement!)).toBe(8228);
    await key("Home");
    expect(place(document.activeElement!)).toBe(1);
    expect(rows().filter((r) => r.tabIndex === 0)).toHaveLength(1);
  });

  it("does not preview the rows that run past the mouse", async () => {
    indexed = true;
    await open();
    await act(loadIndex);
    const before = text(".item-stage h2");
    await scrollList(300);
    await hover(rows().at(-1)!);
    expect(text(".item-stage h2")).toBe(before);
    await wait(130);
    await hover(rows().at(-2)!);
    expect(text(".item-stage h2")).toBe(text(".entry[data-active] strong"));
    expect(text(".item-stage h2")).not.toBe(before);
  });

  it("reaches the whole list without the browser's copy", async () => {
    await open();
    calls = [];
    holdAnswers();
    await scrollList(6000);
    expect(document.querySelector(".entry-ghost")).toBeTruthy();
    answer();
    await until(() => rows().some((r) => place(r) === 6001));
    const offsets = searchCalls().map((c) => Number(c.get("offset")));
    expect(offsets.length).toBeLessThan(4);
    expect(offsets.every((o) => o >= 5960 && o <= 6040)).toBe(true);
    // A key can ask for a row that has not come yet.
    await act(async () => rows()[0].focus());
    await key("End");
    await scrollList(8230);
    await until(() => place(document.activeElement!) === 8237);
  });

  it("offers to load a part of the whole list again", async () => {
    await open();
    broken = "6000";
    await scrollList(6005);
    await until(() => document.querySelector(".entries-rest"));
    expect(text(".entries-rest")).toContain("Couldn’t load these items.");
    broken = "";
    await press(/^Retry/);
    await until(() => rows().some((r) => place(r) === 6010));
    expect(document.querySelector(".entries-rest")).toBeNull();
    expect(place(document.activeElement!)).toBeGreaterThan(6000);
  });

  it("keeps a page size that was chosen before", async () => {
    localStorage.setItem("d2bp:database:page-size", "80");
    tall = 100 * 56;
    await open();
    await until(() => rows().length === 80);
    expect(text(".browser-foot")).toContain("1–80 of 8,237");
    await fill("Items per page", String(ALL));
    expect(localStorage.getItem("d2bp:database:page-size")).toBe("all");
    expect(text(".browser-foot")).toContain("All 8,237 on one page");
  });

  it("starts everyone on the whole list once", async () => {
    // A size from before the whole list was the default.
    localStorage.setItem("d2bp:database:size", "80");
    await open();
    expect(text(".browser-foot")).toContain("All 8,237 on one page");
    await fill("Items per page", "120");
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await open();
    expect(text(".browser-foot")).toContain("of 8,237");
    expect(text(".browser-foot")).toMatch(/^1–120/);
  });

  it("loads a page in parts of 40 and remembers its size", async () => {
    localStorage.setItem("d2bp:database:page-size", "40");
    tall = 1e5;
    await open();
    expect(rows()).toHaveLength(40);
    calls = [];
    await fill("Items per page", "120");
    await until(() => rows().length === 120);
    expect(localStorage.getItem("d2bp:database:page-size")).toBe("120");
    const offsets = () => searchCalls().map((c) => Number(c.get("offset")));
    // The first two parts were on hand.
    expect(offsets()).not.toContain(0);
    expect(offsets()).toContain(80);
    await press(/^Next page/);
    await until(() => text(".browser-foot").startsWith("121–240"));
    await until(() => rows().length === 120);
    expect(offsets()).toEqual(expect.arrayContaining([120, 160, 200]));
    expect(new Set(offsets()).size).toBe(offsets().length);
  });

  it("answers a repeated search without asking again", async () => {
    await open();
    await fill("Search Database", "fatebringer");
    await until(() => text(".entry strong") === "Fatebringer");
    await fill("Search Database", "");
    await until(() => text(".browser-title").includes("8,237"));
    const asked = searchCalls().length;
    await fill("Search Database", "fatebringer");
    expect(text(".entry strong")).toBe("Fatebringer");
    await wait(90);
    expect(searchCalls()).toHaveLength(asked);
  });

  it("asks once for text typed in one go", async () => {
    await open();
    calls = [];
    // The pause between letters is a set time, not this machine's speed.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      for (const typed of ["f", "fi", "fix", "fixed odds"]) {
        await fill("Search Database", typed);
        await act(async () => vi.advanceTimersByTimeAsync(40));
      }
      await act(async () => vi.advanceTimersByTimeAsync(60));
    } finally {
      vi.useRealTimers();
    }
    await until(() => text(".entry strong") === "Fixed Odds");
    expect(searchCalls().map((c) => c.get("q"))).toEqual(["fixed odds"]);
  });

  it("filters with one press and clears with one", async () => {
    await open();
    await press(/^Void$/);
    await until(() => !text(".browser-title").includes("8,237"));
    expect(searchCalls().at(-1)!.get("q")).toBe("element:void");
    expect(button(/^Void$/).getAttribute("aria-pressed")).toBe("true");
    await press(/^Clear filters/);
    expect(text(".browser-title")).toContain("8,237 items");
  });

  it("names the element and ammo in use, counts them and keeps the search", async () => {
    await open();
    await fill("Search Database", "hand");
    await press(/^Kinetic$/);
    await press(/^Primary$/);
    expect(button(/^Kinetic$/).textContent).toBe("Kinetic");
    expect(button(/^Primary$/).textContent).toBe("Primary");
    expect(button(/^Solar$/).textContent).toBe("");
    expect(text(".active-filters")).toMatch(/^2 filters/);
    expect(text(".browser .count")).toBe("2");
    const query = () =>
      document.querySelector<HTMLInputElement>(
        '[aria-label="Search Database"]',
      )!.value;
    await press(/^Remove Ammo: Primary/);
    expect(query()).toBe("hand");
    expect(text(".active-filters")).toMatch(/^1 filterKinetic/);
    expect(button(/^Kinetic$/).getAttribute("aria-pressed")).toBe("true");
    await press(/^Clear filters/);
    expect(query()).toBe("hand");
    expect(document.querySelector(".active-filters")).toBeNull();
    await until(() => searchCalls().at(-1)!.get("q") === "hand");
  });

  it("counts only the four perks that are used", async () => {
    await open();
    await press(/^Filters/);
    await fill("Find roll", "a, b, c, d, e, f");
    expect(text(".active-filters")).toMatch(/^4 filters/);
    expect(text(".browser .count")).toBe("4");
    expect(document.querySelectorAll(".filter-chip")).toHaveLength(4);
  });

  it("lists the item kind with the other filters", async () => {
    await open();
    await press(/^Weapons$/);
    await press(/^Void$/);
    expect(text(".active-filters")).toMatch(/^2 filters/);
    await press(/^Remove Item kind: Weapons/);
    expect(button(/^All$/).getAttribute("aria-pressed")).toBe("true");
    expect(button(/^Void$/).getAttribute("aria-pressed")).toBe("true");
  });

  it("moves with the keys and has one Tab stop", async () => {
    localStorage.setItem("d2bp:database:page-size", "40");
    tall = 1e5;
    await open();
    await act(async () => rows()[0].focus());
    await key("ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    await key("End");
    expect(document.activeElement).toBe(rows()[39]);
    await key("ArrowDown");
    expect(document.activeElement).toBe(rows()[39]);
    await key("Home");
    expect(document.activeElement).toBe(rows()[0]);
    expect(rows().filter((r) => r.tabIndex === 0)).toEqual([rows()[0]]);
    await key("/");
    expect(document.activeElement!.getAttribute("aria-label")).toBe(
      "Search Database",
    );
  });

  it("previews on hover without touching the address", async () => {
    await open();
    const before = location.href;
    const steps = history.length;
    await hover(rows()[3]);
    expect(text(".item-stage h2")).toBe(text(".entry[data-active] strong"));
    expect(rows()[3].dataset.active).toBe("true");
    expect(location.href).toBe(before);
    expect(history.length).toBe(steps);
  });

  it("opens an item and gives focus back when it closes", async () => {
    await open();
    const row = rows()[0];
    await act(async () => {
      row.focus();
      row.click();
    });
    await until(() => document.querySelector(".item-screen"));
    expect(location.search).toContain("item=" + row.dataset.hash);
    expect(document.activeElement).toBe(
      document.querySelector(".inspect-top .back"),
    );
    expect(
      document.querySelector(".item-screen .planner-top .connect"),
    ).toBeTruthy();
    await press(/^Close item details/);
    await until(() => !document.querySelector(".item-screen"));
    expect(location.search).toBe("?view=catalog");
    expect(document.activeElement).toBe(row);
  });

  it("returns from the active Database tab to the same search and focused row", async () => {
    await open();
    await fill("Search Database", "trust");
    const trust = () => rows().find((r) => r.dataset.hash === String(TRUST));
    await until(trust);
    const row = trust()!;
    await act(async () => {
      row.focus();
      row.click();
    });
    await until(() => document.querySelector(".item-screen"));
    const tab = document.querySelector<HTMLButtonElement>(
      '.item-screen nav button[aria-current="page"]',
    )!;
    expect(tab.textContent).toContain("Database");
    await act(async () => tab.click());
    await until(() => !document.querySelector(".item-screen"));
    expect(location.search).toBe("?view=catalog");
    expect(
      document.querySelector<HTMLInputElement>(
        '[aria-label="Search Database"]',
      )!.value,
    ).toBe("trust");
    expect(document.activeElement).toBe(row);
  });

  it("leaves a shared roll through the mobile tabs without carrying item parameters", async () => {
    wide = false;
    await open("&item=" + TRUST);
    await until(() => document.querySelector(".perk-column"));
    await press(/^Explosive Payload/);
    expect(location.search).toContain("roll=");
    const inventory = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".item-screen nav button"),
    ).find((tab) => tab.textContent?.includes("Inventory"))!;
    await act(async () => inventory.click());
    expect(location.search).toBe("?view=inventory");
    expect(document.querySelector(".item-screen")).toBeNull();
    expect(
      document.querySelector(".planner-top [aria-current]")?.textContent,
    ).toContain("Inventory");
  });

  it("returns a direct phone link to keyboard-accessible results", async () => {
    wide = false;
    await open("&item=" + TRUST);
    await until(() => document.querySelector(".item-screen"));
    await press(/^Close item details/);
    expect(location.search).toBe("?view=catalog");
    expect(document.activeElement).toBe(rows()[0]);
  });

  it("shows no stage on a narrow screen", async () => {
    wide = false;
    await open();
    expect(document.querySelector(".show-head")).toBeNull();
  });

  it("keeps the search and all filters at the top of a phone", async () => {
    wide = false;
    await open();
    const bar = document.querySelector<HTMLElement>(".finder-bar")!;
    expect(bar.querySelector('[aria-label="Search Database"]')).toBeTruthy();
    const css = readFileSync("src/components/planner/database.css", "utf8");
    expect(css).toMatch(/\.finder-bar \{\s*position: sticky;\s*top: 0;/);
    // Deep in the list, which on a phone scrolls with the page.
    vi.spyOn(
      HTMLUListElement.prototype,
      "getBoundingClientRect",
    ).mockReturnValue({ top: -9000 } as DOMRect);
    const moved = vi.fn();
    vi.stubGlobal("scrollBy", moved);
    await press(/^Filters/);
    const sheet = bar.querySelector<HTMLElement>(".filter-sheet")!;
    expect(moved).not.toHaveBeenCalled();
    for (const name of ["Item kind", "Element", "Ammo", "Rarity", "Find roll"])
      expect(sheet.querySelector(`[aria-label="${name}"]`)).toBeTruthy();
    // The new list starts under the search box.
    await act(async () =>
      sheet.querySelector<HTMLElement>('[data-value="Void"]')!.click(),
    );
    expect(moved).toHaveBeenCalledWith(0, -9000);
    expect(button(/^Filters/).textContent).toContain("1");
    await press(/^Show results/);
    expect(bar.querySelector(".filter-sheet")).toBeNull();
    expect(document.activeElement).toBe(button(/^Filters/));
  });

  it("offers a way out of no matches and of a failed request", async () => {
    await open();
    await fill("Search Database", "zzzz");
    await until(() => text(".blank").includes("No matches"));
    offline = true;
    await press(/^Clear search/);
    await fill("Search Database", "trust");
    await until(() => text(".blank[role=alert]"));
    offline = false;
    await press(/^Retry/);
    await until(() => text(".entry strong") === "Trust");
  });
});

describe("Database list, on a bad day", () => {
  it("offers the rest of a page again when a later part fails", async () => {
    tall = 1e5;
    localStorage.setItem("d2bp:database:page-size", "40");
    await open();
    broken = "80";
    await fill("Items per page", "120");
    await until(() => document.querySelector(".entries-rest"));
    const list = document.querySelector<HTMLElement>(".entries")!;
    expect(rows()).toHaveLength(80);
    expect(list.style.getPropertyValue("--rows")).toBe("80");
    expect(text(".browser-foot")).toContain("1–80 of 8,237");
    broken = "";
    holdAnswers();
    await press(/^Retry/);
    expect(list.getAttribute("aria-busy")).toBe("true");
    answer();
    await until(() => rows().length === 120);
    expect(document.querySelector(".entries-rest")).toBeNull();
    expect(list.getAttribute("aria-busy")).toBe("false");
  });

  it("opens the first match when Enter comes before the answer", async () => {
    await open();
    holdAnswers();
    await act(async () => button(/^Void$/).focus());
    await key("/");
    await fill("Search Database", "sunshot");
    await key("Enter");
    expect(location.search).toBe("?view=catalog");
    answer();
    await until(() => text(".item-screen h1") === "Sunshot");
  });

  it("keeps an Enter in the search box from pressing Back", async () => {
    await open();
    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      document
        .querySelector('[aria-label="Search Database"]')!
        .dispatchEvent(enter);
    });
    expect(location.search).toContain("item=" + rows()[0].dataset.hash);
    expect(enter.defaultPrevented).toBe(true);
  });

  it("forgets that Enter once the search changes", async () => {
    await open();
    holdAnswers();
    await act(async () => button(/^Void$/).focus());
    await key("/");
    await fill("Search Database", "sunshot");
    await key("Enter");
    await fill("Search Database", "fatebringer");
    answer();
    await until(() => text(".entry strong") === "Fatebringer");
    await wait(60);
    expect(document.querySelector(".item-screen")).toBeNull();
  });

  it("keeps focus near a filter that was removed", async () => {
    await open();
    await press(/^Solar$/);
    await press(/^Primary$/);
    const chip = button(/^Remove Element/);
    await act(async () => {
      chip.focus();
      chip.click();
    });
    expect(document.activeElement).toBe(button(/^Remove Ammo/));
    await act(async () => button(/^Remove Ammo/).click());
    expect(document.activeElement!.getAttribute("aria-label")).toBe(
      "Search Database",
    );
    await press(/^Solar$/);
    await act(async () => {
      button(/^Clear filters/).focus();
      button(/^Clear filters/).click();
    });
    expect(document.activeElement!.getAttribute("aria-label")).toBe(
      "Search Database",
    );
  });

  it("goes back once for two presses", async () => {
    await open();
    const row = rows()[0];
    await act(async () => row.click());
    await until(() => document.querySelector(".item-screen"));
    const back = vi.spyOn(history, "back");
    await act(async () => {
      button(/^Close item details/).click();
      button(/^Close item details/).click();
    });
    expect(back).toHaveBeenCalledTimes(1);
    await until(() => !document.querySelector(".item-screen"));
    await act(async () => row.click());
    await until(() => document.querySelector(".item-screen"));
    await press(/^Close item details/);
    await until(() => !document.querySelector(".item-screen"));
  });

  it("names every weapon type in the filters", async () => {
    await open();
    await press(/^Filters/);
    expect(
      Array.from(
        document.querySelectorAll('[data-group="type"] button'),
        (b) => b.textContent,
      ),
    ).toEqual(types);
  });
});

describe("Database search in the browser", () => {
  it("answers each letter at once, without the server", async () => {
    indexed = true;
    await open();
    await act(loadIndex);
    calls = [];
    for (const typed of ["t", "tr", "trust"])
      await fill("Search Database", typed);
    expect(text(".entry strong")).toBe("Trust");
    await fill("Items per page", "200");
    await fill("Search Database", "");
    tall = 200 * 56;
    await scrollList(0);
    expect(rows()).toHaveLength(200);
    tall = 560;
    await scrollList(0);
    await press(/^Next page/);
    expect(text(".browser-foot")).toContain("201–400 of 8,237");
    expect(searchCalls()).toEqual([]);
  });

  it("finds what the server finds, in the same order", async () => {
    const run = createCatalogSearch(catalogIndex());
    for (const wanted of [
      {},
      { text: "fatebringer" },
      { element: "Solar", type: "Hand Cannon" },
      { kind: "armor", class: "Titan" },
      { perks: "firefly, explosive payload" },
    ]) {
      const req = request({ ...noFilters, ...wanted });
      const all = matches(run, req);
      const params = new URLSearchParams(req.key);
      const perks = params.get("perks")!.split(",").filter(Boolean);
      const page = catalogSearch(
        params.get("q")!,
        perks,
        params.get("kind")!,
        0,
      );
      expect(all.count).toBe(page.count);
      expect(all.rows.slice(0, 40)).toEqual(page.results);
    }
    const fusion = matches(
      run,
      request({ ...noFilters, type: "Fusion Rifle" }),
    );
    expect(new Set(fusion.rows.map((r) => r.type))).toEqual(
      new Set(["Fusion Rifle"]),
    );
  });

  it("says where an item comes from", async () => {
    const { source } = catalogDetail(ODDS)!;
    expect(source).toBeTruthy();
    await open("&item=" + ODDS);
    await until(() => text(".item-screen .source") === source);
  });

  it("takes over when the server stops answering", async () => {
    await open();
    offline = true;
    await fill("Search Database", "sunshot");
    await until(() => text(".blank").includes("Couldn’t load"));
    offline = false;
    indexed = true;
    await press(/^Retry/);
    await until(() => text(".entry strong") === "Sunshot");
  });

  it("asks again without a version the server no longer has", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      return url.includes("version=")
        ? Response.json({}, { status: 409 })
        : Response.json({ ok: true });
    });
    const store = new Store<unknown>(2);
    store.hold("hash=1&version=old");
    await until(() => store.peek("hash=1&version=old"));
    expect(asked).toEqual([
      "/api/destiny/catalog?hash=1&version=old",
      "/api/destiny/catalog?hash=1",
    ]);
  });
});

describe("Database requests", () => {
  it("are shared, and cancelled once nobody waits", async () => {
    const signals: AbortSignal[] = [];
    // Never answers, so only a cancel can end it.
    vi.stubGlobal("fetch", (_: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise<Response>(() => {});
    });
    const store = new Store<unknown>(5);
    const [one, two] = [store.hold("a"), store.hold("a")];
    expect(signals).toHaveLength(1);
    one();
    await wait(1);
    expect(signals[0].aborted).toBe(false);
    two();
    await until(() => signals[0].aborted);
    expect(store.has("a")).toBe(false);
  });

  it("forget the oldest answers first", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ ok: true }));
    const store = new Store<unknown>(2);
    for (const name of ["a", "b", "c"]) {
      const release = store.hold(name);
      await until(() => store.peek(name));
      release();
    }
    expect(["a", "b", "c"].map((n) => store.has(n))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("use the server's filter words and one side at a time", () => {
    const smg = toggled({ ...noFilters }, "type", "Submachine Gun");
    expect(request(smg).key).toContain("type%3Asubmachine-gun");
    const titan = toggled(smg, "class", "Titan");
    expect([titan.type, titan.class]).toEqual(["", "Titan"]);
    expect(toggled(titan, "class", "Titan").class).toBe("");
  });

  it("ask for every part of a long page at once", () => {
    expect(plan(request(noFilters), 1, 120)).toEqual([120, 160, 200]);
  });

  it("ask for the parts in view of a list of everything", async () => {
    const req = request(noFilters);
    expect(plan(req, 0, ALL, [500, 530])).toEqual([0]);
    searches.hold(req.key + "&offset=0");
    await until(() => searches.peek(req.key + "&offset=0"));
    expect(plan(req, 0, ALL, [0, 30])).toEqual([0]);
    expect(plan(req, 0, ALL, [500, 530])).toEqual([0, 480, 520]);
    expect(plan(req, 0, ALL, [8230, 8260])).toEqual([0, 8200]);
    const page = read(req, 0, ALL, [500, 530])!;
    expect(page.rows).toHaveLength(8237);
    expect(page.done).toBe(false);
  });

  it("keep linear fusion rifles out of fusion rifles", async () => {
    const req = request({ ...noFilters, type: "Fusion Rifle" });
    for (let i = 0; i < 2; i++) {
      const parts = plan(req, 0, 40).map((o) => req.key + "&offset=" + o);
      parts.forEach((part) => searches.hold(part));
      await until(() => parts.every((part) => searches.peek(part)));
    }
    const page = read(req, 0, 40)!;
    expect(new Set(page.rows.map((r) => r!.type))).toEqual(
      new Set(["Fusion Rifle"]),
    );
  });
});

describe("Database filters", () => {
  it.each([
    ...types.map((v) => ["type", v] as const),
    ...rarities.map((v) => ["rarity", v] as const),
  ])("find only their own %s: %s", (group, value) => {
    const { key, keep } = request({ ...noFilters, [group]: value });
    const params = new URLSearchParams(key);
    const found = new Set<string>();
    for (let offset = 0, count = 1; offset < count; offset += 40) {
      const page = catalogSearch(params.get("q")!, [], "", offset);
      count = page.count;
      for (const row of page.results)
        if (!keep || keep(row)) found.add(row[group]);
    }
    expect([...found]).toEqual([value]);
  });
});

describe("Database item page", () => {
  const column = (name: string) =>
    Array.from(document.querySelectorAll(".perk-column")).find((c) =>
      c.textContent!.startsWith(name),
    )!;

  it("puts each perk in the column of its slot", async () => {
    const { item } = catalogDetail(ODDS)!;
    const columns = perkColumns(item);
    expect(columns.map((c) => c.label)).toEqual([
      "Barrel",
      "Magazine",
      "Trait 1",
      "Trait 2",
      "Origin",
    ]);
    expect(columns.flatMap((c) => c.plugs).some((p) => p.enhanced)).toBe(false);
    await open("&item=" + ODDS);
    await until(() => document.querySelector(".perk-column"));
    expect(
      column("Trait 1").querySelector('[aria-label^="No Distractions"]'),
    ).toBeTruthy();
    expect(
      column("Trait 2").querySelector('[aria-label^="No Distractions"]'),
    ).toBeNull();
  });

  it("stands every perk of a slot in one column", async () => {
    await open("&item=" + ODDS);
    await until(() => document.querySelector(".perk-column"));
    expect(column("Barrel").querySelectorAll(".perk")).toHaveLength(9);
    // The circles are sized for the longest one.
    expect(
      document
        .querySelector<HTMLElement>(".perk-columns")!
        .style.getPropertyValue("--tall"),
    ).toBe("12");
    await until(() => document.querySelector(".show-perks"));
    expect(
      document
        .querySelector<HTMLElement>(".show-perks")!
        .style.getPropertyValue("--tall"),
    ).toBeTruthy();
  });

  it("swaps the roll for its enhanced perks and back", async () => {
    const reload = () =>
      Array.from(document.querySelectorAll(".measure"))
        .find((m) => m.textContent!.startsWith("Reload Speed"))!
        .querySelector("b")!.textContent;
    const toggle = () => press(/^Enhanced$/);
    await open("&item=" + TRUST);
    await until(() => document.querySelector(".perk-column"));
    await press(/^Explosive Payload/);
    expect(reload()).toBe("50");
    await toggle();
    const chosen = button(/^Enhanced Explosive Payload/);
    expect(chosen.getAttribute("aria-pressed")).toBe("true");
    expect(chosen.dataset.enhanced).toBe("true");
    expect(chosen.querySelector(".perk-enhanced")).toBeTruthy();
    expect(reload()).toBe("55");
    await act(async () => chosen.focus());
    expect(text(".effect-title strong")).toBe("Enhanced Explosive Payload");
    expect(
      document.querySelector(".effect-title .perk-emblem .perk-enhanced"),
    ).toBeTruthy();
    expect(chosen.querySelector(".perk-check")).toBeTruthy();
    expect(text(".effect-enhanced")).toMatch(
      /Compared with Explosive Payload.*Reload Speed \+5/,
    );
    await press(/^Enhanced Outlaw/);
    expect(button(/^Enhanced Outlaw/).dataset.preview).toBe("true");
    await toggle();
    expect(button(/^Outlaw/).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".perk[data-enhanced]")).toBeNull();
    expect(reload()).toBe("50");
    await press(/^Undo choice/);
    expect(reload()).toBe("55");
    await press(/^Reset roll/);
    expect(location.search).not.toMatch(/enhanced|roll/);
  });

  const load = async (hash: number, roll: string) => {
    const mods = roll.split(",").map((pair) => {
      const [index, plug] = pair.split("-").map(Number);
      return { index, hash: plug };
    });
    const { version } = catalogDetail(hash)!;
    await open(rollLink(hash, mods, version).replace("/?view=catalog", ""));
    await until(() => document.querySelector(".perk-column"));
  };
  const lever = () => button(/^Enhanced$/).getAttribute("aria-checked");
  const stat = (name: string) =>
    Array.from(document.querySelectorAll(".measure"))
      .find((m) => m.textContent!.startsWith(name))!
      .querySelector("b")!.textContent;

  it("opens a link with enhanced perks as it is", async () => {
    const roll = "1-1147230557,4-64866129";
    await load(TRUST, roll);
    expect(lever()).toBe("true");
    expect(stat("Range")).toBe("49");
    for (const name of [
      /^Enhanced Hammer-Forged Rifling/,
      /^Enhanced Explosive Payload/,
    ])
      expect(button(name).getAttribute("aria-pressed")).toBe("true");
    expect(text(".inspect-mode")).toContain(
      "Theoretical roll. Not every copy can be enhanced.",
    );
    // Both ways, with the hash of each perk in the link.
    await press(/^Enhanced$/);
    expect(stat("Range")).toBe("47");
    expect(location.search).toContain("1-3250034553");
    expect(location.search).not.toContain("64866129");
    await press(/^Enhanced$/);
    expect(new URLSearchParams(location.search).get("roll")).toBe(roll);
    expect(location.search).not.toContain("enhanced");
  });

  it("keeps a normal perk that a link mixes with enhanced ones", async () => {
    const roll = "1-3250034553,4-64866129";
    await load(TRUST, roll);
    expect(lever()).toBe("true");
    expect(button(/^Hammer-Forged Rifling/).dataset.picked).toBe("true");
    expect(stat("Range")).toBe("47");
    await press(/^Enhanced Hammer-Forged Rifling/);
    expect(stat("Range")).toBe("49");
    expect(location.search).toContain("1-1147230557");
    await press(/^Undo choice/);
    expect(new URLSearchParams(location.search).get("roll")).toBe(roll);
  });

  it("tells two perks with one name apart", async () => {
    await load(2150643740, "2-3839493627");
    const [chosen] = Array.from(
      document.querySelectorAll<HTMLElement>(".perk"),
    ).filter((b) => b.dataset.picked && b.dataset.preview);
    expect(chosen.getAttribute("aria-label")).toMatch(
      /^Enhanced Battery · Enhanced version/,
    );
    expect(chosen.querySelector(".perk-enhanced")).toBeTruthy();
    await press(/^Enhanced$/);
    const normal = Array.from(
      document.querySelectorAll<HTMLElement>(".perk"),
    ).filter((b) => b.dataset.picked && b.dataset.preview);
    expect(normal).toHaveLength(1);
    expect(normal[0].getAttribute("aria-label")).not.toContain("version");
    expect(normal[0].querySelector(".perk-enhanced")).toBeNull();
    expect(text(".roll-line")).toContain("Enhanced Battery");
  });

  it("lets a default that is enhanced be selected again", async () => {
    const { item } = catalogDetail(3428521585)!; // Insidious
    const slot = item.sockets.find((s) => s.index === 4)!;
    expect(slot).toMatchObject({ name: "Turnabout", enhanced: true });
    await open("&item=3428521585");
    await until(() => document.querySelector(".perk-column"));
    await press(/^Enhanced$/);
    const original = button(/^Enhanced Turnabout/);
    expect(original.getAttribute("aria-label")).toMatch(/Default/);
    expect(original.dataset.original).toBe("true");
    const other = Array.from(
      original.closest(".perk-column")!.querySelectorAll("button"),
    ).find((b) => b !== original)!;
    await act(async () => other.click());
    expect(original.dataset.picked).toBeUndefined();
    expect(original.getAttribute("aria-label")).toMatch(/Default/);
    expect(location.search).toMatch(/roll=[^&]*4-/);
    await act(async () => original.click());
    expect(original.dataset.picked).toBe("true");
    expect(decodeURIComponent(location.search)).not.toMatch(/[=,]4-/);
    await press(/^Enhanced$/);
    expect(button(/^Enhanced Turnabout/).dataset.picked).toBe("true");
  });

  it("says when a weapon lists no enhanced traits", async () => {
    await open("&item=2171478765");
    await until(() => document.querySelector(".perk-column"));
    expect(text(".enhance-note")).toBe("");
    await press(/^Enhanced$/);
    expect(text(".enhance-note")).toBe("No enhanced traits listed");
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await open("&item=" + TRUST);
    await until(() => document.querySelector(".perk-column"));
    await press(/^Enhanced$/);
    expect(text(".enhance-note")).toBe("");
  });

  it("enhances only what the pool of the item lists", async () => {
    const { item } = catalogDetail(ODDS)!;
    for (const { slot, plugs } of perkColumns(item, [], true))
      for (const p of plugs)
        if (p !== slot) expect(slot.reusablePlugs).toContain(p);
    const magazine = perkColumns(item, [], true)[1].plugs;
    expect(magazine.find((p) => p.name === "Drop Mag")!.enhanced).toBeFalsy();
    const lifted = convertRoll(item, [], true);
    expect(lifted.length).toBeGreaterThan(0);
    for (const m of lifted)
      expect(
        item.sockets
          .find((s) => s.index === m.index)!
          .reusablePlugs.find((p) => p.plugHash === m.hash)!.enhanced,
      ).toBe(true);
    expect(convertRoll(item, lifted, false)).toEqual([]);
  });

  it("pairs both versions of Pulse Monitor", () => {
    const { item } = catalogDetail(963732594)!;
    const slot = item.sockets.find((s) => s.index === 3)!;
    for (const hash of [1685378950, 320071920]) {
      const mods = [{ index: 3, hash }];
      const normal = convertRoll(item, mods, false);
      expect(choice(slot, normal).enhanced).toBeFalsy();
      expect(choice(slot, normal).name).toBe("Pulse Monitor");
      expect(convertRoll(item, normal, true)).toEqual(mods);
      expect(
        perkColumns(item, mods, true)
          .find((c) => c.slot === slot)!
          .plugs.some((p) => p.plugHash === hash),
      ).toBe(true);
    }
  });

  it("leaves a copy with the perks it has", () => {
    const item: Item = {
      ...structuredClone(catalogDetail(TRUST)!.item),
      id: "copy",
      itemInstanceId: "copy",
      location: "vault",
    };
    const slot = item.sockets.find((s) => s.index === 1)!;
    const barrel = slot.reusablePlugs.find((p) => p.plugHash === 1147230557)!;
    barrel.canInsert = false;
    const normal = slot.reusablePlugs.find((p) => p.plugHash === 3250034553)!;
    // Its card still tells what the enhanced version does.
    expect(twinOf(item, slot, normal)).toBe(barrel);
    expect(
      perkColumns(item)
        .find((c) => c.slot === slot)!
        .plugs.includes(barrel),
    ).toBe(true);
  });

  it("keeps headings above desktop and touch perk pools in both viewers", () => {
    const detail = readFileSync("src/components/planner/inspect.css", "utf8");
    const preview = readFileSync("src/components/planner/database.css", "utf8");
    expect(preview).toMatch(
      /\.show-perks > div \{[^}]*flex-direction: column;/,
    );
    expect(detail).toMatch(/\.perk-column \{[^}]*flex-direction: column;/);
    expect(detail).toMatch(/\.perk-column > small \{[^}]*top: 0;/);
    expect(detail).toMatch(/\.perk-column > small \{[^}]*grid-row: 1;/);
    expect(detail).toMatch(/\.perk-column > div \{[^}]*grid-row: 2;/);
  });

  it("sizes fourteen perks for a small laptop", () => {
    const css = readFileSync("src/components/planner/inspect.css", "utf8");
    const block = css.slice(css.indexOf("(max-height: 860px)"));
    const px = (name: string) =>
      Number(block.match(RegExp("--" + name + ": (\\d+)px"))![1]);
    expect(px("least")).toBeGreaterThanOrEqual(24);
    expect(14 * (px("least") + px("gap")) + px("used")).toBeLessThanOrEqual(
      720,
    );
    // Past that, the names stay in view.
    expect(css).toMatch(/\.perk-column > small \{\s*position: sticky;/);
    const stage = readFileSync("src/components/planner/database.css", "utf8");
    expect(stage).toMatch(/--size: clamp\(24px,/);
  });

  it("shows Bungie's icon for a weapon stat that has one", async () => {
    await open("&item=" + TRUST);
    await until(() => document.querySelector(".measure"));
    const rows = [".measure", ".show-stats > div"].map((s) =>
      Array.from(document.querySelectorAll(s)),
    );
    for (const list of rows) {
      const row = (name: string) =>
        list.find((m) => m.textContent!.startsWith(name))!;
      expect(row("Range").querySelector(".stat-glyph")!.innerHTML).toContain(
        "weapon_upgrade_range",
      );
      expect(row("Zoom").querySelector(".stat-glyph")!.innerHTML).toBe("");
    }
  });

  it("previews with one press and restores with another", async () => {
    await open("&item=" + ODDS);
    await until(() => document.querySelector(".perk-column"));
    const [first] = column("Barrel").querySelectorAll("button");
    const other = button(/^Arrowhead Brake/);
    await act(async () => other.click());
    expect(other.getAttribute("aria-pressed")).toBe("true");
    expect(other.dataset.preview).toBe("true");
    expect(location.search).toContain("roll=");
    expect(document.querySelector(".detail-stats small")).toBeTruthy();
    await act(async () => first.click());
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("[data-preview]")).toBeNull();
  });

  it("shows each masterwork once", async () => {
    await open("&item=" + ODDS);
    await until(() => document.querySelector(".mod-row"));
    const names = Array.from(
      document.querySelectorAll(".mod-row .mod-square"),
    ).map((b) => b.getAttribute("aria-label")!.split(" · ")[0]);
    const masterworks = names.filter((n) => n.startsWith("Masterworked"));
    expect(masterworks.length).toBeGreaterThan(3);
    expect(new Set(masterworks).size).toBe(masterworks.length);
    expect(names.some((n) => /^Tier \d/.test(n))).toBe(false);
  });

  it("keeps the masterwork that adds stats by tier apart", async () => {
    await open("&item=" + ODDS);
    await until(() => document.querySelector(".mod-row"));
    const name = "Masterworked: Stability";
    await act(async () => button(RegExp("^" + name + " · ")).focus());
    expect(text(".effect")).not.toContain("weapon's tier");
    const other = button(RegExp("^" + name + " \\(tiered\\) · "));
    await act(async () => other.click());
    expect(text(".effect")).toContain("equal to the weapon's tier");
    expect(other.getAttribute("aria-pressed")).toBe("true");
  });

  it("pairs Golden Tricorn with its enhanced version", async () => {
    const plugs = catalogDetail(2198166292)!.item.sockets.flatMap(
      (s) => s.reusablePlugs,
    );
    const enhanced = plugs.find((p) => p.plugHash === 4290541820)!;
    expect(title(enhanced)).toBe("Golden Tricorn Enhanced");
    await open("&item=2198166292");
    await until(() => document.querySelector(".perk-column"));
    await act(async () => button(/^Golden Tricorn/).focus());
    expect(text(".effect-enhanced")).toContain("improved duration");
  });

  it("explains the enhanced version in the card of the perk", async () => {
    await open("&item=" + ODDS);
    await until(() => document.querySelector(".perk-column"));
    await act(async () => button(/^No Distractions/).focus());
    await until(() => document.querySelector(".effect-enhanced"));
    expect(text(".effect-title strong")).toBe("No Distractions");
    expect(text(".effect-enhanced")).toContain("Enhanced");
  });

  it("names a frame without the word Enhanced", () => {
    const frame = {
      name: "Enhanced Precision Frame",
      enhanced: true,
      category: "intrinsics",
      role: "Intrinsic",
    } as Item["sockets"][number];
    expect(title(frame)).toBe("Precision Frame");
    expect(title({ ...frame, category: "frames", name: "Outlaw" })).toBe(
      "Enhanced Outlaw",
    );
  });

  it("opens the version of a link", async () => {
    await open("&item=" + TRUST);
    await until(() => text(".item-screen h1") === "Trust");
    expect(frameOf(catalogDetail(TRUST)!.item)?.name).toBe("Precision Frame");
  });
});

describe("Database versions", () => {
  // Two have the same season mark and no source. The third has both of its own.
  const JOXER = 2150012406;
  const TWIN = 3538003989;
  const OTHER = 157601190;
  // Neither a season mark nor a source.
  const BLANK = 3349439959;
  const detail = (hash: number) => catalogDetail(hash)!;
  const line = (n: number) =>
    document
      .querySelectorAll(".versions li")
      [n].textContent!.replace(/\s+/g, " ");

  it("says a version is not identified instead of guessing its season", () => {
    expect(sourceNote(detail(OTHER))).toBe(detail(OTHER).source);
    expect(sourceNote(detail(JOXER))).toMatch(
      /^Version not identified: no source, and another/,
    );
    expect(sourceNote(detail(BLANK))).toBe(
      "Version not identified: no season mark or source.",
    );
    // Trust has a mark no other version has.
    expect(sourceNote(detail(TRUST))).toBe(
      "Source not listed. The icon shows the season mark.",
    );
  });

  it("identifies a version only by a mark and source of its own", () => {
    const all = [JOXER, TWIN, OTHER].map(detail);
    expect(all.map((d) => unidentified(d, all))).toEqual([
      "no source, and another version has the same season mark",
      "no source, and another version has the same season mark",
      undefined,
    ]);
    expect(unidentified(detail(BLANK), [])).toBe("no season mark or source");
    const same = { ...all[2], item: { ...all[2].item, itemHash: 1 } };
    expect(unidentified(all[2], [all[2], same])).toBe(
      "same season mark and source as another version",
    );
  });

  it("says the same of a version on its page and in the list", async () => {
    // Terminus Horizon has no source, and another has its season mark.
    const horizon = 4267192886;
    // All Dead Man's Tales have one season mark and one source.
    const tale = 2188764214;
    expect(sourceNote(detail(tale))).toBe(
      detail(tale).source + " · Another version has the same season mark.",
    );
    for (const [hash, why] of [
      [horizon, "no source, and another version has the same season mark"],
      [tale, "same season mark and source as another version"],
    ] as const) {
      await open("&item=" + hash);
      await until(() => document.querySelector(".page-kind"));
      await press(/^\d versions/);
      await until(() => line(0).includes("Version not identified: " + why));
      if (hash === horizon) expect(text(".item-screen .source")).toContain(why);
      act(() => root.unmount());
      root = createRoot(
        document.body.appendChild(document.createElement("div")),
      );
    }
  });

  it("does not take an empty watermark for a season mark", async () => {
    const star = 3159160837;
    expect(detail(star).item.iconLayers.watermark).toBeTruthy();
    expect(seasonMark(detail(star).item.iconLayers.watermark)).toBeUndefined();
    expect(sourceNote(detail(star))).toBe(
      "Version not identified: no season mark or source.",
    );
  });

  it("leaves out armor of another slot or class with the same name", () => {
    const vigil = catalogIndex().items.find(
      (i: Summary) => i.name === "Vigil of Heroes",
    )!;
    const all = detail(vigil.hash);
    const own = versionsOf(all);
    expect(own.length).toBeLessThan(all.versions.length);
    expect(
      own.every(
        (v) => v.slot === vigil.slot && v.classType === vigil.classType,
      ),
    ).toBe(true);
  });

  it("shows the mark and source of every version on the item page", async () => {
    await open("&item=" + JOXER);
    await until(() => document.querySelector(".page-kind"));
    // Neighbours in the list behind can load meanwhile, so only these count.
    const asked = () =>
      [JOXER, TWIN, OTHER].map(
        (h) => calls.filter((c) => c.get("hash") === String(h)).length,
      );
    expect(asked()).toEqual([1, 0, 0]);
    await press(/^3 versions/);
    await until(() => line(2).includes("Lord Shaxx"));
    expect(asked()).toEqual([1, 1, 1]);
    expect(line(0)).toContain("Source not listed");
    expect(line(0)).toContain("Version not identified");
    expect(line(0)).toContain("#" + JOXER);
    expect(line(0)).toContain("Open now");
    expect(line(1)).toContain("Same season mark as the open version");
    expect(line(2)).toContain("Different season mark");
    expect(line(2)).not.toContain("not identified");
    for (const li of document.querySelectorAll(".versions li"))
      expect(li.querySelector("img.tile-layer")).toBeTruthy();
    expect(text(".versions")).toContain("The game data has no season names.");
  });

  it("closes the versions with Escape and opens one with a press", async () => {
    await open("&item=" + JOXER);
    await until(() => document.querySelector(".page-kind"));
    await press(/^3 versions/);
    await key("Escape");
    expect(document.querySelector(".versions")).toBeNull();
    expect(document.querySelector(".item-screen")).toBeTruthy();
    expect(document.activeElement).toBe(button(/^3 versions/));
    await press(/^3 versions/);
    await act(async () =>
      document.querySelectorAll<HTMLElement>(".versions li button")[2].click(),
    );
    await until(() => location.search.includes("item=" + OTHER));
    await until(() => text(".item-screen .source").includes("Lord Shaxx"));
  });

  it("says when a source could not be loaded", async () => {
    await open("&item=" + JOXER);
    await until(() => document.querySelector(".page-kind"));
    offline = true;
    await press(/^3 versions/);
    await until(() => line(2).includes("Couldn’t load the source"));
    // This one has no source, which its own details already say.
    expect(line(0)).toContain("Version not identified: no source");
    expect(line(2)).not.toContain("not identified");
    expect(line(2)).not.toContain("Source not listed");
  });

  it("shows the season mark beside the hash of versions in the list", async () => {
    await open();
    await fill("Search Database", "farseeker's casque");
    await until(() => rows().length === 4);
    const entry = (hash: number) =>
      document.querySelector(`.entry[data-hash="${hash}"]`)!;
    expect(entry(40512774).textContent).toContain("No season mark");
    expect(entry(40512774).querySelector(".season-mark")).toBeNull();
    expect(entry(2854973517).querySelector(".season-mark img")).toBeTruthy();
    expect(entry(2854973517).querySelector(".tile-layer")).toBeTruthy();
  });
});

describe("Database copies and rolls", () => {
  const draft: Draft = {
    name: "",
    selected: {},
    pins: [],
    excluded: [],
    targets: [0, 0, 0, 0, 0, 0],
    priority: 0,
    sets: {},
    allowMods: true,
    mods: {},
  };
  const copy = (id: string, itemHash = TRUST) =>
    ({
      ...catalogDetail(TRUST)!.item,
      itemHash,
      id,
      location: "vault",
    }) as Item;
  const on = (id: string, characterId: string, rest: Partial<Item> = {}) =>
    ({ ...copy(id), characterId, location: "carried", ...rest }) as Item;
  // The place comes with a copy number, as in the planner.
  const where = (i: Item) =>
    (i.characterId?.replace(/\d/, "") ?? "Vault") + " · Copy 1";
  async function page(items: Item[], complete?: boolean, search = "") {
    history.replaceState(null, "", "/?view=catalog" + search);
    await act(async () =>
      root.render(
        <Database
          initial="trust"
          topBar={() => null}
          draft={draft}
          gear={[]}
          items={items}
          identify={where}
          owned={() => {}}
          complete={complete}
        />,
      ),
    );
    await until(() => document.querySelector(`[data-hash="${TRUST}"]`));
    if (search) await until(() => document.querySelector(".page-kind"));
  }
  const entry = () => text(`[data-hash="${TRUST}"]`);

  it("counts copies and names each place once", () => {
    const owned = countOwned([copy("a"), on("b", "Hunter1"), copy("c")], where);
    expect(owned.get(TRUST)).toEqual({
      count: 3,
      sample: false,
      places: ["Vault", "Hunter"],
    });
    expect(ownedText(owned.get(TRUST), true)).toBe("You own 3 · Vault, Hunter");
    expect(ownedText(owned.get(TRUST), false)).toBe(
      "You own 3+ · Vault, Hunter",
    );
    // Nobody said whether the sync is complete, so this claims no total.
    expect(ownedText(owned.get(TRUST))).toBe("3 loaded · Vault, Hunter");
    const sample = countOwned([copy("sample-1")], where).get(TRUST);
    expect(ownedText(sample)).toBe("1 in the sample gear");
  });

  it("tells the Postmaster, equipped copies and two Guardians apart", () => {
    const places = (...items: Item[]) =>
      countOwned(items, where).get(TRUST)!.places;
    expect(
      places(
        on("a", "Hunter1", { location: "postmaster" }),
        on("b", "Hunter1"),
        on("c", "Hunter2"),
      ),
    ).toEqual(["Hunter Postmaster", "2 Hunters"]);
    const worn = { location: "equipped", isEquipped: true } as const;
    expect(
      places(on("a", "Hunter1", worn), on("b", "Hunter1"), on("c", "Titan1")),
    ).toEqual(["Hunter (1 equipped)", "Titan"]);
    expect(places(on("a", "Titan1", worn))).toEqual(["Titan (equipped)"]);
  });

  it("does not say armor is missing when other classes may be left out", async () => {
    const mark = catalogDetail(3159160837)!.item.itemHash!;
    await page([], undefined, "&item=" + mark);
    expect(document.querySelector(".kind-owned")).toBeNull();
    await page([], false, "&item=" + mark);
    expect(text(".kind-owned")).toContain("No copy loaded");
  });

  it("says a copy is not owned only after a complete sync", async () => {
    expect(ownedText(undefined)).toBe("No copy loaded");
    expect(ownedText(undefined, false)).toBe("No copy loaded");
    expect(ownedText(undefined, true)).toBe("You don’t own this");
    await page([], false, "&item=" + TRUST);
    expect(text(".kind-owned")).toContain("No copy loaded");
    expect(text(".page-kind")).not.toMatch(/don’t own/);
    // The page behind says "You have no matching copy", which this hides.
    expect(
      document.querySelector(".page-kind")!.hasAttribute("data-complete"),
    ).toBe(false);
    expect(readFileSync("src/components/planner/database.css", "utf8")).toMatch(
      /page-kind:not\(\[data-complete\]\)\)\s+\.foot-main\s+> span:not\(\.foot-note\) \{\s+display: none/,
    );
    await page([], true, "&item=" + TRUST);
    expect(text(".kind-owned")).toContain("You don’t own this");
  });

  it("shows in the list how many copies there are and where", async () => {
    const two = [copy("a"), on("b", "Hunter1")];
    await page(two);
    expect(entry()).toContain("2 loaded");
    expect(entry()).toContain("Vault, Hunter");
    await page(two, true);
    expect(entry()).toContain("2 owned");
    await page(two, false);
    expect(entry()).toContain("2+ owned");
    await page([copy("sample-1")]);
    expect(entry()).toContain("1 sample");
    expect(entry()).not.toContain("owned");
  });

  it("shows the active roll and its stat changes with the art", async () => {
    await page([], true, "&item=174192097");
    await until(() => document.querySelector(".item-stage .roll-now"));
    // The game sets no barrel, magazine or traits for Trust.
    expect(text(".item-stage .roll-now")).toContain("4 perks not picked");
    expect(text(".item-stage .roll-now")).toContain("From base stats");
    const line = () => text(".inspect-side > .roll-now");
    expect(line()).toContain("Fluted Barrel · Light Mag · Eye of the Storm");
    expect(line()).toContain("No stat changes");
    await press(/^Corkscrew Rifling/);
    expect(line()).toMatch(/^Corkscrew Rifling · Light Mag/);
    // The same numbers as the table under it.
    const shown = Array.from(
      document.querySelectorAll(".inspect-side > .roll-now b"),
      (b) => b.textContent,
    );
    expect(shown.length).toBeGreaterThan(0);
    expect(shown).toEqual(
      Array.from(
        document.querySelectorAll(".measures .measure > small"),
        (d) => d.textContent,
      ).filter(Boolean),
    );
    await press(/^Reset roll/);
    expect(line()).toContain("No stat changes");
  });

  it("counts only what the named perks change in the preview", async () => {
    await page([]);
    await until(() => document.querySelector(".item-stage .roll-now"));
    // Precision Frame adds 25 to Airborne Effectiveness, and no perk does.
    expect(text(".item-stage .roll-now")).toBe(
      "Gun and Run · 4 perks not pickedFrom base statsNo stat changes",
    );
    // Liquid Coils changes Impact by an amount the game data doesn't settle.
    await fill("Search Database", "One Thousand Voices");
    await until(() => text(".item-stage .roll-now").includes("Liquid Coils"));
    const line = text(".item-stage .roll-now");
    expect(line).toContain("Impact unknown");
    expect(line).toContain("Stability +10");
    const stats = Array.from(
      document.querySelectorAll(".show-stats > div:not(.roll-now)"),
      (d) => d.textContent,
    );
    expect(stats).toContain("Impact—");
    expect(stats).toContain("Stability50");
  });

  it("names the catalog version, and a roll once a perk differs", async () => {
    const { item, version } = catalogDetail(TRUST)!;
    const slot = perkColumns(item)[0].slot;
    const other = slot.reusablePlugs.find((p) => p.plugHash !== slot.plugHash)!;
    const mods = [{ index: slot.index, hash: other.plugHash }];
    expect(isTheoretical(item, [])).toBe(false);
    expect(
      isTheoretical(item, [{ index: slot.index, hash: slot.plugHash }]),
    ).toBe(false);
    expect(isTheoretical(item, mods)).toBe(true);

    // A copy with other perks, which can't select these.
    const plain = copy("a");
    plain.sockets = plain.sockets.map((s) => ({ ...s, reusablePlugs: [] }));
    expect(copyHas([plain], TRUST, mods)).toBe(false);
    await page([plain], true, "&item=" + TRUST);
    expect(text(".item-stage .roll-kind")).toBe("Catalog version");
    expect(text(".page-kind .roll-kind")).toBe("Catalog version");
    await act(async () =>
      document.querySelectorAll<HTMLElement>(".perk-column button")[1].click(),
    );
    expect(text(".page-kind .roll-kind")).toBe("Theoretical roll");
    // The mark has another shape too, not only another color.
    expect(
      document.querySelector(".page-kind .lucide-pencil-ruler"),
    ).toBeTruthy();
    expect(text(".kind-hint")).toBe("Your picks. It may not be obtainable.");
    expect(text(".kind-owned")).toContain("You own 1 · Vault");
    // The footer offers a copy with these perks, so the bar says so too.
    const able = copy("b");
    able.sockets = able.sockets.map((s) => ({
      ...s,
      reusablePlugs: s.reusablePlugs.map((p) => ({
        ...p,
        canInsert: true,
        isEnabled: true,
      })),
    }));
    await page([plain, able], true, "&item=" + TRUST);
    expect(text(".kind-hint")).toBe(
      "Your picks. A copy you own has these perks.",
    );
    expect(text(".foot-main")).toContain("Inspect your copy (1)");
    await press(/^Reset roll/);
    expect(text(".page-kind .roll-kind")).toBe("Catalog version");

    // A shared link holds someone's picks.
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await page([], true, rollLink(TRUST, mods, version).replace(/^.*?&/, "&"));
    expect(text(".page-kind .roll-kind")).toBe("Theoretical roll");
  });
});
