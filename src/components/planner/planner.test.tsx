// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/lib/planner/model";
import { baseDraft, options, SLOTS, STATS } from "@/lib/planner/model";
import { createPlan } from "@/lib/planner/abilities";
import { snapshot } from "@/lib/planner/library";
import { MAX_FILE } from "./library-file";
import { SAMPLE } from "@/lib/planner/sample";
import { search, type Request } from "@/lib/planner/search";
import { activeSubclass } from "./build-check";
import { Planner } from "./planner";

// jsdom has neither IndexedDB nor Web Crypto digest support.
vi.mock("@/lib/planner/library-revision", () => ({
  fingerprint: async (raw: string) => raw,
  libraryRevision: async () => ({
    publish: async (_mark: string, write: () => void) => write(),
    close: () => {},
  }),
}));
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
let partial: boolean;
let guardians: typeof SAMPLE.characters;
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
// A real press also moves focus. Closing a dialog can go through the browser's
// history, which answers later. Wait for it, or it closes what opens next.
const press = (name: string | RegExp) =>
  act(async () => {
    const back = vi.spyOn(window.history, "back");
    let popped = () => {};
    const pop = new Promise<void>((done) => (popped = done));
    window.addEventListener("popstate", popped);
    try {
      const target = button(name);
      target.focus();
      target.click();
      if (back.mock.calls.length) await pop;
    } finally {
      window.removeEventListener("popstate", popped);
      back.mockRestore();
    }
  });
// A slot opens the item popup, and that the full page.
async function details(name: RegExp) {
  await press(name);
  await press("Full details");
}
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ");
const saveButton = () => document.querySelector<HTMLButtonElement>(".save")!;
const library = () => JSON.parse(localStorage.getItem(key)!);
const wait = (ms = 5) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
async function refresh(next: Item[], incomplete = false) {
  items = next;
  partial = incomplete;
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
  partial = false;
  guardians = SAMPLE.characters;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom does not implement Web Locks.
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        _key: string,
        _options: LockOptions,
        run: () => unknown,
      ) => run(),
    },
  });
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async () =>
    Response.json({
      ...SAMPLE,
      items,
      characters: guardians,
      membershipId: "1000",
      membershipType: 3,
      loadoutItems: [],
      partial,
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

it("shows account messages on the Database too", async () => {
  partial = true;
  await open(entry("a"));
  await press(/^Database/);
  const notice = document.querySelector(".notice")!;
  expect(notice.textContent).toContain("Partial inventory");
  expect(notice.closest("[hidden]")).toBeNull();
  expect(
    document.querySelector(".title-row")!.closest("[hidden]"),
  ).toBeTruthy();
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

describe("weapon perks that are planned and already in game", () => {
  const weapon = SAMPLE.items.find(
    (i) => i.id === draft.selected["Energy Weapons"],
  )!;
  const perk = (index: number) => {
    const socket = weapon.sockets.find((s) => s.index === index)!;
    const plug = socket.reusablePlugs.find(
      (p) => p.canInsert && p.isEnabled && p.plugHash !== socket.plugHash,
    )!;
    return { index, hash: plug.plugHash };
  };
  const [done, todo] = [perk(2), perk(3)];
  const plan = { [weapon.id]: [done, todo] };
  const inserted = SAMPLE.items.map((i) =>
    i.id === weapon.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === done.index
              ? {
                  ...s,
                  plugHash: done.hash,
                  name: s.reusablePlugs.find((p) => p.plugHash === done.hash)!
                    .name,
                }
              : s,
          ),
        }
      : i,
  );
  async function saved() {
    await press(/^Save build/);
    await press("Update build");
    return library()[0].draft.mods;
  }
  const inDialog = (selector: string) =>
    act(async () =>
      document.querySelector<HTMLElement>("dialog " + selector)!.click(),
    );

  it("stay after an optimizer result is used", async () => {
    items = inserted;
    await open(entry("a", { mods: plan }));
    await press("Optimize armor");
    await wait();
    await press("Use in draft");
    expect(await saved()).toMatchObject(plan);
    // Taken out in game, both perks are changes to make again.
    await refresh(SAMPLE.items);
    await press(/^Compare build/);
    expect(text("dialog")?.match(/Insert /g)).toHaveLength(2);
  });

  it("stay when armor mod changes are turned off", async () => {
    items = inserted;
    const mods = {
      ...plan,
      [nighthawk.id]: options(nighthawk, true).find((o) => o.mods.length)!.mods,
    };
    await open(entry("a", { mods, allowMods: true }));
    await press("Edit targets");
    await inDialog(".check-row input");
    expect(text("dialog")).toContain("removes 1 armor mod from your draft");
    await press("Set targets");
    expect(await saved()).toEqual(plan);
  });

  it("stay when a refresh lands while targets are open", async () => {
    items = inserted;
    await open(entry("a", { mods: plan }));
    await press("Edit targets");
    await refresh(structuredClone(inserted));
    await press("Set targets");
    expect(await saved()).toEqual(plan);
  });

  // The sample leaves the installed plug out of its choices. Live data has both.
  const socket = weapon.sockets.find((s) => s.index === done.index)!;
  const magazine = {
    ...socket.reusablePlugs[0],
    name: socket.name,
    plugHash: socket.plugHash,
  };
  const choices = (list: Item[]) =>
    list.map((i) =>
      i.id === weapon.id
        ? {
            ...i,
            sockets: i.sockets.map((s) =>
              s.index === done.index
                ? { ...s, reusablePlugs: [...s.reusablePlugs, magazine] }
                : s,
            ),
          }
        : i,
    );
  const only = (mod: { index: number; hash: number }) => ({
    [weapon.id]: [mod],
  });
  // Every perk is in its slot's column. One press previews or restores it.
  const choosePerk = (plug: string) => press(new RegExp("^" + plug));
  const energy = () => details(/^Energy Weapons · CALUS/);

  it("stay when another perk of the same weapon changes", async () => {
    items = inserted;
    await open(entry("a", { mods: only(done) }));
    await energy();
    await choosePerk("Threat Detector");
    await press("Apply preview");
    expect(await saved()).toEqual(plan);
  });

  it("stay when a refresh behind item details shows one was taken out", async () => {
    items = inserted;
    await open(entry("a", { mods: only(done) }));
    await energy();
    await refresh(SAMPLE.items);
    await choosePerk("Threat Detector");
    await press("Apply preview");
    expect(await saved()).toEqual(plan);
  });

  it("go when the user resets a perk that a refresh then shows inserted", async () => {
    items = choices(SAMPLE.items);
    await open(entry("a", { mods: only(done) }));
    await energy();
    await press("Reset roll");
    await refresh(choices(inserted));
    await press("Apply preview");
    expect(await saved()).toEqual(
      only({ index: done.index, hash: magazine.plugHash }),
    );
  });

  it("return when the user goes back to the saved, installed perk", async () => {
    items = choices(inserted);
    await open(entry("a", { mods: only(done) }));
    await energy();
    await choosePerk(magazine.name);
    await press("Apply preview");
    expect(text(".draft-state")).toBe("Unsaved draft");
    await energy();
    await press("Reset roll");
    await press("Apply preview");
    expect(text(".draft-state")).toBe("Saved");
    expect(await saved()).toEqual(only(done));
  });

  it("stay when another choice is tried and the installed one restored", async () => {
    await open(entry("a"));
    await energy();
    await choosePerk("Extended Mag");
    await press("Apply preview");
    await refresh(choices(inserted));
    await energy();
    await choosePerk(magazine.name);
    await choosePerk("Extended Mag");
    await choosePerk("Threat Detector");
    await press("Apply preview");
    expect(await saved()).toEqual(plan);
  });

  it("are not invented when a sync changes a perk that was tried and put back", async () => {
    items = choices(SAMPLE.items);
    await open(entry("a"));
    await energy();
    await choosePerk("Extended Mag");
    await choosePerk(magazine.name);
    await refresh(choices(inserted));
    expect(find("Apply preview")).toBeUndefined();
    await press("Done");
    // Leaving goes through the browser's history, which answers later.
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.body.textContent).not.toContain("Preview discarded");
  });

  it("leave no preview to discard once a sync installs the previewed perk", async () => {
    await open(entry("a"));
    await energy();
    await choosePerk("Extended Mag");
    await refresh(inserted);
    await press("Done");
    // Leaving goes through the browser's history, which answers later.
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.body.textContent).not.toContain("Preview discarded");
  });

  it.each([
    [
      "is disabled",
      (i: Item) => i.sockets.map((s) => ({ ...s, isEnabled: false })),
    ],
    ["is missing", () => []],
  ])("can be reset when a sync says their socket %s", async (_, sockets) => {
    await open(entry("a", { mods: only(done) }));
    await refresh(
      inserted.map((i) =>
        i.id === weapon.id ? { ...i, sockets: sockets(i) } : i,
      ),
    );
    expect(document.body.textContent).toContain(
      "aren’t available on: CALUS Mini-Tool",
    );
    await energy();
    await press("Reset roll");
    await press("Apply preview");
    expect(text(".draft-state")).toBe("Unsaved draft");
  });

  it("are unsaved until the saved build has them too", async () => {
    await open(entry("a"), {
      ...entry("b"),
      draft: { ...draft, name: "Other" },
    });
    await energy();
    await choosePerk("Extended Mag");
    await press("Apply preview");
    await refresh(inserted);
    expect(text(".draft-state")).toBe("Unsaved draft");
    expect(button(/^Compare build/).ariaLabel).not.toContain("changed");
    await press(/^Saved builds/);
    await press("Open Other");
    expect(text("dialog")).toContain("haven’t saved");
  });

  it("are not unsaved work when no saved build is open", async () => {
    await open(entry("a"));
    await press("Reset build");
    await press("Reset draft");
    await energy();
    await choosePerk("Extended Mag");
    await press("Apply preview");
    expect(text(".draft-state")).toBe("Unsaved draft");
    await refresh(inserted);
    expect(text(".draft-state")).toBe("Equipped gear");
  });
});

it("counts armor mods already in game when mod changes are turned off", async () => {
  const mods = options(nighthawk, true).find((o) => o.mods.length === 1)!.mods;
  items = items.map((i) =>
    i.id === nighthawk.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === mods[0].index ? { ...s, plugHash: mods[0].hash } : s,
          ),
        }
      : i,
  );
  await open(entry("a", { allowMods: true, mods: { [nighthawk.id]: mods } }));
  await press("Edit targets");
  await act(async () =>
    document.querySelector<HTMLElement>("dialog .check-row input")!.click(),
  );
  expect(text("dialog")).toContain("removes 1 armor mod from your draft");
});

it("does not add an item that a refresh behind its details removed", async () => {
  await open(entry("a"));
  await details(/^Energy Weapons · CALUS/);
  await refresh(items.filter((i) => i.id !== draft.selected["Energy Weapons"]));
  expect(text("dialog")).toContain("Not in your latest inventory");
  expect(find("Use in draft")).toBeUndefined();
});

it("brings back an installed planned mod when its piece returns", async () => {
  const mods = options(nighthawk, true).find((o) => o.mods.length === 1)!.mods;
  items = items.map((i) =>
    i.id === nighthawk.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === mods[0].index ? { ...s, plugHash: mods[0].hash } : s,
          ),
        }
      : i,
  );
  await open(entry("a", { mods: { [nighthawk.id]: mods } }));
  const other = items.find(
    (x) =>
      x.slotName === "Helmet" &&
      x.id !== nighthawk.id &&
      x.classType === hunter.classType,
  )!;
  for (const i of [other, nighthawk]) {
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith(i.name))!;
    await act(async () => tile.click());
    await press("Full details");
    await press("Use in draft");
  }
  expect(text(".draft-state")).toBe("Saved");
});

it("does not count differences nobody can see as unsaved", async () => {
  const legs = draft.selected.Legs;
  await open(entry("a", { pins: [nighthawk.id, legs] }));
  for (let i = 0; i < 2; i++) {
    await press(/^Helmet · Celestial Nighthawk/);
    await press(i ? "Pin" : "Unpin");
  }
  expect(text(".draft-state")).toBe("Saved");
});

it("opens an old sample build as saved", async () => {
  // Its mods still have the numbers that opening translates.
  await open(
    entry("a", { mods: { [nighthawk.id]: [{ index: 0, hash: 1005 }] } }),
  );
  expect(text("h1")).toBe("Mine");
  expect(text(".draft-state")).toBe("Saved");
});

it("follows a new subclass in an untouched draft", async () => {
  // Sample names are fixed, so this one uses the account rule.
  await open(entry("a"));
  await press("Reset build");
  await press("Reset draft");
  expect(text("h1")).toBe("Gunslinger build");
  await refresh(
    items.map((i) =>
      i.bucketHash === 3284755031 && i.characterId === hunter.id
        ? { ...i, name: "Nightstalker" }
        : i,
    ),
  );
  expect(text("h1")).toBe("Nightstalker build");
  expect(text(".draft-state")).toBe("Equipped gear");
});

it("never calls gear equipped while a slot is empty everywhere", async () => {
  // Bungie left the kinetic weapon out of this sync and the build has none.
  const selected = { ...draft.selected };
  delete selected["Kinetic Weapons"];
  items = items.filter((i) => i.id !== kinetic);
  await open(entry("a", { selected }));
  await press(/^Compare build/);
  expect(text("dialog")).toContain("Nothing chosen for Kinetic");
  expect(text("dialog")).toContain("Changes to make in gameUnknown");
  expect(text("dialog")).not.toContain("matches your equipped gear");
  await press("Close");
  await press("Reset build");
  await press("Reset draft");
  expect(text(".draft-state")).toBe("Incomplete gear");
  await press(/^Saved builds/);
  await press("Preview Mine");
  expect(text("dialog")).toContain("incomplete. Nothing saved for Kinetic");
  expect(text("dialog")).not.toContain("already have this gear equipped");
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
  expect(text(".notice")).toContain(
    "mods or perks aren’t available on: Celestial Nighthawk",
  );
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

it("keeps verified weapon pins on the draft and out of the armor search", async () => {
  await open(entry("a", { pins: [kinetic, nighthawk.id] }));
  await press("Optimize armor");
  await wait();
  expect(text("dialog")).not.toContain("A pinned item is missing");
  await press("Use in draft");
  await press(/^Kinetic Weapons · Ace of Spades/);
  expect(find("Unpin")).toBeDefined();
});

it("keeps a planned armor mod in game through an optimizer result", async () => {
  const mods = options(nighthawk, true).find((o) => o.mods.length === 1)!.mods;
  items = items.map((i) =>
    i.id === nighthawk.id
      ? {
          ...i,
          sockets: i.sockets.map((s) =>
            s.index === mods[0].index ? { ...s, plugHash: mods[0].hash } : s,
          ),
        }
      : i,
  );
  const pins = SLOTS.map((s) => draft.selected[s]);
  await open(entry("a", { pins, mods: { [nighthawk.id]: mods } }));
  await press("Optimize armor");
  await wait();
  expect(text("dialog")).not.toContain("your draft mod");
  await press("Use in draft");
  expect(text(".draft-state")).toBe("Saved");
  // Another helmet takes the plan with it, and says so.
  await press(/^Helmet · Celestial Nighthawk/);
  await press("Unpin");
  await details(/^Helmet · Celestial Nighthawk/);
  await press("Try this piece");
  await wait();
  await press(/^Without Celestial/);
  expect(text("dialog")).toContain("Discards your draft mod:");
});

it("says that a Without result drops the pin, then drops it", async () => {
  await open(entry("a", { pins: [nighthawk.id] }));
  await details(/^Helmet · Celestial Nighthawk.*Pinned/);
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

it("goes back once when Done is pressed twice", async () => {
  await open(entry("a"));
  await details(/^Helmet · Celestial Nighthawk/);
  const back = vi.spyOn(window.history, "back");
  const done = button("Done");
  await act(async () => {
    done.click();
    done.click();
  });
  while (document.querySelector("dialog")) await wait();
  expect(back).toHaveBeenCalledOnce();
  back.mockRestore();
  // The next page closes as usual.
  await details(/^Helmet · Celestial Nighthawk/);
  await press("Done");
  expect(document.querySelector("dialog")).toBeNull();
});

it("keeps an item's draft mod when it is pinned after a refresh", async () => {
  const mods = options(nighthawk, true).find((o) => o.mods.length)!.mods;
  await open(entry("a", { mods: { [nighthawk.id]: mods } }));
  await details(/^Helmet · Celestial Nighthawk/);
  // The same gear, but new objects, as after a real refresh.
  await refresh(structuredClone(SAMPLE.items));
  await press("Pin");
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

// Another piece is worn in game, so the equipped stats stay complete without the
// drafted one.
const wearing = (name: string, from = SAMPLE.items): Item[] => {
  const piece = SAMPLE.items.find((i) => i.name === name)!;
  return from.map((i) =>
    i.slotName !== piece.slotName || i.characterId !== hunter.id
      ? i
      : {
          ...i,
          isEquipped: i.id === piece.id,
          location: i.id === piece.id ? "equipped" : "carried",
        },
  );
};

describe("a saved build while Bungie is still syncing", () => {
  const without = (...ids: string[]) =>
    SAMPLE.items.filter((i) => !ids.includes(i.id));
  const gun = SAMPLE.items.find(
    (i) => i.id === draft.selected["Energy Weapons"],
  )!;
  const socket = gun.sockets.find((s) =>
    s.reusablePlugs.some((p) => p.canInsert && p.isEnabled),
  )!;
  const perk = {
    index: socket.index,
    hash: socket.reusablePlugs.find((p) => p.canInsert && p.isEnabled)!
      .plugHash,
  };
  const helmetMods = options(nighthawk, true).find(
    (o) => o.mods.length === 1,
  )!.mods;
  async function choose(item: Item) {
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith(item.name))!;
    await act(async () => tile.click());
    await press("Full details");
    await press("Use in draft");
  }
  async function start(change: Partial<typeof draft>, ...gone: string[]) {
    items = without(...gone);
    partial = true;
    await open(entry("a", change));
  }

  it.each([
    ["a weapon and its perk", gun, { mods: { [gun.id]: [perk] } }],
    [
      "a pinned helmet and its mod",
      nighthawk,
      { pins: [nighthawk.id], mods: { [nighthawk.id]: helmetMods } },
    ],
  ])("recovers %s", async (_, item, change) => {
    await start(change, item.id);
    expect(text(".draft-state")).toBe("Waiting for sync");
    expect(text(".notice")).toContain("sync: " + item.name);
    expect(saveButton().disabled).toBe(true);
    await refresh(SAMPLE.items);
    expect(text(".draft-state")).toBe("Saved");
    expect(text(".notice")).toBeUndefined();
    await press(/^Save build/);
    await press("Update build");
    expect(library()).toHaveLength(1);
    expect(library()[0].draft).toMatchObject(change);
    expect(library()[0].draft.selected).toEqual(draft.selected);
    await press(/^Compare build/);
    expect(text("dialog")?.match(/Insert /g)).toHaveLength(1);
  });

  it("never takes another copy of the same weapon", async () => {
    await start({}, gun.id);
    const copy = { ...gun, id: "copy", itemInstanceId: "copy" };
    await refresh([...without(gun.id), { ...copy, isEquipped: false }]);
    expect(text(".draft-state")).toBe("Gear missing");
    button("Energy Weapons · CALUS Mini-Tool · Not found");
    await refresh([...SAMPLE.items, { ...copy, isEquipped: false }]);
    expect(text(".draft-state")).toBe("Saved");
  });

  it("keeps a new name and new targets when the gear arrives", async () => {
    await start({}, gun.id);
    const type = (selector: string, value: string) =>
      act(async () => {
        const input = document.querySelector<HTMLInputElement>(selector)!;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await press("Mine");
    await type("dialog input", "Renamed");
    await press("Rename");
    await press("Edit targets");
    await type("dialog input[type=number]", "30");
    await press("Set targets");
    await refresh(SAMPLE.items);
    expect(text("h1")).toBe("Renamed");
    expect(text(".draft-state")).toBe("Unsaved draft");
    await press(/^Save build/);
    await press("Update build");
    expect(library()[0].draft).toMatchObject({
      name: "Renamed",
      selected: draft.selected,
    });
    expect(library()[0].draft.targets).toContain(30);
  });

  it("keeps a replacement when the first item returns", async () => {
    await start({ pins: [nighthawk.id] }, nighthawk.id);
    const other = items.find(
      (i) => i.slotName === "Helmet" && i.classType === hunter.classType,
    )!;
    await choose(other);
    expect(text(".draft-state")).toBe("Unsaved draft");
    await refresh(SAMPLE.items);
    button(new RegExp("^Helmet · " + other.name));
    // The replacement can be late as well, and is still recognized.
    await refresh(without(other.id), true);
    button("Helmet · " + other.name + " · Waiting for sync");
    await refresh(SAMPLE.items);
    await press(/^Save build/);
    await press("Update build");
    expect(library()[0].draft.selected.Helmet).toBe(other.id);
    expect(library()[0].draft.pins).toEqual([]);
  });

  it("explains a blocked update in the dialog and allows it again", async () => {
    await open(entry("a"));
    await press(/^Save build/);
    await refresh(without(gun.id), true);
    expect(text("dialog")).toContain("sync: CALUS Mini-Tool");
    expect(button("Update build").disabled).toBe(true);
    expect(button("Save copy").disabled).toBe(true);
    await refresh(SAMPLE.items);
    expect(text("dialog")).not.toContain("sync:");
    await press("Save copy");
    expect(library()).toHaveLength(2);
    expect(library()[0].names[gun.id]).toBe("CALUS Mini-Tool");
  });

  it("recovers a draft whose build another tab deleted, as a new build", async () => {
    await start({ mods: { [gun.id]: [perk] } }, gun.id);
    localStorage.setItem(key, "[]");
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(text(".draft-state")).toBe("Waiting for sync");
    await refresh(SAMPLE.items);
    await press(/^Save build/);
    expect(find("Update build")).toBeUndefined();
    await act(async () =>
      document.querySelector<HTMLElement>("dialog .primary")!.click(),
    );
    expect(library()).toHaveLength(1);
    expect(library()[0].id).not.toBe("a");
    expect(library()[0].draft.mods).toEqual({ [gun.id]: [perk] });
  });

  it("recognizes gear in a draft that was never saved", async () => {
    await open(entry("a"));
    await press("Reset build");
    await press("Reset draft");
    await refresh(without(gun.id), true);
    button("Energy Weapons · CALUS Mini-Tool · Waiting for sync");
    await refresh(
      SAMPLE.items.map((i) => (i.id === gun.id ? { ...i, itemHash: 1 } : i)),
    );
    expect(text(".notice")).toContain("No longer the copy");
    await refresh(SAMPLE.items);
    expect(text(".draft-state")).toBe("Equipped gear");
  });

  it("recognizes the equipped gear a new draft starts from", async () => {
    await act(async () =>
      root.render(<Planner signedIn membership="1000" accounts={[]} />),
    );
    for (let i = 0; i < 50 && !find("Reset build"); i++) await wait();
    await refresh(without(gun.id), true);
    button("Energy Weapons · CALUS Mini-Tool · Waiting for sync");
    await refresh(SAMPLE.items);
    expect(text(".draft-state")).toBe("Equipped gear");
  });

  it("fills a new draft that started from a partial sync", async () => {
    [items, partial] = [without(gun.id), true];
    await act(async () =>
      root.render(<Planner signedIn membership="1000" accounts={[]} />),
    );
    for (let i = 0; i < 50 && !find("Reset build"); i++) await wait();
    button("Energy Weapons · Choose gear");
    await refresh(SAMPLE.items);
    button(/^Energy Weapons · CALUS Mini-Tool/);
    expect(text(".draft-state")).toBe("Equipped gear");
    // The slot is known now, so it can be late again.
    await refresh(without(gun.id), true);
    button("Energy Weapons · CALUS Mini-Tool · Waiting for sync");
  });

  it("keeps a late weapon and its perk through an optimizer result", async () => {
    await start({ mods: { [gun.id]: [perk] } }, gun.id);
    await press("Optimize armor");
    await wait();
    await press("Use in draft");
    await refresh(SAMPLE.items);
    await press(/^Save build/);
    await press("Update build");
    expect(library()[0].draft.selected["Energy Weapons"]).toBe(gun.id);
    expect(library()[0].draft.mods[gun.id]).toEqual([perk]);
  });

  it("says when an optimizer result replaces late armor", async () => {
    await start({ mods: { [nighthawk.id]: helmetMods } }, nighthawk.id);
    await refresh(wearing("Bushido Cowl", items), true);
    await press("Optimize armor");
    await wait();
    expect(text("dialog")).toContain(
      "Using this replaces Celestial Nighthawk. Waiting for sync.",
    );
    expect(text("dialog")).toContain("Replaces Celestial Nighthawk ·");
    expect(text("dialog")).toContain("changes or removes 1 mod");
  });

  it("still stops the armor search when a pinned weapon cannot be verified", async () => {
    await start({ pins: [gun.id] }, gun.id);
    await press("Optimize armor");
    await wait();
    expect(text("dialog")).toContain("pinned item is missing");
    expect(find("Use in draft")).toBeUndefined();
  });

  it("does not search around late armor that is pinned", async () => {
    await start({ pins: [nighthawk.id] }, nighthawk.id);
    await refresh(wearing("Bushido Cowl", items), true);
    await press("Optimize armor");
    await wait();
    expect(text("dialog")).toContain("pinned item is missing");
    expect(find("Use in draft")).toBeUndefined();
  });

  it("protects late gear of another Guardian's draft in Vault Clean", async () => {
    await start({}, gun.id);
    // Only the draft still points to it.
    localStorage.setItem(key, "[]");
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    await act(async () =>
      document
        .querySelector<HTMLElement>(`.guardians [title^="Titan"]`)!
        .click(),
    );
    await refresh([
      ...without(gun.id),
      { ...gun, isEquipped: false, location: "vault", characterId: null },
    ]);
    await press(/^Vault Clean/);
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith(gun.name + " · Vault"))!;
    expect(tile.ariaLabel).toContain("Other draft");
  });

  const other = (item: Item, change: Partial<Item>) =>
    SAMPLE.items.map((i) => (i.id === item.id ? { ...i, ...change } : i));

  it.each([
    [
      "choosing it",
      async () => {
        await press(/^Browse Energy/);
        await choose(gun);
      },
    ],
    [
      "a reset",
      async () => {
        await press("Reset build");
        await press("Reset draft");
      },
    ],
  ])("accepts a copy that changed behind its id after %s", async (_, act) => {
    items = other(gun, { itemHash: 1 });
    await open(entry("a"));
    expect(text(".draft-state")).toBe("Needs attention");
    expect(saveButton().disabled).toBe(true);
    await act();
    expect(text(".notice")).toBeUndefined();
    expect(saveButton().disabled).toBe(false);
    await press("Undo");
    expect(text(".draft-state")).toBe("Needs attention");
  });

  it("can reset a build whose Guardian is gone", async () => {
    await open(entry("a"));
    guardians = SAMPLE.characters.slice(1);
    await refresh(items);
    expect(text(".notice")).toContain("Guardian isn’t on the connected");
    await press("Reset build");
    await press("Reset draft");
    expect(text(".draft-state")).toBe("Equipped gear");
    expect(saveButton().disabled).toBe(false);
    await press(/^Save build/);
    await act(async () =>
      document.querySelector<HTMLElement>("dialog .primary")!.click(),
    );
    expect(library()[0].character).toBe(guardians[0].id);
  });

  it("leaves gear in the Postmaster out of totals and set bonuses", async () => {
    const vest = SAMPLE.items.find((i) => i.id === draft.selected.Chest)!;
    items = wearing("Bushido Vest").map((i) =>
      i.id === vest.id ? { ...i, location: "postmaster" } : i,
    );
    await open(entry("a"));
    expect(text(".stat-status")).toContain("Partial totals");
    expect(text(".set-lines")).not.toContain("Techsec");
    await press("Optimize armor");
    await wait();
    expect(text("dialog")).not.toContain("Loses Techsec");
    await press("Cancel");
    await details(/^Legs · /);
    expect(text("dialog")).toContain("Partial totals.");
    await press("Done");
    // The inspector closes via history.back(). A user cannot reach the
    // underlying navigation until the dialog is gone, but jsdom can.
    for (let i = 0; i < 50 && document.querySelector("dialog"); i++)
      await wait();
    expect(document.querySelector("dialog")).toBeNull();
    await press(/^Saved builds/);
    expect(text("[data-build]")).toContain(
      "Needs attention: Techsec Vest (in the postmaster)",
    );
  });

  it("does not bring back a pinned copy that was replaced", async () => {
    items = other(nighthawk, { itemHash: 1 });
    await open(entry("a", { pins: [nighthawk.id] }));
    const helmet = items.find(
      (i) =>
        i.slotName === "Helmet" &&
        i.classType === hunter.classType &&
        i.id !== nighthawk.id,
    )!;
    await choose(helmet);
    await press(/^Save build/);
    expect(button("Update build").disabled).toBe(false);
  });

  it("offers to remove a pin that nothing in the build uses", async () => {
    await open(entry("a", { pins: ["gone"] }));
    await press(/^Save build/);
    expect(button("Update build").disabled).toBe(true);
    expect(text("dialog")).toContain("isn’t in this draft");
    await act(async () =>
      document
        .querySelector("dialog form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
    );
    expect(library()[0].draft.pins).toEqual(["gone"]);
    await press("Remove them");
    await press("Update build");
    expect(library()[0].draft.pins).toEqual([]);
  });

  it("tells late gear from missing gear in Saved builds", async () => {
    await start({}, gun.id);
    await press(/^Saved builds/);
    expect(text("[data-build]")).toContain("Waiting for sync: CALUS Mini-Tool");
    await press("Preview Mine");
    expect(text("dialog")).toContain("Not ready yet.");
    expect(text("dialog")).toContain("Bungie hasn’t sent everything yet");
    await press("Close");
    await refresh(without(gun.id));
    expect(text("[data-build]")).toContain("1 item not found");
    await press("Preview Mine");
    expect(text("dialog")).toContain("Not ready. Not in your latest inventory");
  });
});

// The sample Hunter's adjustments are +10, +10, 0, −10, +10 and 0.
describe("armor stats that can't be verified", () => {
  const worn = (slot: string) =>
    SAMPLE.items.find((i) => i.id === draft.selected[slot])!;
  const wormhusk = SAMPLE.items.find(
    (i) => i.name === "Wormhusk Crown" && i.classType === hunter.classType,
  )!;
  const targets = (change: Partial<Record<number, number>>) =>
    STATS.map((_, i) => change[i] ?? 0);
  const [Weapons, Health, , Grenade] = STATS.keys();
  // Bungie left one stat out of a piece.
  const without = (slot: string, name: string) =>
    SAMPLE.items.map((i) =>
      i.id === worn(slot).id
        ? { ...i, stats: i.stats.filter((s) => s.name !== name) }
        : i,
    );
  // Bungie left one stat out of the character sheet.
  const sheetWithout = (name: string, id = hunter.id) =>
    SAMPLE.characters.map((c) =>
      c.id === id ? { ...c, stats: c.stats.filter((s) => s.name !== name) } : c,
    );
  const bar = (name: string) =>
    buttons().find(
      (b) =>
        b.className === "stat-row" &&
        b.getAttribute("aria-label")!.startsWith(name + " "),
    )!;
  const label = (name: string) => bar(name).getAttribute("aria-label")!;
  const line = (stat: string, scope = "dialog") =>
    Array.from(document.querySelectorAll(scope + " tbody tr"))
      .find((r) => r.querySelector("th")!.textContent === stat)
      ?.textContent?.replace(/\s+/g, " ");
  const primary = () =>
    document.querySelector<HTMLButtonElement>("dialog .primary")!;
  let searches: Request[];
  beforeEach(() => {
    searches = [];
    const Original = Worker;
    vi.stubGlobal(
      "Worker",
      class extends (Original as unknown as new () => {
        postMessage(r: Request): void;
      }) {
        postMessage(request: Request) {
          searches.push(request);
          super.postMessage(request);
        }
      },
    );
  });

  it("counts a verified replacement exactly, negative adjustment included", async () => {
    const plan = { ...draft.selected, Helmet: wormhusk.id };
    items = SAMPLE.items;
    await open(
      snapshot(
        "a",
        { ...draft, selected: plan, targets: targets({ [Grenade]: 125 }) },
        SAMPLE.items.filter((i) => Object.values(plan).includes(i.id)),
        hunter.id,
        SAMPLE.manifestVersion,
        activeSubclass(SAMPLE.items, hunter.id),
      ),
    );
    expect(label("Weapons")).toMatch(/^Weapons 92 of 200/);
    expect(label("Grenade")).toMatch(/^Grenade 119 of 200, target 125/);
    expect(bar("Grenade").dataset.short).toBe("true");
    expect(text(".stat-status")).toContain("Grenade −6");
    expect(text(".stat-proof")).toBeUndefined();
  });

  it("marks an unread drafted stat without blocking a verified replacement", async () => {
    const plan = { ...draft.selected, Helmet: wormhusk.id };
    items = SAMPLE.items.map((i) =>
      i.id === wormhusk.id
        ? {
            ...i,
            stats: i.stats.filter((s) => s.name !== "Grenade"),
          }
        : i,
    );
    await open(
      snapshot(
        "a",
        { ...draft, selected: plan, targets: targets({ [Grenade]: 125 }) },
        SAMPLE.items.filter((i) => Object.values(plan).includes(i.id)),
        hunter.id,
        SAMPLE.manifestVersion,
      ),
    );
    expect(label("Grenade")).toContain("no reading from your planned helmet");
    expect(label("Weapons")).toMatch(/^Weapons 92 of 200/);
    expect(bar("Grenade").dataset.short).toBeUndefined();
    expect(text(".stat-status")).toContain("Grenade not verified");
    expect(saveButton().disabled).toBe(false);
    await press(/^Compare build/);
    expect(line("Grenade")).toMatch(/^Grenade110~[0-9]+—125/);
    expect(text("dialog")).toContain("no reading from your planned helmet");
    await press("Close");
    await press("Optimize armor");
    await wait();
    expect(searches).toHaveLength(1);
    expect(line("Grenade")).toMatch(/^Grenade110~[0-9]+—125/);
    expect(line("Grenade")!.match(/~/g)).toHaveLength(1);
    expect(find("Use in draft")).toBeDefined();
  });

  it("cannot silently confirm a changed copy through an automatic result", async () => {
    items = SAMPLE.items.map((i) =>
      i.id === nighthawk.id ? { ...i, itemHash: 1 } : i,
    );
    await open(entry("a"));
    await press("Optimize armor");
    await wait();
    expect(searches[0].excluded).toContain(nighthawk.id);
    expect(text("dialog")).toContain("Using this replaces Celestial Nighthawk");
    await press("Use in draft");
    expect(saveButton().disabled).toBe(false);
    await press("Undo");
    expect(saveButton().disabled).toBe(true);
  });

  it("cannot optimize with a pin whose saved identity changed", async () => {
    items = SAMPLE.items.map((i) =>
      i.id === nighthawk.id ? { ...i, itemHash: 1 } : i,
    );
    await open(entry("a", { pins: [nighthawk.id] }));
    await press("Optimize armor");
    await wait();
    expect(text("dialog")).toContain("pinned item");
    expect(find("Use in draft")).toBeUndefined();
  });

  it("does not guess when the equipped helmet is missing", async () => {
    const plan = { ...draft.selected, Helmet: wormhusk.id };
    items = SAMPLE.items.filter((i) => i.id !== nighthawk.id);
    partial = true;
    await open(
      snapshot(
        "a",
        { ...draft, selected: plan, targets: targets({ [Grenade]: 125 }) },
        SAMPLE.items.filter((i) => Object.values(plan).includes(i.id)),
        hunter.id,
        SAMPLE.manifestVersion,
        activeSubclass(SAMPLE.items, hunter.id),
      ),
    );
    // The build itself is whole, so it can still be saved.
    expect(text(".draft-state")).toBe("Saved");
    expect(saveButton().disabled).toBe(false);
    expect(label("Weapons")).toMatch(/^Weapons about 82 of 200, not verified/);
    expect(label("Weapons")).not.toMatch(/, [+-]\d/);
    expect(label("Grenade")).toContain("no reading from your equipped helmet");
    expect(bar("Grenade").dataset.short).toBeUndefined();
    expect(text(".stat-status")).toContain("Grenade not verified");
    expect(text(".stat-status")).not.toMatch(/met|−/);
    expect(text(".quick-stats")).toContain("~82");
    // Bungie's own total stands for the equipped gear, but the difference
    // between that and an estimate means nothing.
    await press(/^Compare build/);
    const reported = hunter.stats.find((s) => s.name === "Weapons")!.value;
    expect(line("Weapons")).toBe("Weapons" + reported + "~82——");
    await press("Close");
    await details(/^Legs · /);
    const cells = Array.from(
      document.querySelectorAll(".armor-measure strong"),
    );
    expect(cells.map((c) => c.textContent![0]).join("")).toBe("~~~~~~");
    expect(text("dialog")).toContain("Numbers marked ~ count armor only.");
    await press("Done");
    // It closes through the browser history, which takes its own time.
    while (document.querySelector("dialog")) await wait();
    await press("Optimize armor");
    expect(searches).toEqual([]);
    expect(text("dialog")).toContain("Can’t check your Grenade target yet.");
    // Nothing is verified, so no other priority would help.
    expect(text("dialog")).not.toContain("Pick another priority");
    await press("Close");
    await refresh(SAMPLE.items);
    expect(label("Weapons")).toMatch(/^Weapons 92 of 200/);
    expect(text(".stat-status")).toContain("Grenade −6");
    await press("Optimize armor");
    await wait();
    expect(searches).toHaveLength(1);
    expect(searches[0].offset).toEqual([10, 10, 0, -10, 10, 0]);
  });

  it.each([
    ["the helmet", () => (items = without("Helmet", "Grenade")), "helmet"],
    [
      "the character sheet",
      () => (guardians = sheetWithout("Grenade")),
      "character total",
    ],
  ])(
    "keeps the other stats when Grenade is missing from %s",
    async (_, drop, why) => {
      drop();
      await open(
        entry("a", { targets: targets({ [Grenade]: 200, [Health]: 200 }) }),
      );
      expect(label("Grenade")).toContain(why);
      expect(label("Weapons")).not.toContain("not verified");
      expect(bar("Health").dataset.short).toBe("true");
      expect(bar("Grenade").dataset.short).toBeUndefined();
      expect(text(".stat-status")).toMatch(
        /Health −\d+ · Grenade not verified/,
      );
      expect(text(".stat-status")).not.toContain("met");
      await press(/^Compare build/);
      expect(line("Grenade")).toContain("?");
      expect(document.querySelector('dialog [aria-label="Met"]')).toBeNull();
      expect(text("dialog")).toContain(why);
    },
  );

  it("tells a verified zero from an unknown adjustment", async () => {
    guardians = sheetWithout("Melee");
    await open(entry("a", { targets: targets({ 2: 1 }) }));
    expect(text(".stat-status")).toContain("Targets met");
    await press("What’s missing");
    expect(line("Class")).toMatch(/0$/);
    expect(line("Grenade")).toMatch(/−10$/);
    expect(line("Weapons")).toMatch(/\+10$/);
    expect(line("Melee")).toMatch(/UnknownUnavailable$/);
    expect(text("dialog")).toContain("Melee: no character total from Bungie.");
  });

  it("does not search by an unknown priority, but still checks targets", async () => {
    guardians = sheetWithout("Grenade");
    await open(
      entry("a", { targets: targets({ [Health]: 1 }), priority: Grenade }),
    );
    expect(text(".stat-status")).toContain("Targets met");
    await press("Optimize armor");
    expect(searches).toEqual([]);
    expect(text("dialog")).toContain("Can’t rank by Grenade yet.");
    expect(primary().disabled).toBe(true);
    // A piece that is tried goes through the same check.
    await press("Close");
    await details(/^Helmet · /);
    await press("Try this piece");
    expect(searches).toEqual([]);
    expect(text("dialog")).toContain("Can’t rank by Grenade yet.");
  });

  it("searches when only an unrelated stat is unknown", async () => {
    guardians = sheetWithout("Grenade");
    await open(
      entry("a", { targets: targets({ [Health]: 1 }), priority: Health }),
    );
    await press("Optimize armor");
    await wait();
    expect(searches).toHaveLength(1);
    expect(text("dialog")).toContain("Targets met");
    expect(line("Grenade")).toContain("~");
    expect(line("Health")).not.toContain("~");
    expect(text("dialog .facts")).toContain("Over 200Unknown");
  });

  it("checks the targets in the form, and saves them without a search", async () => {
    guardians = sheetWithout("Grenade");
    await open(entry("a", { priority: Health }));
    await press("Edit targets");
    const type = (name: string, value: string) =>
      act(async () => {
        const input = document.querySelector<HTMLInputElement>(
          `[aria-label="${name} minimum"]`,
        )!;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    expect(primary().disabled).toBe(false);
    await type("Grenade", "100");
    expect(primary().disabled).toBe(true);
    expect(primary().getAttribute("aria-describedby")).toBe("no-search");
    expect(text("#no-search")).toContain("Can’t check your Grenade target");
    await press("Set targets");
    expect(text(".stat-status")).toContain("Grenade not verified");
    // Unknown stats never stop a save.
    expect(saveButton().disabled).toBe(false);
    await press(/^Save build/);
    await press("Update build");
    expect(library()[0].draft.targets[Grenade]).toBe(100);
    await press("Edit targets");
    await type("Grenade", "0");
    await type("Weapons", "5");
    await act(async () => primary().click());
    await wait();
    expect(searches).toHaveLength(1);
    expect(searches[0].draft.targets).toEqual(targets({ [Weapons]: 5 }));
  });

  it("checks again from the dialog that explains the gap", async () => {
    guardians = sheetWithout("Grenade");
    await open(entry("a", { targets: targets({ [Grenade]: 1 }) }));
    await press("Edit targets");
    expect(primary().disabled).toBe(true);
    // The reason comes before the form.
    expect(document.querySelector("#no-search + p")?.textContent).toMatch(
      /^Minimum points/,
    );
    guardians = SAMPLE.characters;
    await act(async () => {
      const again = document.querySelector<HTMLButtonElement>(
        "dialog .check-again button",
      )!;
      again.focus();
      again.click();
    });
    await wait();
    expect(text("#no-search")).toBe("Ready to optimize.");
    expect(primary().disabled).toBe(false);
    await wait(40);
    expect(document.activeElement).toBe(primary());
  });

  it("keeps each Guardian's own evidence", async () => {
    const titan = SAMPLE.characters.find((c) => c.className === "Titan")!;
    guardians = sheetWithout("Grenade", titan.id);
    await open(entry("a"));
    expect(text(".stat-proof")).toBeUndefined();
    await press(/^Titan/);
    expect(text(".stat-proof")).toContain("Can’t verify Grenade yet");
    await press(/^Hunter/);
    expect(text(".stat-proof")).toBeUndefined();
    // The Hunter's preview does not depend on who is active.
    await press(/^Titan/);
    await press(/^Saved builds/);
    await press("Preview Mine");
    expect(text("dialog")).toContain("Ready.");
    expect(text("dialog")).not.toContain("~");
  });

  it("does not call a saved build ready when its target can't be checked", async () => {
    guardians = sheetWithout("Grenade");
    await open(entry("a", { targets: targets({ [Grenade]: 1 }) }));
    await press(/^Titan/);
    await press(/^Saved builds/);
    await press("Preview Mine");
    expect(text("dialog")).not.toContain("Ready.");
    expect(text("dialog")).toContain("Gear found, but check the stats first.");
    expect(text("dialog")).toContain("Can’t check the Grenade target yet.");
    expect(document.querySelector('dialog [aria-label="Met"]')).toBeNull();
  });

  it.each([
    [
      "armor left",
      () => {
        items = SAMPLE.items.filter((i) => i.id !== wormhusk.id);
      },
    ],
    [
      "a needed stat got lost",
      () => {
        // Its adjustment is zero, so the numbers sent stay the same.
        guardians = sheetWithout("Class");
      },
    ],
  ])(
    "does not offer results from before a sync in which %s",
    async (_, change) => {
      await open(entry("a", { targets: targets({ 2: 1 }), priority: 2 }));
      await press("Optimize armor");
      await wait();
      expect(find("Use in draft")).toBeDefined();
      change();
      await refresh(items);
      expect(find("Use in draft")).toBeUndefined();
      expect(text("dialog")).toContain("Your inventory changed");
      expect(text("dialog")).not.toContain("Targets met");
    },
  );

  it("names no change when the piece that leaves has no reading", async () => {
    items = without("Helmet", "Grenade");
    await open(
      entry("a", { targets: targets({ [Health]: 1 }), priority: Health }),
    );
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith("Wormhusk Crown"))!;
    await act(async () => tile.focus());
    expect(text(".stat-status")).toContain("Preview · Wormhusk Crown");
    // The piece's own Grenade would look like a gain.
    expect(label("Grenade")).toMatch(/Target 0\. Edit/);
    expect(label("Weapons")).toMatch(/, -8\. Edit/);
    await act(async () => tile.blur());
    await press("Optimize armor");
    await wait();
    expect(line("Grenade")).toMatch(/——$/);
    expect(line("Weapons")).not.toMatch(/——$/);
  });

  it("keeps the change when both sides lack the same character total", async () => {
    guardians = sheetWithout("Grenade");
    await open(
      entry("a", { targets: targets({ [Health]: 1 }), priority: Health }),
    );
    await press("Optimize armor");
    await wait();
    expect(line("Grenade")).toMatch(/[+−]\d+—$/);
  });

  it("calls a piece that can't fit just that", async () => {
    await open(entry("a", { sets: { Bushido: 5 } }));
    await details(/^Helmet · /);
    await press("Try this piece");
    await wait();
    expect(text("dialog .options")).toContain("No combination");
    expect(text("dialog .options")).not.toContain("Couldn’t search");
  });

  it("does not repeat a try for a piece that left", async () => {
    await open(entry("a"));
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith("Wormhusk Crown"))!;
    await act(async () => tile.click());
    await press("Full details");
    await press("Try this piece");
    await wait();
    expect(text("dialog h2")).toBe("Try this piece");
    await refresh(SAMPLE.items.filter((i) => i.id !== wormhusk.id));
    expect(text("dialog")).toContain("Wormhusk Crown isn’t in your inventory");
    expect(document.activeElement).toBe(button("Search again"));
    await press("Search again");
    await wait();
    expect(searches.at(-1)!.tryId).toBeUndefined();
    expect(text("dialog h2")).toBe("Armor combinations");
  });

  it("keeps results through a sync that changed nothing", async () => {
    await open(entry("a"));
    await press("Optimize armor");
    await wait();
    await refresh(SAMPLE.items);
    await press("Use in draft");
    expect(searches).toHaveLength(1);
    expect(find("Use in draft")).toBeUndefined();
  });

  it("shows only the error of a search that could not run", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (e: { data: unknown }) => void;
        postMessage() {
          const withItem = {
            matches: [],
            complete: true,
            error: "Equipped armor stats are missing.",
          };
          setTimeout(() => this.onmessage?.({ data: { withItem } }), 0);
        }
        terminate() {}
      },
    );
    await open(entry("a"));
    await press("Optimize armor");
    await wait();
    expect(text("dialog")).toContain("Equipped armor stats are missing.");
    expect(text("dialog")).not.toMatch(/combination checked|Time limit|met/);
  });
});

describe("ranked stats and the armor pool", () => {
  const rank = (stat: string) =>
    document.querySelector(`[aria-label="${stat} rank"]`)!;
  const pick = (stat: string, n: number) =>
    act(async () => rank(stat).querySelectorAll("input")[n].click());
  const sentence = () => text(".goal-order strong");
  const submit = (name: RegExp) =>
    act(async () =>
      buttons()
        .find((b) => b.closest("dialog") && name.test(b.textContent!))!
        .click(),
    );
  let searches: Request[];
  beforeEach(() => {
    searches = [];
    const Original = Worker;
    vi.stubGlobal(
      "Worker",
      class extends (Original as unknown as new () => {
        postMessage(r: Request): void;
      }) {
        postMessage(request: Request) {
          searches.push(request);
          super.postMessage(request);
        }
      },
    );
  });

  it("says the order in words, with ties", async () => {
    await open(entry("a"));
    await press("Edit targets");
    expect(sentence()).toBe("Raise " + STATS[draft.priority] + ".");
    await pick("Weapons", 1);
    expect(sentence()).toBe("Only Weapons counts.");
    await pick("Health", 2);
    await pick("Grenade", 2);
    expect(sentence()).toBe("Weapons first, then Health and Grenade equally.");
    // A digit ranks the stat in focus, and the chosen rank takes itself away.
    await act(async () =>
      rank("Super").dispatchEvent(
        new KeyboardEvent("keydown", { key: "4", bubbles: true }),
      ),
    );
    expect(sentence()).toContain(", then Super.");
    await pick("Super", 4);
    expect(sentence()).not.toContain("Super");
    expect(
      document.querySelector<HTMLInputElement>('[aria-label="Health minimum"]')!
        .placeholder,
    ).toBe("Maximize");
  });

  it("keeps ranks through saving and Undo, and the old priority below them", async () => {
    await open(entry("a"));
    await press("Edit targets");
    await pick("Weapons", 1);
    await pick("Health", 1);
    await press("Set targets");
    expect(text(".stat-status")).toContain("Health and Weapons equally");
    await press(/^Save build/);
    await press("Update build");
    const { priorities, priority } = library()[0].draft;
    expect(priorities).toEqual([1, 1, 0, 0, 0, 0]);
    expect(priority).toBe(draft.priority);
    await press("Edit targets");
    await press("Clear ranks");
    await press("Set targets");
    expect(saveButton().disabled).toBe(false);
    await press("Undo");
    expect(text(".stat-status")).toContain("Health and Weapons equally");
  });

  it("searches armor of every Guardian and keeps the order of the solver", async () => {
    await open(entry("a"));
    await press("Edit targets");
    await pick("Weapons", 1);
    await submit(/^Optimize$/);
    await wait(20);
    const [request] = searches;
    expect(request.items).toHaveLength(
      SAMPLE.items.filter((i) => i.kind === "armor").length,
    );
    const matches = search(request).withItem.matches;
    expect(text("dialog .options")).toContain(matches[0].stats[0] + " Weapons");
    expect(text("dialog")).toContain("Best sets");
    expect(text("dialog .pool")).toContain("For other classes");
  });

  it("requires an Exotic, and lets go of it", async () => {
    await open(entry("a"));
    await press("Edit targets");
    await submit(/^No requirement/);
    await submit(/^Celestial Nighthawk/);
    expect(text(".exotic-now")).toContain("Celestial NighthawkHelmet · 1 copy");
    expect(text(".pool")).toContain("Ruled out by your Exotic");
    await press("Set targets");
    await press(/^Save build/);
    await press("Update build");
    expect(library()[0].draft.exoticHash).toBe(nighthawk.itemHash);
    await press("Edit targets");
    await press("Clear required Exotic");
    await press("Set targets");
    await press(/^Save build/);
    await press("Update build");
    expect(library()[0].draft.exoticHash).toBeUndefined();
  });

  const escape = () =>
    act(async () => {
      const e = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      const at = document.activeElement!;
      // The browser cancels the dialog unless the key press was used up.
      if (at.dispatchEvent(e))
        at.closest("dialog")?.dispatchEvent(
          new Event("cancel", { cancelable: true }),
        );
    });

  it("closes an open list with Escape before the dialog", async () => {
    await open(entry("a"));
    await press("Edit targets");
    await pick("Weapons", 1);
    const toggle = document.querySelector<HTMLElement>(".exotic-now button")!;
    for (const from of [
      toggle,
      document.querySelector<HTMLElement>('[aria-label="Health minimum"]')!,
    ]) {
      await act(async () => toggle.click());
      await act(async () => from.focus());
      expect(document.querySelector(".exotic-list")).not.toBeNull();
      await escape();
      expect(document.querySelector(".exotic-list")).toBeNull();
      expect(sentence()).toBe("Only Weapons counts.");
      expect(document.activeElement).toBe(from);
    }
    const reason = Array.from(
      document.querySelectorAll<HTMLElement>(".pool-reasons button"),
    )[0];
    await act(async () => {
      reason.focus();
      reason.click();
    });
    expect(document.querySelector(".pool-list")).not.toBeNull();
    await escape();
    expect(document.querySelector(".pool-list")).toBeNull();
    expect(sentence()).toBe("Only Weapons counts.");
    await escape();
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("explains a required Exotic that is gone", async () => {
    await open(entry("a", { exoticHash: 12345 }));
    await press("Edit targets");
    expect(text(".exotic-now")).toContain("Exotic not found");
    expect(text("dialog")).toContain("No verified copy of the required Exotic");
  });

  it("names the armor in the Postmaster as left out", async () => {
    items = SAMPLE.items.map((i) =>
      i.kind === "armor" && i.location === "vault" && i.slotName === "Legs"
        ? { ...i, location: "postmaster" as const }
        : i,
    );
    await open(entry("a"));
    await press("Edit targets");
    await press(/^In the Postmaster/);
    expect(text(".pool")).toContain("Collect these in game");
  });

  it("asks Collections only after opting in, and never drafts a preview", async () => {
    const asked: Record<string, unknown>[] = [];
    const inventory = fetch;
    const scope = {
      characterId: hunter.id,
      classType: hunter.classType,
      manifestVersion: SAMPLE.manifestVersion,
    };
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!url.includes("/collections")) return inventory(url, init);
      const body = JSON.parse(String(init!.body));
      asked.push(body);
      return Response.json(
        body.nodeHash
          ? {
              nodeHash: body.nodeHash,
              skipped: { restricted: 2, unknown: 0, missingStats: 0 },
              collections: {
                ...scope,
                rolls: [
                  {
                    itemHash: 77,
                    collectibleHash: 78,
                    classType: hunter.classType,
                    slotName: "Legs",
                    name: "Preview Strides",
                    rarity: "Legendary",
                    icon: null,
                    stats: [200, 0, 0, 0, 0, 0],
                  },
                ],
              },
            }
          : {
              ...scope,
              groups: [
                { nodeHash: 5, name: "Leg Armor", exotics: false, count: 3 },
              ],
            },
      );
    });
    await open(entry("a"));
    await press("Edit targets");
    expect(asked).toEqual([]);
    await pick("Weapons", 1);
    await act(async () =>
      document
        .querySelector<HTMLInputElement>(".collections-part input")!
        .click(),
    );
    await wait();
    const select = document.querySelector<HTMLSelectElement>(
      '[aria-label="Collections group"]',
    )!;
    await act(async () => {
      select.value = "5";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await wait();
    expect(asked.map((a) => a.nodeHash)).toEqual([undefined, 5]);
    expect(text(".collections-body")).toContain("1 piece added");
    expect(text(".collections-body")).toContain("Skipped: 2 you can’t pull");
    await submit(/^Optimize$/);
    await wait(20);
    expect(text(".preview-note")).toContain("Get Preview Strides in game");
    const use = buttons().find((b) => b.textContent === "Use in draft")!;
    expect(use.disabled).toBe(true);
  });
});

describe("power and marks in the build", () => {
  it("shows the power and type of each piece and the total", async () => {
    await open(entry("a"));
    const slot = button(/^Kinetic Weapons · /);
    expect(slot.getAttribute("aria-label")).toMatch(
      /\d+ Power · Hand Cannon · Tier \d/,
    );
    expect(slot.querySelector(".slot-power")!.textContent).toMatch(/^\d+$/);
    for (const tile of document.querySelectorAll(".slot-open")) {
      const tier = tile.getAttribute("aria-label")?.match(/Tier (\d)/);
      expect(tile.querySelectorAll(".slot-art > .pips i")).toHaveLength(
        Number(tier?.[1] ?? 0),
      );
    }
    const powers = Object.values(draft.selected).map(
      (id) => SAMPLE.items.find((i) => i.id === id)!.power!,
    );
    expect(text(".total-power")).toBe(
      Math.floor(powers.reduce((a, b) => a + b) / 8) + "Total Power",
    );
  });
  it("compares the total with what is equipped, piece by piece", async () => {
    const other = SAMPLE.items.find(
      (i) =>
        i.slotName === "Kinetic Weapons" &&
        i.id !== kinetic &&
        i.rarity !== "Exotic" &&
        !i.isEquipped,
    )!;
    // 8 less in one slot is 1 less on average. The others stay as they are.
    items = SAMPLE.items.map((i) =>
      i.id === other.id ? { ...i, power: 392 } : i,
    );
    const selected = { ...draft.selected, "Kinetic Weapons": other.id };
    await open(
      snapshot(
        "a",
        { ...draft, selected },
        items.filter((i) => Object.values(selected).includes(i.id)),
        hunter.id,
        SAMPLE.manifestVersion,
      ),
    );
    expect(text(".total-power")).toBe("399Total Power−1 from 400 equipped");
    await press("Reset build");
    await press("Reset draft");
    expect(text(".total-power")).toBe("400Total Power");
  });
  it("shows tags, power and tier in the gear list", async () => {
    localStorage.setItem(
      "d2bp:item-tags:v1:3:1000",
      JSON.stringify({ [nighthawk.id]: ["peak"] }),
    );
    await open(entry("a"));
    const tile = document.querySelector(
      `.open-gear[data-id="${nighthawk.id}"]`,
    )!;
    expect(tile.querySelector(".tile-bar b")!.textContent).toBe("400");
    expect(tile.querySelectorAll(".pips i")).toHaveLength(nighthawk.gearTier!);
    expect(tile.querySelector(".tile-bar .lucide-star")).not.toBeNull();
    expect(tile.ariaLabel).toMatch(/Tier 5 · 400 Power/);
    expect(button(/^Helmet · /).ariaLabel).toContain("peak");
  });
  it("has no total while a piece is missing or has no power", async () => {
    items = SAMPLE.items.map((i) =>
      i.id === kinetic ? { ...i, power: null } : i,
    );
    await open(entry("a"));
    expect(document.querySelector(".total-power")).toBeNull();
  });
});

// Control lock delivery independently of storage events in the other tab.
function holdLibrary() {
  let grant!: () => void;
  const waiting = new Promise<void>((done) => (grant = done));
  const request = vi.fn(
    async (name: string, options: LockOptions, write: () => unknown) => {
      expect(name).toBe(key);
      expect(options.mode).toBe("exclusive");
      await waiting;
      return write();
    },
  );
  vi.stubGlobal("navigator", { locks: { request } });
  return { grant, request };
}

it("waits for the latest library before saving a copy and keeps both additions", async () => {
  await open(entry("a"));
  const { grant, request } = holdLibrary();
  await press(/^Save build/);
  await press("Save copy");
  expect(button("Save copy").disabled).toBe(true);
  expect(button("Update build").disabled).toBe(true);
  expect(request).toHaveBeenCalledOnce();
  expect(library()).toHaveLength(1);
  const other = entry("other", { name: "Other" });
  localStorage.setItem(key, JSON.stringify([other, ...library()]));
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  expect(text("dialog")).toContain("Waiting to save");
  await act(async () => grant());
  expect(text(".toast")).toContain("Build saved");
  expect(library()).toHaveLength(3);
  expect(library()[1]).toEqual(other);
  expect(library()[2].id).toBe("a");
  expect(new Set(library().map((e: { id: string }) => e.id)).size).toBe(3);
});

it("refuses a stale update even before a storage event, preserving the draft", async () => {
  await open(entry("a"));
  const { grant } = holdLibrary();
  await press(/^Save build/);
  await press("Update build");
  const other = entry("a", { name: "Other" });
  localStorage.setItem(key, JSON.stringify([other]));
  await act(async () => grant());
  expect(library()).toEqual([other]);
  expect(text(".notice")).toContain("Nothing was written");
  expect(text(".toast") ?? "").not.toContain("Build saved");
  expect(text("h1")).toBe("Mine");
  expect(text(".draft-state")).toBe("Unsaved draft");
  await press(/^Save build/);
  expect(find("Update build")).toBeUndefined();
});

it("cancels a queued save when the dialog is dismissed", async () => {
  await open(entry("a"));
  const { grant, request } = holdLibrary();
  await press(/^Save build/);
  await press("Save copy");
  await press("Close");
  expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
  await act(async () => grant());
  expect(library()).toHaveLength(1);
  expect(text(".toast") ?? "").not.toContain("Build saved");
  expect(saveButton().disabled).toBe(false);
});

it("does not fall back to an unlocked write when Web Locks are missing", async () => {
  await open(entry("a"));
  vi.stubGlobal("navigator", {});
  const before = localStorage.getItem(key);
  await press(/^Save build/);
  await press("Save copy");
  expect(localStorage.getItem(key)).toBe(before);
  expect(text(".notice")).toContain("Web Locks");
  expect(saveButton().disabled).toBe(true);
  expect(text(".toast") ?? "").not.toContain("Build saved");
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

it("moves the title actions into one menu on a phone and keeps Save out", async () => {
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), { matches: query.includes("720px") }),
  );
  await open(entry("a"));
  expect(find("Undo")).toBeUndefined();
  expect(find("Reset build")).toBeUndefined();
  expect(saveButton().closest(".more-menu")).toBeNull();
  await press("More");
  const menu = document.querySelector(".more-panel")!;
  for (const name of ["Undo", "Reset build", /^Compare build/, /Themes/])
    expect(menu.contains(button(name))).toBe(true);
  expect(menu.textContent).toContain("Synced");
  await press("Reset build");
  expect(document.querySelector(".more-panel")).toBeNull();
  expect(text("dialog")).toContain("Reset build?");
  await press("Close");
  expect(document.activeElement).toBe(button("More"));
  // The notice already says what a partial sync means.
  await refresh(items, true);
  expect(text(".notice")).toContain("Partial inventory");
  expect(document.querySelector(".build-title .sync")).toBeNull();
  await press("More");
  expect(text(".more-panel .sync")).toContain("Partial sync");
  await press("More");
  // Another notice in its place does not.
  const helmet = draft.selected.Helmet;
  await refresh(
    items.filter((i) => i.id !== helmet),
    true,
  );
  expect(text(".notice")).not.toContain("Partial inventory");
  expect(text(".build-title .sync")).toContain("Partial sync");
});

describe("the item popup on the planner", () => {
  const popup = () => document.querySelector(".item-popup");
  it("opens from a slot, selects it and closes on Escape", async () => {
    await open(entry("a"));
    const slot = button(/^Helmet · Celestial Nighthawk/);
    await press(/^Helmet · Celestial Nighthawk/);
    expect(popup()!.textContent).toContain("Celestial Nighthawk");
    expect(document.querySelector("dialog.item-screen")).toBeNull();
    expect(slot.getAttribute("aria-expanded")).toBe("true");
    expect(slot.parentElement!.dataset.active).toBe("true");
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(slot);
  });

  it("opens from every weapon and armor slot, with the change button beside it", async () => {
    await open(entry("a"));
    for (const slot of Object.keys(draft.selected)) {
      const { name } = SAMPLE.items.find((i) => i.id === draft.selected[slot])!;
      await act(async () =>
        buttons()
          .find((b) => b.ariaLabel?.startsWith(slot + " · " + name))!
          .click(),
      );
      expect(popup()!.textContent).toContain(name);
      const browse = button("Browse " + slot);
      expect(browse.title).toMatch(/^Change /);
      await act(async () => browse.click());
      expect(browse.getAttribute("aria-pressed")).toBe("true");
    }
  });

  it("opens from the tray, and closes with another Guardian", async () => {
    guardians = SAMPLE.characters;
    await open(entry("a"));
    const tile = document.querySelector<HTMLElement>(".open-gear")!;
    await act(async () => tile.click());
    expect(popup()).not.toBeNull();
    expect(tile.getAttribute("aria-expanded")).toBe("true");
    const other = SAMPLE.characters.find((c) => c.id !== hunter.id);
    if (other) {
      await press(new RegExp("^" + other.className));
      expect(popup()).toBeNull();
    }
  });

  it("compares with the next item picked in the tray", async () => {
    await open(entry("a"));
    await press(/^Helmet · Celestial Nighthawk/);
    await press("Compare");
    expect(popup()).toBeNull();
    // Tab goes on in the tray, where the other piece is.
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(document.activeElement).toBe(
      document.querySelector('.open-gear[tabindex="0"]'),
    );
    const other = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.dataset.id !== nighthawk.id)!;
    await act(async () => other.click());
    expect(popup()).toBeNull();
    expect(text("dialog.item-screen")).toContain("Celestial Nighthawk");
  });
});

describe("importing builds", () => {
  const saved = (id: string, name: string) => entry(id, { name });
  // Choosing a file, as the browser's own dialog would.
  async function choose(value: unknown, name = "backup.json", size = 0) {
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    const body =
      typeof value === "string" || value instanceof Promise
        ? value
        : JSON.stringify(value);
    const file = new File([], name);
    const text = vi.fn(async () => body);
    Object.defineProperty(file, "text", { value: text });
    Object.defineProperty(file, "size", { value: size });
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [file],
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await wait();
    return text;
  }
  async function start() {
    await open(entry("a"));
    await press(/^Saved builds/);
    button("Import").focus();
  }
  const pickFor = (name: string, value: string) =>
    act(async () => {
      const select = document.querySelector<HTMLSelectElement>(
        `select[aria-label="What to do with ${name}"]`,
      )!;
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

  it("adds the chosen builds and keeps the draft", async () => {
    await start();
    await choose([entry("a"), saved("b", "Second"), saved("c", "Third")]);
    expect(text("dialog")).toContain("3 builds in backup.json");
    expect(text("dialog")).toContain("Already saved.");
    expect(library()).toHaveLength(1);
    await act(async () =>
      document
        .querySelector<HTMLInputElement>('[aria-label="Import Third"]')!
        .click(),
    );
    await press("Import 1 build");
    expect(library().map((e: { id: string }) => e.id)).toEqual(["b", "a"]);
    expect(text(".toast")).toBe("1 build imported");
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(button("Import"));
    await press(/^Planner/);
    expect(text(".draft-state")).toBe("Saved");
  });

  it("replaces a saved build only when asked, and lets go of it", async () => {
    await start();
    await choose(entry("a", { targets: [9, 0, 0, 0, 0, 0] }));
    expect(button("No builds selected").disabled).toBe(true);
    await pickFor("Mine", "replace");
    await press("Import 1 build");
    expect(library()).toHaveLength(1);
    expect(library()[0].draft.targets[0]).toBe(9);
    // No saved build holds the draft now, so it is kept for the next visit.
    const copy = localStorage.getItem("d2bp:draft:v1:3:1000:" + hunter.id);
    expect(JSON.parse(copy!)).toMatchObject([{ draft }]);
    await press(/^Planner/);
    // Update build would undo the import.
    await press(/^Save build/);
    expect(find("Update build")).toBeUndefined();
  });

  it("asks again when the file or the library changes", async () => {
    await start();
    const edited = (n: number) => entry("a", { targets: [n, 0, 0, 0, 0, 0] });
    await choose(edited(9));
    await pickFor("Mine", "replace");
    await choose(edited(8));
    expect(find("No builds selected")).toBeDefined();
    await pickFor("Mine", "replace");
    localStorage.setItem(key, JSON.stringify([edited(7)]));
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(find("No builds selected")).toBeDefined();
    expect(library()[0].draft.targets[0]).toBe(7);
  });

  it("explains a file it can't use and recovers with another", async () => {
    await start();
    await choose("not a build");
    expect(text("dialog [role=alert]")).toContain("isn’t a build file");
    await choose([saved("b", "Second"), { id: "broken" }]);
    expect(text("dialog [role=alert]")).toContain("1 damaged build");
    await press("Import 1 build");
    expect(library()).toHaveLength(2);
  });

  it("keeps the import open while waiting and cancels on Close", async () => {
    await start();
    await choose(saved("b", "Second"));
    const { grant, request } = holdLibrary();
    await press("Import 1 build");
    expect(text("dialog")).toContain("Waiting to import");
    expect(button("Import 1 build").disabled).toBe(true);
    await press("Close");
    expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
    await act(async () => grant());
    expect(library()).toHaveLength(1);
    expect(text(".toast") ?? "").not.toContain("imported");
  });

  it("keeps saving on when the storage is full", async () => {
    await start();
    await choose(saved("b", "Second"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await press("Import 1 build");
    expect(text(".notice")).toContain("storage is full");
    expect(library()).toHaveLength(1);
    expect(find("Open Second")).toBeUndefined();
    vi.mocked(Storage.prototype.setItem).mockRestore();
    await choose(saved("b", "Second"));
    await press("Import 1 build");
    expect(library()).toHaveLength(2);
    expect(text(".notice") ?? "").not.toContain("storage is full");
  });

  it("does not let Undo tie an old draft to a build that came back", async () => {
    await open(entry("a"));
    await press("Reset build");
    await press("Reset draft");
    await press(/^Saved builds/);
    await press("Delete Mine");
    await press("Delete copy");
    await choose(entry("a", { targets: [9, 0, 0, 0, 0, 0] }));
    await press("Import 1 build");
    await press(/^Planner/);
    await press("Undo");
    await press(/^Save build/);
    expect(find("Update build")).toBeUndefined();
  });

  it("keeps an empty slot empty after its build was replaced", async () => {
    const selected = { ...draft.selected };
    delete selected["Kinetic Weapons"];
    await open(entry("a", { selected }));
    await press(/^Saved builds/);
    await choose(entry("a", { selected, targets: [9, 0, 0, 0, 0, 0] }));
    await pickFor("Mine", "replace");
    await press("Import 1 build");
    await refresh([...items]);
    await press(/^Planner/);
    await press(/^Compare build/);
    expect(text("dialog")).toContain("incomplete");
  });

  it("does not bring back a build that was turned down", async () => {
    await start();
    await choose([saved("b", "Second"), saved("c", "Third")]);
    const third = () =>
      document.querySelector<HTMLInputElement>('[aria-label="Import Third"]')!;
    await act(async () => third().click());
    localStorage.setItem(key, JSON.stringify([entry("a"), saved("d", "New")]));
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(third().checked).toBe(false);
    expect(find("Import 1 build")).toBeDefined();
    // Another file is a new question.
    await choose([saved("e", "Fifth"), saved("c", "Third")]);
    expect(third().checked).toBe(true);
  });

  it("ignores a slow file once another was chosen or the dialog closed", async () => {
    await start();
    let finish!: (body: string) => void;
    const slow = () => new Promise<string>((done) => (finish = done));
    const third = JSON.stringify(saved("c", "Third"));
    await choose(slow(), "slow.json");
    expect(text("dialog")).toContain("Reading slow.json…");
    await choose(saved("b", "Second"), "fast.json");
    await act(async () => finish(third));
    expect(text("dialog")).toContain("1 build in fast.json");
    await choose(slow(), "slow.json");
    await press("Close");
    await act(async () => finish(third));
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("describes each control by the details of its build", async () => {
    await start();
    const lost = saved("b", "Second");
    lost.draft.selected.Helmet = "999";
    lost.names["999"] = "Knucklehead Radar";
    lost.hashes["999"] = 5;
    await choose([
      lost,
      { ...entry("a", { targets: [9, 0, 0, 0, 0, 0] }), saved: "?" },
    ]);
    const described = (selector: string) =>
      document.getElementById(
        document.querySelector(selector)!.getAttribute("aria-describedby")!,
      )!.textContent;
    expect(described('[aria-label="Import Second"]')).toContain(
      "Not in your latest inventory: Knucklehead Radar.",
    );
    expect(described("dialog select")).toMatch(/this one from an unknown date/);
  });

  it("moves focus to the library when an import can't be stored", async () => {
    await start();
    await choose(saved("b", "Second"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw Error("blocked");
    });
    await press("Import 1 build");
    expect(button("Import").disabled).toBe(true);
    expect(document.activeElement?.textContent).toBe("Account library");
  });

  it("exports a library that imports again", async () => {
    await open(entry("a"), saved("b", "Second"));
    await press(/^Saved builds/);
    const blobs: Blob[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (b: Blob) => (blobs.push(b), "blob:x"),
        revokeObjectURL: () => {},
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    await press("Export all");
    expect(click).toHaveBeenCalledOnce();
    const reader = new FileReader();
    const body = await new Promise<string>((done) => {
      reader.onload = () => done(reader.result as string);
      reader.readAsText(blobs[0]);
    });
    expect(JSON.parse(body)).toEqual(library());
    // Spaces for reading could take a full library past what Import accepts.
    expect(body).toBe(JSON.stringify(JSON.parse(body)));
    await press("Delete Second");
    await press("Delete copy");
    await choose(body, "all.json", blobs[0].size);
    await press("Import 1 build");
    expect(library().map((e: { id: string }) => e.id)).toEqual(["b", "a"]);
  });
  it("reads no file that is larger than a full library", async () => {
    await open(entry("a"));
    await press(/^Saved builds/);
    const at = await choose([saved("b", "Second")], "full.json", MAX_FILE);
    expect(at).toHaveBeenCalledOnce();
    expect(find("Import 1 build")).toBeDefined();
    const over = await choose([saved("b", "Second")], "x.json", MAX_FILE + 1);
    expect(over).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("too large");
  });
});

describe("marks on the planner's gear", () => {
  const helmet = draft.selected.Helmet;
  const star = (box: Element | null | undefined) =>
    box?.querySelector(".tag-mark svg")?.getAttribute("class");
  beforeEach(() =>
    localStorage.setItem(
      "d2bp:item-tags:v1:3:1000",
      JSON.stringify({ [helmet]: ["build", "keep", "peak"] }),
    ),
  );

  it("always shows the star in the slot and in the gear list", async () => {
    await open(entry("a"));
    await press("Browse Helmet");
    const at = (kind: string) =>
      document.querySelector(`${kind}[data-id="${helmet}"]`);
    expect(star(at(".slot-open"))).toContain("lucide-star");
    expect(star(at(".open-gear"))).toContain("lucide-star");
  });

  it("always shows the star in Vault Clean", async () => {
    await open(entry("a"));
    await press(/^Vault Clean/);
    expect(
      star(document.querySelector(`.open-gear[data-id="${helmet}"]`)),
    ).toContain("lucide-star");
  });

  it("says when a stat total in the gear list is partial", async () => {
    const piece = SAMPLE.items.find((i) => i.id === helmet)!;
    const stats = piece.stats.filter((s) => s.name !== "Super");
    items = SAMPLE.items.map((i) => (i === piece ? { ...i, stats } : i));
    await open(entry("a"));
    await press("Browse Helmet");
    expect(text(`.open-gear[data-id="${helmet}"] .cell-info`)).toContain(
      stats.reduce((n, s) => n + s.value, 0) + " from 5 of 6 stats",
    );
  });

  it("tells the slot of a weapon from its element", async () => {
    items = SAMPLE.items.map((i) =>
      i.id === kinetic
        ? {
            ...i,
            family: undefined,
            damageType: { ...i.damageType, name: "Strand" },
          }
        : i,
    );
    await open(entry("a"));
    const slot = document.querySelector(`.slot-open[data-id="${kinetic}"]`)!;
    expect(slot.getAttribute("aria-label")).toContain(" · Strand damage");
    expect(slot.querySelector("small")!.textContent).toContain("Kinetic slot");
    expect(slot.querySelector<HTMLElement>(".slot-element")!.title).toBe(
      "Strand damage",
    );
  });

  it("compares the Power of the build with the equipped gear", async () => {
    const other = SAMPLE.items.find(
      (i) =>
        i.slotName === "Helmet" &&
        i.classType === hunter.classType &&
        i.id !== helmet &&
        i.rarity !== "Exotic",
    )!;
    const power = (n: number) => {
      items = SAMPLE.items.map((i) =>
        i.id === other.id ? { ...i, power: n } : i,
      );
    };
    const selected = { ...draft.selected, Helmet: other.id };
    const swapped = snapshot(
      "a",
      { ...draft, selected },
      SAMPLE.items.filter((i) => Object.values(selected).includes(i.id)),
      hunter.id,
      SAMPLE.manifestVersion,
      activeSubclass(SAMPLE.items, hunter.id),
    );
    power(440);
    await open(swapped);
    expect(text(".total-power")).toBe("405Total Power+5 from 400 equipped");
    power(360);
    await refresh(items);
    expect(text(".total-power")).toBe("395Total Power−5 from 400 equipped");
  });
});

describe("an unsaved build after a reload", () => {
  const copyKey = "d2bp:draft:v1:3:1000:" + hunter.id;
  const legacyKey = "d2bp:abilities:v1:3:1000:" + hunter.id;
  const titan = SAMPLE.characters[1];
  const plan = createPlan(2240888816);
  const mods = options(nighthawk, true).find((o) => o.mods.length)!.mods;
  const cowl = SAMPLE.items.find(
    (i) =>
      i.slotName === "Helmet" &&
      i.classType === hunter.classType &&
      i.rarity !== "Exotic" &&
      !i.isEquipped,
  )!;
  const full = {
    name: "Planned",
    selected: { ...draft.selected, Helmet: cowl.id },
    pins: [cowl.id],
    excluded: [nighthawk.id],
    targets: [10, 20, 30, 40, 50, 60],
    priorities: [2, 1, 0, 0, 0, 0],
    ranking: "edits" as const,
    exoticHash: nighthawk.itemHash,
    sets: { "Some set": 2 },
    allowMods: true,
  };
  const stored = () => JSON.parse(localStorage.getItem(copyKey) ?? "null");
  const kept = () => stored()?.[0].draft;
  // Every write except the ones a test makes itself.
  const writes = () => vi.spyOn(Storage.prototype, "setItem");
  const show = async (view?: string, props = { membership: "1000" }) => {
    await act(async () =>
      root.render(<Planner signedIn accounts={[]} view={view} {...props} />),
    );
    for (let i = 0; i < 50 && !find("Refresh inventory"); i++) await wait();
    await wait();
  };
  const reload = async (view?: string, props?: { membership: string }) => {
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/");
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await show(view, props);
  };
  const keep = (change: Partial<typeof draft> = full, build?: unknown) =>
    localStorage.setItem(
      copyKey,
      JSON.stringify([
        { ...entry("draft", change), hashes: hashes(), names: names() },
        ...(build ? [build] : []),
      ]),
    );
  const known = SAMPLE.items.filter(
    (i) => i.id === cowl.id || Object.values(draft.selected).includes(i.id),
  );
  const hashes = () => Object.fromEntries(known.map((i) => [i.id, i.itemHash]));
  const names = () => Object.fromEntries(known.map((i) => [i.id, i.name]));
  const swap = async (item: Item) => {
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith(item.name))!;
    await act(async () => tile.click());
    await press("Full details");
    await press("Use in draft");
  };
  const tell = (name: string) =>
    act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: name }));
    });
  const helmet = (item: Item) => button(new RegExp("^Helmet · " + item.name));
  const back = "Your unsaved build is back.";

  const minimums = () =>
    Array.from(
      document.querySelectorAll<HTMLInputElement>("dialog input[type=number]"),
    );
  const preview = async (value: number) => {
    await press("Edit targets");
    expect(minimums()).toHaveLength(6);
    await act(async () => {
      for (const input of minimums()) {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>("dialog .buttons.sticky .primary")!
        .click(),
    );
    await wait();
  };

  const setHealth = async (value: number) => {
    await press("Edit targets");
    await act(async () => {
      const health = document.querySelector<HTMLInputElement>(
        'dialog [aria-label="Health minimum"]',
      )!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(health, String(value));
      health.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Set targets");
  };

  it("returns focus to Refresh inventory after a failed initial load recovers", async () => {
    const real = fetch;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ error: "Unavailable" }, { status: 503 }),
        )
        .mockImplementation(real),
    );
    await show();
    expect(text('[role="alert"]')).toContain("Unavailable");
    await press("Refresh inventory");
    await wait();
    expect(document.activeElement).toBe(button("Refresh inventory"));
    expect(text(".planner > .sr-only")).toBe("Inventory refresh complete.");
    expect(text('[role="alert"]')).toBeUndefined();
  });

  it("pins the conflict to the version shown even when later storage events arrive", async () => {
    await show();
    const change = (health: number) =>
      keep({ targets: [0, health, 0, 0, 0, 0] });
    change(61);
    await tell(copyKey);
    await setHealth(71);
    expect(kept().targets[1]).toBe(61);
    change(96);
    await tell(copyKey);
    expect(text(".notice")).toContain("Health minimum 71 here, 96 there");
    await press("Keep mine");
    expect(kept().targets[1]).toBe(96);
    expect(text(".notice")).toContain("Nothing was replaced");
    change(99);
    await tell(copyKey);
    await press("Keep mine");
    expect(kept().targets[1]).toBe(99);
    await press("Keep mine");
    expect(kept().targets[1]).toBe(71);
    expect(find("Keep mine")).toBeUndefined();
  });

  it("adopts identical concurrent edits without writing, then protects a different saved source", async () => {
    await show();
    await setHealth(70);
    const raw = localStorage.getItem(copyKey)!;
    localStorage.removeItem(copyKey);
    await reload();
    localStorage.setItem(copyKey, raw);
    const write = writes();
    await setHealth(70);
    expect(find("Keep mine")).toBeUndefined();
    expect(write.mock.calls.some(([key]) => key === copyKey)).toBe(false);
    await setHealth(71);
    expect(kept().targets[1]).toBe(71);
    localStorage.setItem(
      copyKey,
      JSON.stringify([stored()[0], entry("saved")]),
    );
    await tell(copyKey);
    expect(find("Keep mine")).toBeDefined();
  });

  it("keeps a completed target preview out of equipped gear, storage and Undo", async () => {
    await show();
    expect(text(".draft-state")).toBe("Equipped gear");
    const write = writes();
    await preview(100);
    expect(find("Use in draft")).toBeDefined();
    expect(text(".draft-state")).toBe("Equipped gear");
    await press("Cancel");
    expect(button("Undo").getAttribute("aria-disabled")).toBe("true");
    expect(write.mock.calls.some(([key]) => key === copyKey)).toBe(false);
    expect(stored()).toBeNull();
    await press("Edit targets");
    expect(minimums().map((i) => Number(i.value))).toEqual(
      base.targets.map(() => 0),
    );
  });

  it("cancels an active target preview without overwriting a recovered draft", async () => {
    keep({
      targets: [13, 0, 0, 0, 0, 0],
      allowMods: true,
      mods: { [nighthawk.id]: mods },
    });
    await show();
    const raw = localStorage.getItem(copyKey);
    const terminate = vi.fn();
    vi.stubGlobal(
      "Worker",
      class {
        terminate = terminate;
        postMessage() {}
      },
    );
    await preview(100);
    await press("Cancel search");
    expect(terminate).toHaveBeenCalledOnce();
    expect(localStorage.getItem(copyKey)).toBe(raw);
    expect(button("Undo").getAttribute("aria-disabled")).toBe("true");
    await reload();
    await press("Edit targets");
    expect(minimums().map((i) => Number(i.value))).toContain(13);
  });

  it("keeps preview targets through refresh and retry, then applies them in one undoable edit", async () => {
    await open(entry("a"));
    const saved = library();
    await preview(75);
    await refresh(structuredClone(SAMPLE.items));
    expect(find("Use in draft")).toBeDefined();
    await refresh(items.filter((i) => i.id !== cowl.id));
    expect(find("Use in draft")).toBeUndefined();
    await press("Search again");
    await wait();
    expect(text(".draft-state")).toBe("Saved");
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          "dialog .result-note button.text-link",
        )!
        .click(),
    );
    expect(minimums().map((i) => Number(i.value))).toEqual(Array(6).fill(75));
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>("dialog .buttons.sticky .primary")!
        .click(),
    );
    await wait();
    expect(stored()).toBeNull();
    await press("Use in draft");
    expect(kept().targets).toEqual(Array(6).fill(75));
    expect(library()).toEqual(saved);
    await press("Undo");
    expect(text(".draft-state")).toBe("Saved");
    expect(stored()).toBeNull();
    expect(library()).toEqual(saved);
  });

  it("brings back swapped gear, targets and the open saved build", async () => {
    await open(entry("a", { mods: { [nighthawk.id]: mods } }));
    expect(stored()).toBeNull();
    await swap(cowl);
    expect(kept().selected.Helmet).toBe(cowl.id);
    await press("Edit targets");
    const input = document.querySelector<HTMLInputElement>(
      "dialog input[type=number]",
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "30");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Set targets");
    const before = kept();
    expect(before.targets).toContain(30);
    await reload();
    expect(text(".planner-body .notice")).toContain(back);
    expect(text(".draft-state")).toBe("Unsaved draft");
    helmet(cowl);
    expect(kept()).toEqual(before);
    await press(/^Save build/);
    await press("Update build");
    expect(library()).toHaveLength(1);
    expect(library()[0].draft).toEqual(before);
    expect(stored()).toBeNull();
    await reload();
    expect(text(".notice")).toBeUndefined();
    expect(text(".draft-state")).toBe("Equipped gear");
  });

  it("brings back every part of the draft", async () => {
    keep({ ...full, abilities: { plan } });
    await show();
    expect(text("h1")).toBe("Planned");
    // Only an edit writes, and it writes the whole draft again.
    await press("Planned");
    await press("Rename");
    expect(kept()).toEqual({ ...draft, ...full, abilities: { plan } });
    expect(find("Undo")!.ariaDisabled).toBe("false");
  });

  it("stores no account data next to the draft", async () => {
    guardians = SAMPLE.characters.map((c) => ({
      ...c,
      artifactProgress: { artifactPoints: 4 } as never,
    }));
    await show();
    await swap(cowl);
    expect(Object.keys(stored()[0]).sort()).toEqual(
      "character draft hashes id names rules saved version".split(" "),
    );
    expect(localStorage.getItem(copyKey)).not.toMatch(
      /artifactP|sockets|token|membership/i,
    );
    expect(location.href).not.toContain(hunter.id);
  });

  it("is never written by a visit, a sync or a restore", async () => {
    keep();
    const raw = localStorage.getItem(copyKey);
    const spy = writes();
    await show();
    await refresh(SAMPLE.items.filter((i) => i.id !== cowl.id));
    await refresh(SAMPLE.items);
    await press(/^Titan/);
    await press(/^Hunter/);
    await press(/^Saved builds/);
    await reload();
    expect(spy).not.toHaveBeenCalled();
    expect(localStorage.getItem(copyKey)).toBe(raw);
  });

  it("goes when the draft is back to where it started", async () => {
    await show();
    await swap(cowl);
    expect(stored()).not.toBeNull();
    await press("Undo");
    expect(stored()).toBeNull();
    await swap(cowl);
    await swap(nighthawk);
    expect(stored()).toBeNull();
    await swap(cowl);
    await press("Reset build");
    await press("Reset draft");
    expect(stored()).toBeNull();
    await press("Undo");
    expect(kept().selected.Helmet).toBe(cowl.id);
  });

  it("offers Reset next to the note", async () => {
    keep();
    await show();
    await press("Reset");
    await press("Reset draft");
    expect(text(".notice")).toBeUndefined();
    expect(stored()).toBeNull();
    expect(text(".draft-state")).toBe("Equipped gear");
  });

  it.each([
    ["deleted", () => []],
    // Without a new time, as a file edited by hand could have it.
    [
      "changed",
      () => {
        const [old] = library();
        return [{ ...old, draft: { ...old.draft, name: "Newer" } }];
      },
    ],
  ])("never overwrites a saved build that was %s since", async (_, next) => {
    await open(entry("a"));
    await swap(cowl);
    const after = next();
    localStorage.setItem(key, JSON.stringify(after));
    await reload();
    helmet(cowl);
    await press(/^Save build/);
    expect(find("Update build")).toBeUndefined();
    await act(async () =>
      document.querySelector<HTMLElement>("dialog .primary")!.click(),
    );
    expect(library()).toHaveLength(after.length + 1);
    expect(library().slice(1)).toEqual(after);
  });

  it("explains gear that is gone, and waits for gear that is late", async () => {
    keep();
    const raw = localStorage.getItem(copyKey);
    [items, partial] = [SAMPLE.items.filter((i) => i.id !== cowl.id), true];
    await show();
    expect(text(".draft-state")).toBe("Waiting for sync");
    button("Helmet · " + cowl.name + " · Waiting for sync");
    await refresh(items);
    expect(text(".draft-state")).toBe("Gear missing");
    expect(text(".notice")).toContain(cowl.name);
    expect(localStorage.getItem(copyKey)).toBe(raw);
    await refresh(
      SAMPLE.items.map((i) => (i.id === cowl.id ? { ...i, itemHash: 1 } : i)),
    );
    expect(text(".notice")).toContain("No longer the copy");
    await refresh(SAMPLE.items);
    helmet(cowl);
  });

  it("returns with its Guardian, and asks before a build replaces it", async () => {
    keep();
    const raw = localStorage.getItem(copyKey);
    localStorage.setItem(key, JSON.stringify([entry("a")]));
    guardians = [titan, hunter];
    await show();
    expect(text(".notice")).not.toContain(back);
    await press(/^Saved builds/);
    await press("Open Mine");
    expect(text("dialog")).toContain("replaces the draft you haven’t saved");
    await press("Keep my draft");
    expect(localStorage.getItem(copyKey)).toBe(raw);
    await press(/^Planner/);
    await press(/^Hunter/);
    helmet(cowl);
    await press(/^Saved builds/);
    await press("Open Mine");
    // A newer draft from another tab was not what the question was about.
    keep({ ...full, name: "Newer" });
    await press("Open saved build");
    expect(text("h1")).toBe("Mine");
    expect(kept().name).toBe("Newer");
  });

  it("keeps the draft when its saved build is deleted here", async () => {
    await open(entry("a"));
    expect(stored()).toBeNull();
    await press(/^Saved builds/);
    await press("Delete Mine");
    await press("Delete copy");
    expect(kept().name).toBe("Mine");
    expect(stored()).toHaveLength(1);
    await reload();
    expect(text("h1")).toBe("Mine");
    expect(text(".notice")).toContain(back);
  });

  it("keeps another Guardian's draft when its build is deleted here", async () => {
    await open(entry("a"));
    await press(/^Titan/);
    await press(/^Saved builds/);
    await press("Delete Mine");
    await press("Delete copy");
    expect(kept().name).toBe("Mine");
    expect(localStorage.getItem(copyKey.replace(hunter.id, titan.id))).toBe(
      null,
    );
  });

  const unsaved = () => text('[aria-label="Unsaved builds"]');

  it("lists every Guardian's unsaved build in the library", async () => {
    await show();
    await press(/^Saved builds/);
    expect(unsaved()).toBeUndefined();
    await press(/^Planner/);
    await swap(cowl);
    await press(/^Titan/);
    await press(/^Saved builds/);
    expect(unsaved()).toContain("Hunter");
    expect(unsaved()).not.toContain("Titan");
    await press(/^Keep editing/);
    expect(text("h1")).not.toBe("Saved builds");
    helmet(cowl);
    await press("Undo");
    await press(/^Saved builds/);
    expect(unsaved()).toBeUndefined();
  });

  it("lists an unsaved build left before a refresh", async () => {
    keep();
    guardians = [titan, hunter];
    await show("library");
    expect(unsaved()).toContain("Hunter");
    await press(/^Keep editing/);
    helmet(cowl);
  });

  const worn = (list: Item[]) =>
    list.map((i) =>
      i.id === cowl.id
        ? {
            ...i,
            isEquipped: true,
            characterId: hunter.id,
            location: nighthawk.location,
          }
        : i.id === nighthawk.id
          ? { ...i, isEquipped: false }
          : i,
    );
  it.each([
    ["the gear is swapped in game", SAMPLE.items, worn(SAMPLE.items), cowl],
    [
      "a partial sync is completed",
      SAMPLE.items.filter((i) => i.id !== nighthawk.id),
      SAMPLE.items,
      nighthawk,
    ],
  ])(
    "lists no Guardian that was only visited when %s",
    async (_, first, next, item) => {
      items = first;
      partial = first.length < next.length;
      await show();
      await press(/^Titan/);
      await press(/^Saved builds/);
      await refresh(next);
      expect(unsaved()).toBeUndefined();
      await press(/^Planner/);
      await press(/^Hunter/);
      helmet(item);
      expect(text(".draft-state")).toBe("Equipped gear");
      expect(text(".notice")).toBeUndefined();
    },
  );

  it("lists no undone draft after the gear is swapped in game", async () => {
    await show();
    await swap(cowl);
    await swap(nighthawk);
    await press(/^Titan/);
    await press(/^Saved builds/);
    await refresh(worn(SAMPLE.items));
    expect(unsaved()).toBeUndefined();
  });

  it.each([["visited"], ["not visited"]])(
    "follows another tab's draft for a Guardian that was %s",
    async (visited) => {
      if (visited === "not visited") guardians = [titan, hunter];
      await show();
      if (visited === "visited") await press(/^Titan/);
      await press(/^Saved builds/);
      keep();
      await tell(copyKey);
      expect(unsaved()).toContain("Planned");
      localStorage.removeItem(copyKey);
      await tell(copyKey);
      expect(unsaved()).toBeUndefined();
      keep();
      await tell(copyKey);
      await press(/^Keep editing/);
      expect(text("h1")).toBe("Planned");
    },
  );

  it("still lists another Guardian's changes when their saved build is deleted", async () => {
    await open(entry("a"));
    await swap(cowl);
    await press(/^Titan/);
    await press(/^Saved builds/);
    expect(unsaved()).toContain("Changes to Mine");
    await press("Delete Mine");
    await press("Delete copy");
    expect(unsaved()).toContain("Mine");
    expect(unsaved()).not.toContain("Changes to");
    await press(/^Keep editing/);
    helmet(cowl);
  });

  it("writes nothing when a build that isn't open is deleted", async () => {
    keep();
    const raw = localStorage.getItem(copyKey);
    localStorage.setItem(key, JSON.stringify([entry("a")]));
    await show("library");
    await press("Delete Mine");
    await press("Delete copy");
    expect(library()).toEqual([]);
    expect(localStorage.getItem(copyKey)).toBe(raw);
  });

  it("names another Guardian with an unsaved build", async () => {
    keep();
    guardians = [titan, hunter];
    await show();
    expect(text(".draft-state")).toBe("Equipped gear");
    expect(text(".notice")).toContain("Your Hunter has an unsaved build.");
    expect(find("Reset")).toBeUndefined();
    await press("Show Hunter");
    helmet(cowl);
    expect(text(".notice")).toContain(back);
    expect(text(".notice")).not.toContain("Your Hunter");
  });

  it("names another Guardian with abilities from an earlier version", async () => {
    localStorage.setItem(legacyKey, JSON.stringify({ plan }));
    guardians = [titan, hunter];
    await show();
    expect(text(".notice")).toContain("Your Hunter has an unsaved build.");
    await press("Dismiss");
    expect(text(".notice")).toBeUndefined();
  });

  it("is quiet about a build that another Guardian wears, but protects it", async () => {
    const worn = SAMPLE.items.find(
      (i) => i.id === draft.selected["Kinetic Weapons"],
    )!;
    keep(baseDraft(SAMPLE.items, hunter, false));
    const raw = localStorage.getItem(copyKey);
    guardians = [titan, hunter];
    await show();
    expect(text(".notice")).toBeUndefined();
    await refresh(
      SAMPLE.items.map((i) =>
        i.id === worn.id
          ? { ...i, isEquipped: false, location: "vault", characterId: null }
          : i,
      ),
    );
    await press(/^Vault Clean/);
    const tile = Array.from(
      document.querySelectorAll<HTMLElement>(".open-gear"),
    ).find((b) => b.ariaLabel!.startsWith(worn.name + " · Vault"))!;
    expect(tile.ariaLabel).toContain("Other draft");
    expect(localStorage.getItem(copyKey)).toBe(raw);
  });

  it("says so when another tab removed the copy of a draft edited here", async () => {
    await show();
    await swap(cowl);
    localStorage.removeItem(copyKey);
    await tell(copyKey);
    expect(text(".notice")).toContain("Another tab changed the unsaved build");
    expect(find("Use the other tab’s build")).toBeUndefined();
    expect(stored()).toBeNull();
    await press("Keep mine");
    expect(text(".notice")).toBeUndefined();
    expect(kept().selected.Helmet).toBe(cowl.id);
  });

  it("stays quiet when another tab removed a copy only shown here", async () => {
    keep();
    await show();
    await press("Dismiss");
    localStorage.removeItem(copyKey);
    await tell(copyKey);
    expect(text(".notice")).toBeUndefined();
    expect(stored()).toBeNull();
  });

  it("shows the note when switching to its Guardian", async () => {
    keep();
    guardians = [titan, hunter];
    await show();
    await press(/^Hunter/);
    expect(text(".planner-body .notice")).toContain(back);
    helmet(cowl);
    await press(/^Titan/);
    expect(text(".notice")).toBeUndefined();
  });

  it("goes when a saved build is opened over it", async () => {
    keep();
    localStorage.setItem(key, JSON.stringify([entry("a")]));
    await show("library");
    await press("Open Mine");
    expect(stored()).not.toBeNull();
    await press("Open saved build");
    expect(stored()).toBeNull();
  });

  it("updates Vault Clean for another tab's stored gear without changing the open draft", async () => {
    await show("vault-clean");
    const notes = () =>
      document
        .querySelector('.open-gear[data-id="' + cowl.id + '"]')
        ?.getAttribute("aria-label");
    expect(notes()).toBeTruthy();
    expect(notes()).not.toContain("Stored draft");
    keep();
    const latest = localStorage.getItem(copyKey);
    const changed = () =>
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: copyKey }));
      });
    changed();
    expect(notes()).toContain("Stored draft");
    expect(notes()).toContain("Pinned");
    expect(localStorage.getItem(copyKey)).toBe(latest);
    localStorage.setItem(copyKey, "{invalid");
    changed();
    expect(text(".arsenal")).toContain("suggestions are paused");
    expect(localStorage.getItem(copyKey)).toBe("{invalid");
    localStorage.removeItem(copyKey);
    changed();
    expect(notes()).not.toContain("Stored draft");
    expect(text(".arsenal")).not.toContain("suggestions are paused");
  });

  it("protects the Power picks on the full account and on a Guardian even with a Slop tag", async () => {
    const high = {
      ...cowl,
      id: "5551",
      itemInstanceId: "5551",
      power: 510,
      location: "vault" as const,
      characterId: null,
      gearTier: 1,
      state: {
        ...cowl.state,
        locked: false,
        masterworked: false,
        crafted: false,
        canEquip: true,
        canTransfer: true,
      },
    };
    const other = {
      ...high,
      id: "5552",
      itemInstanceId: "5552",
      classType: titan.classType,
      power: 520,
    };
    items = [...items, high, other];
    localStorage.setItem(
      "d2bp:item-tags:v2:3:1000",
      JSON.stringify({ "5551": ["slop"] }),
    );
    await show("vault-clean");
    const notes = () =>
      document
        .querySelector('.open-gear[data-id="5551"]')
        ?.getAttribute("aria-label");
    expect(notes()).toContain("Slop");
    expect(notes()).toContain("Protected");
    expect(notes()).toContain("Max equippable · Hunter");
    expect(notes()).not.toContain("Account Power");
    await refresh(items.filter((i) => i.id !== other.id));
    expect(notes()).toContain("Account Power");
    await refresh(items, true);
    expect(notes()).not.toContain("Account Power");
    expect(notes()).not.toContain("Max equippable");
    expect(text(".arsenal")).toContain("suggestions are paused");
  });

  it("is protected in Vault Clean before its Guardian is opened", async () => {
    keep();
    guardians = [titan, hunter];
    await show("vault-clean");
    expect(document.body.textContent).toContain("Other draft");
  });

  it("is in the targets of a page that opens with them", async () => {
    keep();
    await show("optimizer");
    expect(
      Array.from(
        document.querySelectorAll<HTMLInputElement>(
          "dialog input[type=number]",
        ),
        (i) => Number(i.value),
      ).sort(),
    ).toEqual(full.targets);
  });

  it("stays apart from the sample and other accounts", async () => {
    keep();
    await show(undefined, { membership: "" });
    expect(text("h1")).toBe(base.name);
    await swap(cowl);
    expect(localStorage.length).toBe(2);
    expect(kept().name).toBe("Planned");
  });

  it("carries over abilities kept by an earlier version", async () => {
    const raw = JSON.stringify({ plan });
    localStorage.setItem(legacyKey, raw);
    await show();
    expect(text(".planner-body .notice")).toContain(back);
    expect(localStorage.getItem(legacyKey)).toBe(raw);
    // The old copy stays until the new one is written.
    const refused = writes().mockImplementation(() => {
      throw new DOMException("No", "QuotaExceededError");
    });
    await swap(cowl);
    expect(localStorage.getItem(legacyKey)).toBe(raw);
    refused.mockRestore();
    await press("Try again");
    expect(kept()).toMatchObject({
      abilities: { plan },
      selected: { Helmet: cowl.id },
    });
    expect(localStorage.getItem(legacyKey)).toBeNull();
  });

  it("wins over older abilities, which go for good", async () => {
    keep();
    localStorage.setItem(legacyKey, JSON.stringify({ plan }));
    await show();
    await press("Reset");
    await press("Reset draft");
    expect(localStorage.length).toBe(0);
  });

  it("never warns or clobbers from a tab that made no edit", async () => {
    keep({ ...full, pins: [], excluded: [] });
    await show();
    await press("Dismiss");
    keep({ ...full, pins: [], name: "Theirs" });
    const raw = localStorage.getItem(copyKey);
    await tell(copyKey);
    expect(text(".notice")).toBeUndefined();
    expect(localStorage.getItem(copyKey)).toBe(raw);
    // Its first edit starts from an older draft, so the player decides.
    await swap(nighthawk);
    expect(text(".notice")).toContain("Another tab changed the unsaved build");
    expect(localStorage.getItem(copyKey)).toBe(raw);
    await press("Use the other tab’s build");
    expect(text("h1")).toBe("Theirs");
    expect(kept().name).toBe("Theirs");
    await press("Undo");
    helmet(nighthawk);
    expect(kept().name).toBe("Planned");
  });

  it("leaves another tab's draft alone when this one has nothing unsaved", async () => {
    await show();
    keep();
    const raw = localStorage.getItem(copyKey);
    await tell(copyKey);
    await press("Reset build");
    await press("Reset draft");
    expect(text(".notice")).toBeUndefined();
    expect(localStorage.getItem(copyKey)).toBe(raw);
  });

  it("keeps planning possible while storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("No", "SecurityError");
    });
    await show();
    await swap(cowl);
    helmet(cowl);
    expect(document.querySelector(".planner-body")!.textContent).toContain(
      "unsaved build isn’t kept",
    );
  });
});
