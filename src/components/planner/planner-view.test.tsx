// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SLOTS, STATS, type Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { weaponIcons } from "./game-icons";
import { GearSlot, StatBar, Subclass } from "./parts";
import { MoreMenu, QuickStats, SlotGlyph } from "./planner-view";
import { estimateNote, type StatRows } from "./stat-check";

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
const show = (node: ReactNode) => act(async () => root.render(node));
const one = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const worn = (kind: Item["kind"]) =>
  SAMPLE.items.find((i) => i.kind === kind && i.isEquipped)!;

const slot = (item: Item | undefined, change = {}) => (
  <GearSlot
    item={item}
    slot={item?.slotName ?? "Kinetic Weapons"}
    active={false}
    pinned={false}
    glyph={<SlotGlyph slot={item?.slotName ?? "Kinetic Weapons"} item={item} />}
    worn
    onPick={() => {}}
    onOpen={() => {}}
    {...change}
  />
);

it("shows Bungie's glyph for armor slots and weapon types, and none it lacks", async () => {
  const seen = new Set<string>();
  for (const name of SLOTS) {
    await show(<SlotGlyph slot={name} />);
    seen.add(one<HTMLImageElement>(".slot-glyph img").src);
  }
  expect(seen.size).toBe(5);
  const gun = worn("weapon");
  await show(<SlotGlyph slot={gun.slotName} item={gun} />);
  expect(one<HTMLImageElement>(".type-icon img").src).toContain(
    weaponIcons[gun.family!],
  );
  // An empty weapon slot has no icon in the game's data.
  await show(<SlotGlyph slot="Kinetic Weapons" />);
  expect(document.querySelector("img")).toBeNull();
});

it("gives both rails the same cues, each with words", async () => {
  for (const kind of ["weapon", "armor"] as const) {
    const base = worn(kind);
    const item = {
      ...base,
      state: { ...base.state, locked: true, masterworked: true },
    };
    await show(slot(item));
    const said = () => one(".slot-open").getAttribute("aria-label")!;
    const marks = () =>
      Array.from(document.querySelectorAll(".slot-art [role=img]"), (m) =>
        m.getAttribute("aria-label"),
      );
    expect(said()).toContain("Equipped · Masterwork · Locked");
    expect(said()).toContain(" · " + item.rarity);
    expect(marks()).toEqual(["Locked", "Equipped", "Masterwork"]);
    // The same piece with other perks is worn and changed.
    await show(slot(item, { status: "Draft" }));
    expect(marks()).toEqual([
      "Locked",
      "Equipped",
      "Changed in draft",
      "Masterwork",
    ]);
    expect(one(".slot-kind em").textContent).toBe("Draft");
    // Someone else wears it, so it isn't marked as equipped here.
    await show(slot(item, { status: "Draft", worn: false }));
    expect(marks()).toEqual(["Locked", "Changed in draft", "Masterwork"]);
    expect(said()).toContain("Equipped on another Guardian");
    expect(one(".slot-art .tile-icon").title).toContain(
      "Equipped on another Guardian",
    );
  }
});

it("tells met, missed, unproven and missing targets apart without color", async () => {
  const rows: StatRows = STATS.map((name, i) => ({
    name,
    armor: 60,
    reported: 60,
    adjustment: i === 3 ? null : 0,
    unverifiedSlots: [],
    unverifiedDraftSlots: i === 4 ? [...SLOTS] : [],
  }));
  const edit = vi.fn();
  await show(
    <StatBar
      stats={[110, 103, 57, 60, 20, 40]}
      base={STATS.map(() => null)}
      targets={[110, 110, 0, 50, 90, 0]}
      rows={rows}
      edit={edit}
    />,
  );
  const row = (name: string) => {
    const found = Array.from(
      document.querySelectorAll<HTMLElement>(".stat-row"),
    ).find((r) => r.textContent!.startsWith(name))!;
    const state = found.querySelector<HTMLElement>(".stat-state")!;
    return {
      value: found.querySelector(".stat-value")!.textContent,
      state: state.dataset.state,
      mark: state.querySelector("svg")?.classList[1] ?? state.textContent,
      label: found.getAttribute("aria-label")!,
      short: found.dataset.short,
    };
  };
  expect(row(STATS[0])).toMatchObject({ value: "110 / 110", state: "met" });
  expect(row(STATS[0]).label).toContain("target 110, met");
  expect(row(STATS[1])).toMatchObject({ value: "103 / 110", state: "missed" });
  expect(row(STATS[1]).label).toContain("target 110, missed by 7");
  expect(row(STATS[1]).short).toBe("true");
  expect(row(STATS[2])).toMatchObject({ value: "57", state: undefined });
  expect(row(STATS[3])).toMatchObject({
    value: "~60 / 50",
    state: "estimate",
    mark: "~",
  });
  expect(row(STATS[3]).label).toContain("not verified. Estimate");
  // Below its target, but nobody can say so.
  expect(row(STATS[4])).toMatchObject({
    value: "— / 90",
    state: "unknown",
    mark: "?",
    short: undefined,
  });
  expect(row(STATS[4]).label).toMatch(/ unknown, not verified/);
  expect(row(STATS[4]).label).not.toContain("20");
  expect(row(STATS[4]).label).not.toContain("Estimate");
  expect(new Set([0, 1, 3, 4].map((i) => row(STATS[i]).mark)).size).toBe(4);
});

it("explains ~ only while a number has one", () => {
  const rows = (adjustment: number | null, late: string[]): StatRows =>
    STATS.map((name) => ({
      name,
      armor: 60,
      reported: 60,
      adjustment,
      unverifiedSlots: [],
      unverifiedDraftSlots: late,
    }));
  expect(estimateNote(rows(null, []))).toContain("~ count armor only");
  expect(estimateNote(rows(0, ["Legs"]))).toContain("~ use only the available");
  for (const adjustment of [0, null])
    expect(estimateNote(rows(adjustment, [...SLOTS]))).toBe(
      "A dash means no reading for this armor.",
    );
});

it("keeps the subclass and its contents in one button", async () => {
  const pick = vi.fn();
  const item = SAMPLE.items.find((i) => i.slotName === "Subclass");
  await show(
    <Subclass item={item} onPick={pick}>
      <span className="kit-group">Super</span>
    </Subclass>,
  );
  expect(document.querySelectorAll("button")).toHaveLength(1);
  const button = one("button");
  expect(button.getAttribute("aria-label")).toMatch(/· Edit abilities$/);
  expect(
    document.getElementById(button.getAttribute("aria-describedby")!)!
      .textContent,
  ).toBe("Super");
  one(".kit-group").click();
  expect(pick).toHaveBeenCalledOnce();
});

it("names the state of all six stats in the short row", async () => {
  const rows: StatRows = STATS.map((name, i) => ({
    name,
    armor: 60,
    reported: 60,
    adjustment: i === 3 ? null : 0,
    unverifiedSlots: [],
    unverifiedDraftSlots: i === 4 ? [...SLOTS] : [],
  }));
  await show(
    <QuickStats
      stats={[110, 103, 57, 60, 20, 40]}
      targets={[110, 110, 0, 50, 90, 0]}
      rows={rows}
    />,
  );
  expect(one("[role=list]").closest("[aria-hidden]")).toBeNull();
  const items = Array.from(
    document.querySelectorAll<HTMLElement>("[role=listitem]"),
  );
  expect(items).toHaveLength(6);
  const row = (name: string) => {
    const item = items.find((e) => e.title.startsWith(name))!;
    return {
      said: item.querySelector(".sr")!.textContent!.slice(name.length + 2),
      mark: item.querySelector<HTMLElement>(".stat-state")?.dataset.state,
      value: item.querySelector("b")!.textContent,
    };
  };
  expect(STATS.map(row)).toEqual([
    { said: "110, target 110, met", mark: "met", value: "110" },
    { said: "103, target 110, missed by 7", mark: "missed", value: "103" },
    { said: "57", mark: undefined, value: "57" },
    {
      said: "estimate, about 60, target 50, not verified",
      mark: "estimate",
      value: "~60",
    },
    {
      said: "unknown, target 90, not verified",
      mark: "unknown",
      value: "—",
    },
    { said: "40", mark: undefined, value: "40" },
  ]);
});

it("closes the More menu on Escape, a press outside and a choice", async () => {
  const run = vi.fn(() => document.activeElement);
  await show(
    <>
      <MoreMenu>
        {(pick) => (
          <>
            <button onClick={pick(run)}>Reset build</button>
            {/* A list inside that takes Escape for itself. */}
            <input onKeyDown={(e) => e.preventDefault()} />
          </>
        )}
      </MoreMenu>
      <p>Outside</p>
    </>,
  );
  const toggle = one("button");
  const panel = () => document.querySelector(".more-panel");
  const open = () => act(async () => toggle.click());
  const escape = (from: Element) =>
    act(async () => {
      from.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  expect(toggle.textContent).toBe("More");
  await open();
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.getAttribute("aria-controls")).toBe(panel()!.id);
  const choice = one(".more-panel button");
  await act(async () => choice.focus());
  await escape(one(".more-panel input"));
  expect(panel()).not.toBeNull();
  await escape(choice);
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(toggle);

  // Not every press on the menu puts focus into it.
  await open();
  // A press on plain text in it does.
  await act(async () => (panel() as HTMLElement).focus());
  expect(document.activeElement).toBe(panel());
  await act(async () => (document.activeElement as HTMLElement).blur());
  await escape(document.body);
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(toggle);

  await open();
  await act(async () => {
    one("p").dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(panel()).toBeNull();

  await open();
  await act(async () => one(".more-panel button").click());
  expect(panel()).toBeNull();
  // The dialog that follows gives focus back to what had it.
  expect(run).toHaveReturnedWith(toggle);
});
