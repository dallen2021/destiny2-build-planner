import { describe, expect, it } from "vitest";
import { createPlan } from "@/lib/planner/abilities";
import { withAbilityDraft } from "@/lib/planner/abilities/records";
import { snapshot } from "@/lib/planner/library";
import { STATS, baseDraft, type Draft } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { checkBuild } from "./build-check";
import {
  gearSummary,
  goalSummary,
  savedSubclass,
  splitGear,
} from "./build-signature";

const { items, manifestVersion } = SAMPLE;
const hunter = SAMPLE.characters[0];
const draft = {
  ...baseDraft(items, hunter, true),
  targets: STATS.map(() => 0),
};
const leaving = (...empty: string[]) =>
  Object.fromEntries(
    Object.entries(draft.selected).filter(([slot]) => !empty.includes(slot)),
  );
const entry = (change: Partial<Draft> = {}) =>
  snapshot(
    "a",
    { ...draft, ...change },
    items,
    hunter.id,
    manifestVersion,
    "Gunslinger",
  );
const gear = (from = entry(), have = items, partial = false) =>
  checkBuild(from, { ...SAMPLE, items: have, partial }, manifestVersion).gear;
const names = (list: { name: string }[]) => list.map((g) => g.name);
const without = (...slots: string[]) =>
  items.filter((i) => !slots.some((s) => i.id === draft.selected[s]));

describe("the subclass of a build", () => {
  const nightstalker = 2453351420;
  const planned = {
    draft: withAbilityDraft(draft, { plan: createPlan(nightstalker) }),
    subclass: "Gunslinger",
  };
  it("is the one it was saved with", () => {
    expect(savedSubclass(entry(), items)).toEqual({
      name: "Gunslinger",
      icon: expect.stringContaining("/common/"),
    });
    // Its symbol is only known while the account has it.
    expect(savedSubclass(entry(), [])).toEqual({ name: "Gunslinger" });
  });
  it("is the planned one when abilities are planned", () => {
    expect(savedSubclass(planned, items)).toEqual({ unknown: true });
    const look = { name: "Nightstalker", icon: "/common/a.png" };
    expect(
      savedSubclass(planned, items, (h) =>
        h === nightstalker ? look : undefined,
      ),
    ).toEqual(look);
  });
  it("is not guessed", () => {
    expect(savedSubclass({ draft }, items)).toEqual({});
    const broken = { ...draft, abilities: { plan: "?" } };
    expect(
      savedSubclass({ draft: broken, subclass: "Gunslinger" }, items),
    ).toEqual({});
  });
});

describe("the Exotics of a build", () => {
  const split = (from = entry(), have = items) =>
    splitGear(gear(from, have), from, have);
  it("come apart from the rest", () => {
    const { exotics, rest } = split();
    expect(names(exotics)).toEqual(["Ace of Spades", "Celestial Nighthawk"]);
    expect(rest).toHaveLength(6);
  });
  it("still count when the copy is gone, if something proves it", () => {
    const have = without("Kinetic Weapons", "Helmet");
    // Other Guardians have an Ace of Spades. Nothing says what the helmet was.
    expect(names(split(entry(), have).exotics)).toEqual(["Ace of Spades"]);
    const helmet = items.find((i) => i.id === draft.selected.Helmet)!;
    const required = entry({ exoticHash: helmet.itemHash });
    expect(split(required, have).exotics).toHaveLength(2);
  });
  it("can be none", () => {
    const selected = leaving("Helmet", "Kinetic Weapons");
    const { exotics, rest } = split(entry({ selected }));
    expect(exotics).toEqual([]);
    expect(rest).toHaveLength(8);
  });
});

it("sums up targets and ranks", () => {
  expect(goalSummary(draft)).toBe("No stat targets.");
  const targets = [80, 90, 0, 90, 0, 0];
  expect(goalSummary({ ...draft, targets })).toBe(
    "Targets: Health 90, Grenade 90 and Weapons 80.",
  );
  expect(
    goalSummary({ ...draft, targets, priorities: [1, 2, 0, 0, 0, 0] }),
  ).toBe(
    "Stat order: Weapons to 80 first, then Health to 90, then Grenade to 90 last.",
  );
});

it("sums up what the card doesn’t say about the gear", () => {
  expect(gearSummary(gear())).toBe("");
  const stowed = items.map((i) => ({ ...i, isEquipped: false }));
  expect(gearSummary(gear(entry(), stowed))).toBe("All gear found.");
  const have = without("Kinetic Weapons");
  expect(gearSummary(gear(entry(), have))).toBe("");
  expect(gearSummary(gear(entry(), have, true))).toBe("");
  const selected = leaving("Legs");
  expect(gearSummary(gear(entry({ selected }), have))).toBe("1 empty slot.");
  expect(gearSummary(gear(entry({ selected })))).toBe(
    "All gear found. 1 empty slot.",
  );
  expect(gearSummary(gear(entry({ selected: {} })))).toBe("8 empty slots.");
  expect(gearSummary(gear({ ...entry(), character: "gone" }))).toBe("");
});
