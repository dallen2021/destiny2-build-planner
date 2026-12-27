// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Item } from "@/lib/planner/model";
import { baseDraft, options, SLOTS } from "@/lib/planner/model";
import { snapshot } from "@/lib/planner/library";
import { SAMPLE } from "@/lib/planner/sample";
import { search, type Request } from "@/lib/planner/search";
import { activeSubclass } from "./build-check";
import { Planner } from "./planner";

vi.mock("./stage3d", () => ({ Stage3D: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

const key = "d2bp:builds:v2:3:1000";
const hunter = SAMPLE.characters[0];
const base = baseDraft(SAMPLE.items, hunter, true);
const draft = { ...base, name: "Mine", targets: [0, 0, 0, 0, 0, 0] };
const kinetic = draft.selected["Kinetic Weapons"];
const nighthawk = SAMPLE.items.find((i) => i.name === "Celestial Nighthawk")!;
const entry = (id: string, change: Partial<typeof draft> = {}) =>
  snapshot(
    id,
    { ...draft, ...change },
    SAMPLE.items.filter((i) => Object.values(draft.selected).includes(i.id)),
    hunter.id,
    SAMPLE.manifestVersion,
    activeSubclass(SAMPLE.items, hunter.id),
  );

let root: Root;
let items: Item[];
const buttons = () => Array.from(document.querySelectorAll("button"));
const find = (name: string | RegExp) =>
  buttons().find((b) => {
    const label = b.getAttribute("aria-label") ?? b.textContent!.trim();
    return typeof name === "string" ? label === name : name.test(label);
  });
function button(name: string | RegExp) {
  const found = find(name);
  if (!found) throw Error("No button " + name);
  return found;
}
// A real press also moves focus.
const press = (name: string | RegExp) =>
  act(async () => {
    const target = button(name);
    target.focus();
    target.click();
  });
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ");
const saveButton = () => document.querySelector<HTMLButtonElement>(".save")!;
const library = () => JSON.parse(localStorage.getItem(key)!);
const wait = (ms = 5) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
async function refresh(next: Item[]) {
  items = next;
  await press("Refresh inventory");
  await wait();
}
async function open(...entries: ReturnType<typeof entry>[]) {
  localStorage.setItem(key, JSON.stringify(entries));
  await act(async () =>
    root.render(
      <Planner signedIn membership="1000" accounts={[]} view="library" />,
    ),
  );
  // The inventory and then the saved builds load after the first render.
  const name = "Open " + entries[0].draft.name;
  for (let i = 0; i < 50 && !find(name); i++) await wait();
  await press(name);
}

beforeEach(() => {
  items = SAMPLE.items;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async () =>
    Response.json({
      ...SAMPLE,
      items,
      membershipId: "1000",
      membershipType: 3,
      loadoutItems: [],
      partial: false,
      manifestMissingDefinitionCount: 0,
      fetchedAt: new Date(0).toISOString(),
    }),
  );
  // The solver runs in a worker. Run the same search in place.
  vi.stubGlobal(
    "Worker",
    class {
      onmessage?: (e: { data: unknown }) => void;
      postMessage(request: Request) {
        const data = search(request);
        setTimeout(() => this.onmessage?.({ data }), 0);
      }
      terminate() {}
    },
  );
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

it("does not save a build while one of its weapons is missing", async () => {
  await open(entry("a"));
  expect(text(".draft-state")).toBe("Saved");
  await refresh(items.filter((i) => i.id !== kinetic));
  expect(text(".draft-state")).toBe("Gear missing");
  expect(saveButton().disabled).toBe(true);
  expect(text(".notice")).toContain("Ace of Spades");
  await press(/^Compare build/);
  expect(text("dialog")).not.toContain("matches your equipped gear");
  await press("Close");
  await refresh(SAMPLE.items);
  expect(text(".draft-state")).toBe("Saved");
  await press(/^Save build/);
  await press("Update build");
  expect(library()).toHaveLength(1);
  expect(library()[0].names[kinetic]).toBe("Ace of Spades");
});

it("blocks an update when a refresh lands behind the save dialog", async () => {
  await open(entry("a"));
  await act(async () => saveButton().click());
  await refresh(items.filter((i) => i.id !== kinetic));
  expect(button("Update build").disabled).toBe(true);
  await act(async () =>
    document
      .querySelector("dialog form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(library()[0].names[kinetic]).toBe("Ace of Spades");
});

it("keeps a planned mod through inserting it in game and taking it out", async () => {
  const mod = options(nighthawk, true).find((o) => o.mods.length)!.mods[0];
  const inserted = SAMPLE.items.map((i) =>
    i.id === nighthawk.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === mod.index ? { ...s, plugHash: mod.hash } : s,
          ),
        }
      : i,
  );
  items = inserted;
  await open(entry("a", { mods: { [nighthawk.id]: [mod] } }));
  expect(text(".draft-state")).toBe("Saved");
  expect(text(".notice")).toBeUndefined();
  expect(button(/^Compare build/).ariaLabel).not.toContain("changed");
  await press(/^Save build/);
  await press("Update build");
  expect(library()[0].draft.mods).toEqual({ [nighthawk.id]: [mod] });
  await refresh(SAMPLE.items);
  expect(text(".draft-state")).toBe("Saved");
  expect(button(/^Compare build/).ariaLabel).toContain("1 changed");
});

it("does not call a mod removed that was inserted while targets were open", async () => {
  const mod = options(nighthawk, true).find((o) => o.mods.length)!.mods[0];
  await open(
    entry("a", { pins: [nighthawk.id], mods: { [nighthawk.id]: [mod] } }),
  );
  await press("Edit targets");
  await refresh(
    items.map((i) =>
      i.id === nighthawk.id
        ? {
            ...i,
            sockets: i.sockets.map((s) =>
              s.index === mod.index ? { ...s, plugHash: mod.hash } : s,
            ),
          }
        : i,
    ),
  );
  // The one in the dialog. The page has its own.
  await act(async () =>
    document.querySelector<HTMLButtonElement>("dialog .primary")!.click(),
  );
  await wait();
  expect(text("dialog")).toContain(nighthawk.name);
  expect(text("dialog")).not.toContain("your draft mod");
});

it("explains a disabled Save next to an older notice", async () => {
  const mod = options(nighthawk, true).find((o) => o.mods.length)!.mods[0];
  await open({
    ...entry("a", { mods: { [nighthawk.id]: [mod] } }),
    version: "older",
  });
  expect(text(".notice")).toContain("Game definitions changed");
  expect(saveButton().disabled).toBe(false);
  await refresh(
    items.map((i) =>
      i.id === nighthawk.id
        ? { ...i, sockets: i.sockets.map((s) => ({ ...s, reusablePlugs: [] })) }
        : i,
    ),
  );
  expect(saveButton().disabled).toBe(true);
  expect(text(".notice")).toContain("Game definitions changed");
  expect(text(".notice")).toContain("Incomplete gear or unavailable mods");
});

it("lists draft mods an optimizer result drops, and Undo restores them", async () => {
  const mods = Object.fromEntries(
    SLOTS.map((s) => {
      const item = items.find((i) => i.id === draft.selected[s])!;
      return [
        item.id,
        options(item, true).find((o) => o.mods.length === 1)!.mods,
      ];
    }),
  );
  await open(entry("a", { mods }));
  await press("Optimize armor");
  await wait();
  const dialog = text("dialog")!;
  expect(dialog.match(/(Discards|Removes) your draft mod:/g)).toHaveLength(5);
  expect(dialog).toContain("changes or removes 5 mods");
  await press("Use in draft");
  expect(text(".draft-state")).toBe("Unsaved draft");
  await press("Undo");
  expect(text(".draft-state")).toBe("Saved");
});

it("says that a Without result drops the pin, then drops it", async () => {
  await open(entry("a", { pins: [nighthawk.id] }));
  await press(/^Helmet · Celestial Nighthawk.*Pinned/);
  await press("Try this piece");
  await wait();
  await press(/^Without Celestial/);
  expect(text("dialog")).toContain("unpins Celestial Nighthawk");
  await press("Use in draft");
  expect(buttons().some((b) => /Pinned/.test(b.ariaLabel ?? ""))).toBe(false);
  await press("Optimize armor");
  await wait();
  expect(document.querySelectorAll(".piece-list li")).toHaveLength(5);
  await press("Close");
  await press("Undo");
  expect(text(".draft-state")).toBe("Saved");
  button(/^Helmet · Celestial Nighthawk.*Pinned/);
});

it("reconnects a saved build when a reset is undone", async () => {
  await open(entry("a"));
  await press("Reset build");
  await press("Reset draft");
  expect(text(".draft-state")).toBe("Equipped gear");
  await press(/^Save build/);
  expect(find("Update build")).toBeUndefined();
  await press("Close");
  await press("Undo");
  expect(text(".draft-state")).toBe("Saved");
  await press(/^Save build/);
  expect(button("Update build").disabled).toBe(false);
});

it("keeps a build saved here open when another tab deletes a different one", async () => {
  await open(entry("a"), { ...entry("b"), draft: { ...draft, name: "Other" } });
  await press(/^Save build/);
  await press("Update build");
  localStorage.setItem(key, JSON.stringify([library()[0]]));
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  expect(text(".draft-state")).toBe("Saved");
  localStorage.setItem(key, "[]");
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  expect(text(".draft-state")).not.toBe("Saved");
  await press(/^Save build/);
  expect(find("Update build")).toBeUndefined();
});

it("keeps an item's draft mod when it is pinned after a refresh", async () => {
  const mods = options(nighthawk, true).find((o) => o.mods.length)!.mods;
  await open(entry("a", { mods: { [nighthawk.id]: mods } }));
  await press(/^Helmet · Celestial Nighthawk/);
  // The same gear, but new objects, as after a real refresh.
  await refresh(structuredClone(SAMPLE.items));
  await press("Pin");
  await press("Done");
  button(/^Helmet · Celestial Nighthawk.*Pinned/);
  expect(button(/^Compare build/).ariaLabel).toContain("1 changed");
});

it.each([
  ["Kinetic Weapons", "Kinetic"],
  ["Helmet", "Helmet"],
])("does not call a draft without a %s equipped gear", async (slot, label) => {
  const selected = { ...draft.selected };
  delete selected[slot];
  await open(entry("a", { selected }));
  await press(/^Compare build/);
  expect(text("dialog")).toContain("Nothing chosen for " + label);
  expect(text("dialog")).not.toContain("matches your equipped gear");
});

it("does not save two Exotic weapons", async () => {
  await open(entry("a"));
  expect(saveButton().disabled).toBe(false);
  const power = draft.selected["Power Weapons"];
  await refresh(
    items.map((i) => (i.id === power ? { ...i, rarity: "Exotic" } : i)),
  );
  expect(saveButton().disabled).toBe(true);
  expect(text(".notice")).toContain("Only one Exotic weapon");
});

it("does not offer to overwrite a build that another tab edited", async () => {
  await open(entry("a"));
  const edited = library();
  edited[0].draft.targets = [1, 1, 1, 1, 1, 1];
  localStorage.setItem(key, JSON.stringify(edited));
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  await press(/^Save build/);
  expect(find("Update build")).toBeUndefined();
});

it("focuses the build when deleting it fails", async () => {
  await open(entry("a"), { ...entry("b"), draft: { ...draft, name: "Other" } });
  await press(/^Saved builds/);
  button("Delete Other").focus();
  await press("Delete Other");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("full");
  });
  await press("Delete copy");
  expect(button("Delete Other").disabled).toBe(true);
  expect(document.activeElement?.getAttribute("data-build")).toBe("b");
});

it("does not move focus to a build whose Guardian is gone", async () => {
  const gone = { ...entry("b"), character: "gone" };
  gone.draft = { ...draft, name: "Other" };
  await open(entry("a"), gone);
  await press(/^Saved builds/);
  await press("Open Other");
  await press("Open Other");
  await press("Dismiss");
  expect(document.activeElement).not.toBe(button("Delete Other"));
});

it("keeps the stats bar and its focus across the phone width", async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  await open(entry("a"));
  const optimize = button("Optimize");
  const stage = document.querySelector(".stage");
  optimize.focus();
  for (const matches of [true, false]) {
    await act(async () => {
      media.matches = matches;
      media.dispatchEvent(new Event("change"));
    });
    const bar = document.querySelector(".quickbar")!;
    expect(matches ? bar.nextSibling : bar.previousSibling).toBe(stage);
    expect(document.activeElement).toBe(optimize);
  }
});
