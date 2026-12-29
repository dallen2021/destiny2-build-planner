// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlan } from "@/lib/planner/abilities";
import { withAbilityDraft } from "@/lib/planner/abilities/records";
import { snapshot } from "@/lib/planner/library";
import { STATS, baseDraft, type Draft } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { SavedBuilds } from "./saved-builds";
import type { SavedBuildsProps } from "./saved-builds-props";

vi.mock("next/image", () => ({ default: () => null }));

const { items, characters, manifestVersion } = SAMPLE;
const [hunter] = characters;
const draft = {
  ...baseDraft(items, hunter, true),
  targets: STATS.map(() => 0),
};
const leaving = (...empty: string[]) =>
  Object.fromEntries(
    Object.entries(draft.selected).filter(([slot]) => !empty.includes(slot)),
  );
const entry = (name: string, change: Partial<Draft> = {}, subclass?: string) =>
  snapshot(
    name,
    { ...draft, name, ...change },
    items,
    hunter.id,
    manifestVersion,
    subclass,
  );
const noop = () => {};

let root: Root;
const show = (props: Partial<SavedBuildsProps> = {}) =>
  act(async () =>
    root.render(
      <SavedBuilds
        entries={[]}
        items={items}
        characters={characters}
        activeId=""
        sample={false}
        readOnly={false}
        manifestVersion={manifestVersion}
        onOpen={noop}
        onDelete={noop}
        onExport={noop}
        onExportAll={noop}
        onImport={noop}
        onPlanner={noop}
        {...props}
      />,
    ),
  );
const all = (selector: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(selector));
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ");
// The symbol in the header, without the web address.
const symbol = () =>
  document
    .querySelector("[data-build] h3")
    ?.parentElement?.previousElementSibling?.querySelector("img")
    ?.getAttribute("src")
    ?.replace("https://www.bungie.net", "");
const icon = (name: string) => items.find((i) => i.name === name)?.icon;
const type = (value: string) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>("[type=search]")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const exotics = '[aria-label="Exotics"] strong';

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("shows the subclass, the Exotics and the targets of a build", async () => {
  await show({
    entries: [entry("Raid", { targets: [0, 100, 0, 0, 0, 0] }, "Gunslinger")],
  });
  expect(text("[data-build] h3")).toBe("Raid");
  expect(text("[data-build]")).toContain("Hunter · Gunslinger");
  expect(icon("Gunslinger")).toBeTruthy();
  expect(symbol()).toBe(icon("Gunslinger"));
  expect(all(exotics).map((e) => e.textContent)).toEqual([
    "Ace of Spades",
    "Celestial Nighthawk",
  ]);
  expect(all('[aria-label="Other saved gear"] li')).toHaveLength(6);
  // The tag already says that the gear is there.
  expect(text("[data-build]")).toContain("Gear equipped");
  expect(text("[data-build]")).toContain("Targets: Health 100.");
  expect(text("[data-build]")).not.toContain("All gear found.");
});

it("shows no subclass symbol when the build names no subclass", async () => {
  await show({ entries: [entry("Raid")] });
  expect(text("[data-build] h3 + small")).toBe("Hunter");
  expect(symbol()).toBeUndefined();
});

it("finds the symbol of a planned subclass the account doesn’t list", async () => {
  const planned = withAbilityDraft(draft, { plan: createPlan(2453351420) });
  await show({
    entries: [entry("Void", { abilities: planned.abilities }, "Gunslinger")],
  });
  await vi.waitFor(
    () => expect(text("[data-build]")).toContain("Hunter · Nightstalker"),
    { timeout: 15000 },
  );
  expect(text("[data-build]")).not.toContain("Gunslinger");
  const { subclassInfo } = await import("./abilities");
  expect(subclassInfo(2453351420)?.icon).toBeTruthy();
  expect(symbol()).toBe(subclassInfo(2453351420)?.icon);
  await act(async () => all('[aria-label="Preview Void"]')[0].click());
  expect(text("dialog .quiet")).toContain("Hunter · Nightstalker · Saved");
}, 20000);

it("keeps every slot in one row without an Exotic", async () => {
  const selected = leaving("Helmet", "Kinetic Weapons");
  await show({ entries: [entry("Plain", { selected })] });
  expect(all(exotics)).toEqual([]);
  expect(all('[aria-label="Saved gear"] li')).toHaveLength(8);
  expect(text("[data-build]")).toContain("2 empty slots.");
});

it("tells missing gear from gear that is still syncing", async () => {
  const entries = [entry("Raid")];
  const have = items.filter((i) => i.id !== draft.selected.Legs);
  await show({ entries, items: have });
  expect(text("[data-build]")).toContain("1 item not found:");
  expect(text("[data-build]")).not.toContain("All gear found.");
  await show({ entries, items: have, partial: true });
  expect(text("[data-build]")).toContain("Waiting for sync:");
});

it("shows 30 builds, and what to do with none", async () => {
  await show({
    entries: Array.from({ length: 30 }, (_, i) => entry("Build " + i)),
  });
  expect(all("[data-build]")).toHaveLength(30);
  await show();
  expect(text("section")).toContain("No saved builds yet");
});

it("shows unsaved builds first, and the way back to one", async () => {
  const saved = entry("Raid");
  const working = {
    entry: { ...entry("Raid", { targets: [0, 50, 0, 0, 0, 0] }), id: "draft" },
    build: saved,
  };
  const titan = {
    ...entry("Fresh"),
    id: "draft",
    character: characters[1].id,
    saved: "",
  };
  const drafts = [working, { entry: titan }];
  const onResume = vi.fn();
  await show({ entries: [saved], drafts, activeId: saved.id });
  expect(all("[data-draft]")).toEqual([]);
  expect(text("[data-build]")).toContain("In planner");
  expect(all("[data-build][data-active]")).toHaveLength(1);
  await show({
    entries: [saved],
    drafts,
    onResume,
    activeId: saved.id,
    activeGuardian: hunter.id,
  });
  const [first, second] = all("[data-draft]").map((e) => e.textContent);
  expect(first).toContain("UnsavedIn planner");
  expect(first).toContain("Changes to Raid");
  expect(first).toContain("Targets: Health 50.");
  expect(second).toContain("Titan");
  expect(second).toContain("Not in your saved builds");
  expect(second).not.toContain("In planner");
  // Only the build that is open says so, not the saved one it changes.
  expect(text("[data-build]")).toContain("Unsaved changes");
  expect(text("[data-build]")).not.toContain("In planner");
  expect(all("[data-active]").map((e) => e.dataset.draft)).toEqual([hunter.id]);
  await type("fresh");
  expect(text('[role="status"]')).toBe("0 of 1 saved, 1 unsaved");
  expect(text("section")).toContain("No matching saved builds");
  await type("nothing");
  expect(text('[role="status"]')).toBe("0 of 1 saved, 0 unsaved");
  expect(text("section")).toContain("No matching builds");
  await type("");
  await act(async () =>
    all('[aria-label="Keep editing Fresh on your Titan"]')[0].click(),
  );
  expect(onResume).toHaveBeenCalledWith(characters[1].id);
  // Saved again elsewhere, so the changes don't belong to it anymore.
  await show({ entries: [{ ...saved, saved: "later" }], drafts, onResume });
  expect(text("[data-draft]")).toContain("Not in your saved builds");
  expect(text("[data-build]")).not.toContain("Unsaved changes");
});

it("claims nothing about a library it can’t read", async () => {
  const build = entry("Raid");
  const working = { ...entry("Raid 2"), id: "draft" };
  await show({
    readOnly: true,
    drafts: [{ entry: working, build }],
    onResume: noop,
  });
  expect(text("[data-draft]")).toContain("Started from Raid");
  expect(text("[data-draft]")).not.toContain("Not in your saved builds");
  await show({ readOnly: true, drafts: [{ entry: working }], onResume: noop });
  expect(text("[data-draft]")).not.toContain("Not in your saved builds");
  expect(text("[data-draft]")).not.toContain("Started from");
});

it("says when the gear of a build is what the Guardian has equipped", async () => {
  const entries = [entry("Raid")];
  await show({ entries });
  expect(text("[data-build]")).toContain("Gear equipped");
  await show({ entries: [entry("Part", { selected: leaving("Legs") })] });
  expect(text("[data-build]")).not.toContain("Gear equipped");
  const taken = items.map((i) =>
    i.id === draft.selected.Legs ? { ...i, isEquipped: false } : i,
  );
  await show({ entries, items: taken });
  expect(text("[data-build]")).not.toContain("Gear equipped");
});

it("keeps Open, Preview and Export on the card and Delete in its menu", async () => {
  const build = entry("Raid");
  const onDelete = vi.fn();
  await show({ entries: [build], onDelete });
  const menu = document.querySelector("[data-build] [popover]")!;
  expect(
    all("[data-build] button")
      .filter((b) => !menu.contains(b))
      .map((b) => b.getAttribute("aria-label")),
  ).toEqual(["Open Raid", "Preview Raid", "Export Raid", "More for Raid"]);
  const toggle = all('[aria-label="More for Raid"]')[0];
  expect(toggle.getAttribute("popovertarget")).toBe(menu.id);
  expect(menu.textContent).toBe("Delete Raid");
  await act(async () => menu.querySelector("button")!.click());
  expect(onDelete).toHaveBeenCalledWith(build);
  await show({ entries: [build], readOnly: true });
  expect(all("[data-build] button:disabled")).toHaveLength(2);
});

it("puts the builds right after the search, and in-game loadouts below", async () => {
  await show({ entries: [entry("Raid"), entry("Dungeon")] });
  const top = document
    .querySelector("[type=search]")!
    .closest("div")!.parentElement!;
  expect(top.nextElementSibling?.querySelector("[data-build]")).toBeTruthy();
  const loadouts = document.querySelector("details")!;
  expect(loadouts.open).toBe(false);
  await act(async () =>
    all("section button")
      .find((b) => b.textContent === "In-game loadouts")!
      .click(),
  );
  expect(loadouts.open).toBe(true);
  expect(document.activeElement).toBe(loadouts.querySelector("summary"));
  await type("dung");
  expect(text('[role="status"]')).toBe("1 of 2 builds");
  await show({ entries: [entry("Raid")], sample: true });
  expect(document.querySelector("details")).toBeNull();
});

it("keeps an open card menu beside its button when the window resizes", async () => {
  await show({ entries: [entry("Raid")] });
  const menu = document.querySelector<HTMLElement>("[data-build] [popover]")!;
  const more = all('[aria-label="More for Raid"]')[0];
  const at = (top: number) =>
    vi
      .spyOn(more, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(400, top, 44, 44));
  const toggle = (newState: string) =>
    act(async () =>
      menu.dispatchEvent(
        Object.assign(new Event("beforetoggle"), { newState }),
      ),
    );
  const resize = () =>
    act(async () => window.dispatchEvent(new Event("resize")));
  at(500);
  await toggle("open");
  expect(menu.style.top).toBe("494px");
  at(300);
  await resize();
  expect(menu.style.top).toBe("294px");
  await toggle("closed");
  at(200);
  await resize();
  expect(menu.style.top).toBe("294px");
});
