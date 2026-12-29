// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { baseDraft, type Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { defaults, Inventory } from "./inventory";

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
const text = (at: ParentNode = document) =>
  at.querySelector(".arsenal")!.textContent!.replace(/\s+/g, " ");
const draft = baseDraft([], SAMPLE.characters[0]);
const show = (items: Item[], incomplete = false, filters: string[] = []) =>
  act(() =>
    root.render(
      <Inventory
        items={items}
        selected={[]}
        slot=""
        choose={() => {}}
        inspect={() => {}}
        peek={() => {}}
        tags={{}}
        draft={draft}
        used={new Set()}
        protectedBy={new Map()}
        incomplete={incomplete}
        vault
        browse={{ ...defaults, filters }}
        update={() => {}}
        identify={(i) => "Vault · " + i.id}
        find={() => {}}
      />,
    ),
  );
const base = SAMPLE.items.find((i) => i.kind === "weapon")!;
const copy = (id: string, change: Partial<Item> = {}): Item => ({
  ...base,
  id,
  itemInstanceId: id,
  isEquipped: false,
  location: "vault",
  ...change,
});
const safety =
  "Vault Clean only recommends what to review. It never changes your items.";
const loose = { rarity: "Legendary", tier: "Legendary", gearTier: 1 };
const open = { ...base.state, locked: false, masterworked: false };

it("states its scope once and gives an all-clear only when it is one", () => {
  show([copy("1")]);
  expect(text().split(safety)).toHaveLength(2);
  expect(text()).not.toContain("Advice only");
  expect(text()).toContain("All clear");
  show([copy("1")], true);
  expect(text()).not.toContain("All clear");
  expect(text()).toContain("suggestions are paused");
  show([copy("1"), copy("2", { ...loose, state: open, stats: [] })]);
  expect(text()).not.toContain("All clear");
});

it("shows what differs on each copy, also on one outside the list", () => {
  show([copy("1"), copy("2", { power: 390, state: open })], false, [
    "Protected",
  ]);
  const cell = document.querySelector(".copy-group .gear-cell")!;
  expect(cell.querySelector("dl")!.textContent).toContain("Power 400");
  const opener = cell.querySelector(".open-gear")!;
  expect(
    document.getElementById(opener.getAttribute("aria-describedby")!),
  ).toBe(cell.querySelector("dl"));
  show([copy("1"), copy("2", { ...loose, power: 390, state: open })], false, [
    "Protected",
  ]);
  const rest = document.querySelector(".copy-else")!;
  expect(rest.textContent).toContain("Vault · 2");
  expect(rest.textContent).toContain("Not in this list");
  expect(rest.textContent).toContain("Power 390");
  expect(rest.textContent).toContain("Locked No");
});

it("says when nothing visible differs, and what could not be compared", () => {
  show([copy("1"), copy("2")]);
  expect(text()).toContain("Nothing visible differs.");
  expect(document.querySelector(".copy-notes")).toBeNull();
  show([copy("1", { power: null }), copy("2", { power: null })]);
  expect(text()).toContain("Unknown on every copy: Power.");
  show([copy("1"), copy("2", { power: null })]);
  expect(text()).not.toContain("Nothing visible differs.");
  expect(text()).toContain("Unknown Power");
});
