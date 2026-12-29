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
const exotics = '[aria-label="Exotics"] strong';

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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
  expect(all(exotics).map((e) => e.textContent)).toEqual([
    "Ace of Spades",
    "Celestial Nighthawk",
  ]);
  expect(all('[aria-label="Other saved gear"] li')).toHaveLength(6);
  expect(text("[data-build]")).toContain(
    "Targets: Health 100. All gear found.",
  );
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
  expect(text("[data-build]")).toContain("1 of 8 items needs checking.");
  expect(text("[data-build]")).toContain("1 item not found:");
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
  await show({ entries: [saved], drafts });
  expect(all("[data-draft]")).toEqual([]);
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
  expect(text("[data-build]")).toContain("In plannerUnsaved changes");
  await act(async () =>
    all('[aria-label="Keep editing Fresh on your Titan"]')[0].click(),
  );
  expect(onResume).toHaveBeenCalledWith(characters[1].id);
  // Saved again elsewhere, so the changes don't belong to it anymore.
  await show({ entries: [{ ...saved, saved: "later" }], drafts, onResume });
  expect(text("[data-draft]")).toContain("Not in your saved builds");
  expect(text("[data-build]")).not.toContain("Unsaved changes");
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
