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
    "Targets: Health 100. All saved gear found.",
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
