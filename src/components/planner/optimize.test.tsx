// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  armorBaseline,
  armorProjection,
  baseDraft,
  STATS,
  totals,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { armorPool } from "@/lib/planner/armor-pool";
import { SAMPLE } from "@/lib/planner/sample";
import { search, type Match, type Request } from "@/lib/planner/search";
import { BuildDiff, Goals, Results } from "./optimize";

const [hero] = SAMPLE.characters;
const { items } = SAMPLE;
const armor = items.filter((i) => i.kind === "armor");
const worn = armor.filter((i) => i.isEquipped && i.characterId === hero.id);
const baseline = armorBaseline(hero, items);
const rows = armorProjection(baseline, worn).rows;
const draft: Draft = { ...baseDraft(items, hero), priority: 3 };
const current = totals(worn, draft, baseline.offset);
const ask = (d: Draft): Request => ({
  items: armor,
  draft: d,
  cls: hero.classType,
  character: hero.id,
  offset: baseline.offset,
  excluded: [],
});
let root: Root;
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ");
const show = (node: ReactNode) => act(async () => root.render(node));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("the targets form", () => {
  const form = (
    start: Partial<Draft> = {},
    onSave = vi.fn(),
    partial = false,
    plan = draft,
    gear = items,
  ) =>
    show(
      <Goals
        draft={{ ...draft, ...start }}
        plan={plan}
        current={current}
        draftRows={rows}
        items={gear}
        baseline={baseline}
        recheck={null}
        ask={ask}
        identify={() => ""}
        partial={partial}
        abilities={{ view: undefined }}
        editAbilities={() => {}}
        collections={null}
        onSave={onSave}
      />,
    );
  const rank = (stat: string) =>
    document.querySelectorAll<HTMLElement>(`[aria-label="${stat} rank"]`);

  it("separates equipped Armor Charge bonuses from targets and drops them on partial syncs", async () => {
    const font = (plugHash: number) => ({
      ...worn[0].sockets[0],
      plugHash,
      isEnabled: true,
    });
    const gear = items.map((item) =>
      item === worn[0]
        ? {
            ...item,
            sockets: [
              font(1781551382),
              font(1255614814),
              font(1130820873),
              font(1130820873),
              font(1130820873),
            ],
          }
        : item,
    );
    // Another Guardian's equipped Font cannot add a third stack.
    gear.push({
      ...worn[0],
      characterId: "other",
      sockets: [font(1781551382)],
    });
    const save = vi.fn();
    await form({}, save, false, draft, gear);
    expect(document.body.textContent).toContain("Equipped with Armor Charge");
    expect(document.body.textContent).toContain(
      "Grenade " +
        Math.min(200, baseline.rows[3].reported! + 40) +
        " (+40 from 2 Fonts)",
    );
    expect(document.body.textContent).toContain(
      "Super " +
        Math.min(200, baseline.rows[4].reported! + 50) +
        " (+50 from 3 Fonts)",
    );
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(".buttons.sticky .primary")!
        .click(),
    );
    expect(save).toHaveBeenCalledWith(draft, true);
    await form({}, save, true, draft, gear);
    expect(document.body.textContent).not.toContain(
      "Equipped with Armor Charge",
    );
  });

  it("keeps the diamonds without matchMedia", async () => {
    vi.stubGlobal("matchMedia", undefined);
    await form();
    expect(rank("Health")).toHaveLength(1);
    expect(rank("Health")[0].getAttribute("role")).toBe("radiogroup");
  });

  it("has one list per stat on small screens, and can clear a rank", async () => {
    vi.stubGlobal("matchMedia", (query: string) =>
      Object.assign(new EventTarget(), { matches: /640px/.test(query) }),
    );
    const onSave = vi.fn();
    await form({}, onSave);
    expect(document.querySelector(".ranks")).toBeNull();
    const pick = (stat: string, value: string) =>
      act(async () => {
        const list = rank(stat)[0] as HTMLSelectElement;
        list.value = value;
        list.dispatchEvent(new Event("change", { bubbles: true }));
      });
    await pick("Health", "2");
    await pick("Weapons", "2");
    const health = rank("Health")[0] as HTMLSelectElement;
    expect(rank("Health")).toHaveLength(1);
    expect(health.selectedOptions[0].textContent).toBe("2nd, shared");
    const about = document.getElementById(
      health.getAttribute("aria-describedby")!,
    );
    expect(about!.textContent).toContain("Equal with Weapons.");
    await pick("Weapons", "0");
    expect(health.selectedOptions[0].textContent).toBe("2nd");
    await pick("Health", "0");
    await act(async () =>
      document.querySelector<HTMLElement>(".buttons .ghost")!.click(),
    );
    expect(onSave.mock.calls[0][0].priorities).toBeUndefined();
  });

  it("calls a pin unknown, not gone, when the inventory is incomplete", async () => {
    const weapon = items.find((i) => i.kind === "weapon")!;
    await form({ pins: ["gone", weapon.id] }, undefined, true);
    const pinned = text('[aria-label="Pinned armor"]');
    expect(pinned).toContain("1 not found in this sync");
    expect(pinned).not.toContain("inventory");
  });

  it("closes the Exotic list once the player leaves it", async () => {
    await form();
    const toggle = document.querySelector<HTMLElement>(".exotic-now button")!;
    const list = () => document.querySelector(".exotic-list");
    const outside = document.querySelector<HTMLElement>(
      ".goal-abilities button",
    )!;
    const step = (run: () => void) => act(async () => run());
    await step(() => toggle.click());
    await step(() => list()!.querySelector("button")!.focus());
    expect(list()).not.toBeNull();
    await step(() => outside.focus());
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(outside);
    await step(() => toggle.click());
    await step(() =>
      list()!.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    );
    expect(list()).not.toBeNull();
    await step(() =>
      outside.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    );
    expect(list()).toBeNull();
  });

  it("puts what limits the search before the stats", async () => {
    const [helmet, other] = armor;
    await form({ pins: [helmet.id, "gone"], excluded: [other.id] });
    const pinned = document.querySelector('[aria-label="Pinned armor"]')!;
    expect(pinned.textContent).toContain(helmet.name);
    expect(pinned.textContent).toContain("1 not in your inventory");
    expect(text('[aria-label="Excluded armor"]')).toContain(other.name);
    const table = document.querySelector(".goal-table")!;
    for (const limit of document.querySelectorAll(
      ".exotic-pick, .goal-pieces, .goal-abilities",
    ))
      expect(
        limit.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
  });

  const button = (label: string) =>
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent!.includes(label),
    )!;
  it("sums up the search and links to its scope", async () => {
    await form({ excluded: [armor[0].id] }, undefined, true);
    const usable = armorPool(ask({ ...draft, excluded: [] })).rows.filter(
      (r) => !r.reason,
    );
    const scope = text(".scope")!;
    expect(scope).toContain(usable.length + " pieces: 5 equipped");
    expect(scope).toContain("Collections");
    expect(scope).toContain("Sample data");
    const link = button("Searches " + usable.length + " pieces");
    expect(link.textContent).toContain("Partial sync");
    await act(async () => link.click());
    expect(document.activeElement).toBe(document.querySelector(".scope"));
  });

  it("doesn't claim a search a pin blocks, and links to the pins", async () => {
    const plan = { ...draft, pins: ["gone"] };
    await form(plan, undefined, false, plan);
    expect(text("#search-blocker")).toContain("Check a missing piece.");
    expect(text(".scope")).toContain("Nothing yet");
    expect(text(".pool summary")).toContain("Can’t search yet");
    await act(async () => button("Go to Pinned armor").click());
    expect(document.activeElement!.getAttribute("aria-label")).toBe(
      "Pinned armor",
    );
  });

  it("names a pinned weapon that stops the search", async () => {
    const weapon = items.find((i) => i.kind === "weapon")!;
    const plan = { ...draft, pins: [weapon.id] };
    await form(plan, undefined, false, plan);
    expect(text("#search-blocker")).toContain(weapon.name);
    expect(text("#search-blocker")).not.toContain("missing");
    expect(text(".scope")).toContain("Nothing yet");
    // No such section here, so nothing to go to.
    expect(document.querySelector('[aria-label="Pinned armor"]')).toBeNull();
    expect(button("Go to")).toBeUndefined();
  });

  it("names the pin that conflicts with the required Exotic", async () => {
    const [pin, other] = armorPool(ask(draft)).rows.filter(
      (r, i, all) =>
        r.item.rarity === "Exotic" &&
        !r.reason &&
        all.findIndex((o) => o.item.itemHash === r.item.itemHash) === i,
    );
    const pins = [pin.id];
    const exoticHash = other.item.itemHash;
    await form({ pins, exoticHash }, undefined, false, { ...draft, pins });
    expect(text("#search-blocker")).toContain("Check " + pin.item.name + ".");
  });

  it("keeps the minimum, the equipped total and the estimate apart", async () => {
    await form({ targets: [0, 300, 0, 0, 0, 0] });
    expect(text("#goal-totals-1")).toBe(
      `Equipped ${baseline.rows[1].reported} · Draft est. ${current[1]}`,
    );
    const slider = document.querySelector('[aria-label="Health slider"]')!;
    // Touch doesn't focus a slider by itself, and the tip needs focus.
    await act(async () =>
      slider.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    );
    expect(document.activeElement).toBe(slider);
    const about = slider.getAttribute("aria-describedby")!.split(" ");
    expect(text("#" + about[1])).toMatch(/Above 100: shields.*200:/);
    await act(async () => button("Go to Health minimum").click());
    expect(document.activeElement!.getAttribute("aria-label")).toBe(
      "Health minimum",
    );
  });
});

describe("results", () => {
  // Shows these matches, or what a real search finds.
  const results = (
    change: Partial<Parameters<typeof Results>[0]> = {},
    matches?: Match[],
    paused?: (message: unknown) => void,
  ) => {
    let finished: ReturnType<typeof search>;
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (e: { data: unknown }) => void;
        postMessage(request: Request | { resume: string }) {
          if ("resume" in request) {
            paused?.(request);
            this.onmessage?.({ data: finished });
            return;
          }
          finished = search(request);
          if (paused && finished.without) {
            this.onmessage?.({
              data: {
                ...finished,
                without: { ...finished.without, complete: false },
              },
            });
            return;
          }
          const { withItem } = finished;
          this.onmessage?.({
            data: { withItem: matches ? { ...withItem, matches } : withItem },
          });
        }
        terminate() {}
      },
    );
    return show(
      <Results
        request={ask(draft)}
        equipped={current}
        current={current}
        draft={draft}
        selected={worn}
        verified={worn}
        baseline={baseline}
        issues={[]}
        identify={() => ""}
        partial={false}
        again={() => {}}
        apply={() => {}}
        edit={() => {}}
        close={() => {}}
        {...change}
      />,
    );
  };
  const match = (pieces: Item[], change: Partial<Match> = {}): Match => ({
    ids: pieces.map((i) => i.id),
    stats: current,
    missing: 0,
    overflow: 0,
    edits: 0,
    moves: 0,
    energy: 0,
    mods: {},
    ...change,
  });
  const copyOf = (item: Item, change: Partial<Item> = {}): Item => ({
    ...item,
    id: item.id + "-copy",
    itemInstanceId: item.id + "-copy",
    isEquipped: false,
    ...change,
  });
  // The worn gear with one piece changed for its copy.
  const swapped = (old: Item, copy: Item) => ({
    request: { ...ask(draft), items: [...armor, copy] },
    pieces: worn.map((i) => (i === old ? copy : i)),
  });
  const row = (kind: string) => text(`.trade [data-kind="${kind}"]`);

  it("offers continuation only for the unfinished side and returns to its results", async () => {
    const post = vi.fn();
    const apply = vi.fn();
    await results(
      { request: { ...ask(draft), tryId: worn[0].id }, apply },
      undefined,
      post,
    );
    const continueButton = () =>
      [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "Continue search",
      );
    expect(continueButton()).toBeUndefined();
    const without =
      document.querySelectorAll<HTMLButtonElement>(".options button")[1];
    await act(async () => without.click());
    expect(text(".result-note")).toContain("Time limit reached");
    await act(async () => continueButton()!.click());
    expect(post).toHaveBeenCalledWith({ resume: "without" });
    expect(
      document
        .querySelectorAll(".options button")[1]
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(continueButton()).toBeUndefined();
    expect(text(".result-note")).toContain("Every combination checked");
    expect(apply).not.toHaveBeenCalled();
  });

  it("tells options apart and sums up the trade before the table", async () => {
    await results();
    const cards = [...document.querySelectorAll(".option-cards button")];
    const names = cards.map((c) => c.querySelector("strong")!.textContent);
    expect(cards.length).toBeGreaterThan(1);
    expect(new Set(names).size).toBe(cards.length);
    cards.forEach((c, i) =>
      expect(c.textContent).toContain("Option " + (i + 1)),
    );
    const trade = document.querySelector(".trade")!;
    expect(trade.textContent).toMatch(/You (lose|gain)/);
    for (const after of [".stat-diff", ".buttons .primary"])
      expect(
        trade.compareDocumentPosition(document.querySelector(after)!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
  });

  it("focuses the best result of every new search", async () => {
    await results();
    const best = () => document.querySelector(".option-cards button");
    expect(document.activeElement).toBe(best());
    (document.activeElement as HTMLElement).blur();
    await results({ request: { ...ask(draft) } });
    expect(document.activeElement).toBe(best());
  });

  it("counts changed pieces out of view and goes to the next", async () => {
    const [a, b] = worn;
    const pieces = worn.map((i) => (i === a || i === b ? copyOf(i) : i));
    const box = (top: number) => ({ top, bottom: top }) as DOMRect;
    let first = 900;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        if (this.matches(".buttons")) return box(700);
        const at = [...document.querySelectorAll("li[data-changed]")].indexOf(
          this,
        );
        return box(at < 0 ? 0 : first + at * 100);
      },
    );
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      const items = [...armor, ...pieces.slice(0, 5)].filter(
        (i, n, all) => all.findIndex((o) => o.id === i.id) === n,
      );
      await results({ request: { ...ask(draft), items } }, [match(pieces)]);
      const move = (top: number) =>
        act(async () => {
          first = top;
          window.dispatchEvent(new Event("resize"));
        });
      await move(900);
      expect(text(".in-reach")).toBe("2 armor changes below");
      const link = document.querySelector<HTMLElement>(".in-reach button")!;
      await act(async () => link.click());
      expect(scroll).toHaveBeenCalled();
      expect(document.activeElement).toBe(
        document.querySelector("li[data-changed]"),
      );
      await move(-50);
      expect(text(".in-reach")).toBe("1 armor change above");
      await move(100);
      expect(text(".in-reach")).toBe("2 armor changes, all shown");
      // Scrolling everything into view must not take the focus away.
      await move(900);
      const again = document.querySelector<HTMLElement>(".in-reach button")!;
      again.focus();
      await move(100);
      expect(document.activeElement).toBe(again);
      await act(async () => again.click());
      expect(document.activeElement).toBe(
        document.querySelector("li[data-changed]"),
      );
    } finally {
      vi.restoreAllMocks();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("says when another copy of an Exotic has different perks", async () => {
    const exotic = worn.find((i) => i.rarity === "Exotic")!;
    const same = swapped(exotic, copyOf(exotic));
    await results({ request: same.request }, [match(same.pieces)]);
    expect(text(".trade")).toContain("You lose nothing from your draft.");
    const sockets = exotic.sockets.map((s) => ({ ...s, name: "Other spirit" }));
    const other = swapped(exotic, copyOf(exotic, { sockets }));
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await results({ request: other.request }, [match(other.pieces)]);
    expect(text(".trade")).not.toContain("lose nothing");
    expect(row("loss")).toContain("Your copy of " + exotic.name);
    expect(row("loss")).toContain("Other spirit");
  });

  it("warns when only the perks of another Exotic copy are unknown", async () => {
    const exotic = worn.find((i) => i.rarity === "Exotic")!;
    const sockets = exotic.sockets.map((s) => ({ ...s, plugHash: 0 }));
    const { request, pieces } = swapped(exotic, copyOf(exotic, { sockets }));
    await results({ request }, [match(pieces)]);
    expect(text(".trade")).not.toContain("lose nothing");
    expect(row("unknown")).toContain("another copy of the same Exotic");
    expect(row("unknown")).not.toContain("Change to");
  });

  it("doesn't say a set is added when the draft's own sets aren't known", async () => {
    const setPiece = armor.find((i) => i.inspector?.setBonus)!;
    const { setBonus } = setPiece.inspector!;
    const [a, b] = worn.filter((i) => i.rarity !== "Exotic");
    const inSet = (item: Item, on: boolean): Item => ({
      ...item,
      inspector: { ...item.inspector!, setBonus: on ? setBonus : null },
    });
    const gear = worn.map((i) => inSet(i, i === a || i === b));
    const second = gear.find((i) => i.id === b.id)!;
    const plain = inSet(copyOf(b), false);
    const request = { ...ask(draft), items: [...gear, plain] };
    await results(
      {
        request,
        selected: gear,
        verified: gear.filter((i) => i !== second),
      },
      [match(gear), match(gear.map((i) => (i === second ? plain : i)))],
    );
    const cards = text(".option-cards")!;
    expect(cards).toContain("Has " + setBonus!.name);
    expect(cards).toContain("No " + setBonus!.name);
    expect(cards).not.toMatch(/Adds|Without/);
    expect(row("unknown")).toContain("Some set bonus changes");
  });

  it("counts discarded mods, and lists them with a lost pin as losses", async () => {
    const legs = worn.find((i) => i.slotName === "Legs")!;
    const socket = legs.sockets.find((s) => s.reusablePlugs.length)!;
    const plan = {
      ...draft,
      pins: [legs.id],
      mods: { [legs.id]: [{ index: socket.index, hash: 1 }] },
    };
    const { request, pieces } = swapped(legs, copyOf(legs));
    await results({ request, draft: plan }, [
      match(pieces),
      match(worn, { mods: plan.mods }),
    ]);
    const cards = document.querySelectorAll(".option-cards button");
    expect(cards[0].textContent).toContain("1 mod change");
    expect(cards[1].textContent).toContain("No mod changes");
    expect(row("loss")).toContain("changes or removes 1 mod you chose");
    expect(row("loss")).toContain("unpins " + legs.name);
  });

  it("fills an empty slot instead of replacing a piece", async () => {
    const gear = worn.filter((i) => i.slotName !== "Legs");
    const selected = { ...draft.selected };
    delete selected.Legs;
    await results(
      { draft: { ...draft, selected }, selected: gear, verified: gear },
      [match(worn)],
    );
    expect(text(".trade")).toContain("Fills 1 empty slot");
    expect(text(".trade")).not.toMatch(/Replaces|set bonus changes/);
  });
});

it("shows a gain, a loss, no change, an unknown and a gap as different shapes", async () => {
  const before = STATS.map(() => 100);
  const after = [120, 80, 100, 100, 90, 100];
  await show(
    <BuildDiff
      columns={[
        ["Equipped", before],
        ["Draft", after],
      ]}
      targets={[0, 0, 0, 0, 150, 0]}
      rows={rows}
      known={STATS.map((_, i) => i !== 3)}
    />,
  );
  const row = (stat: string) =>
    [...document.querySelectorAll("tbody tr")].find(
      (r) => r.querySelector("th")!.textContent === stat,
    )!;
  const parts = (stat: string) =>
    [...row(stat).querySelectorAll<HTMLElement>("[data-part]")].map(
      (p) => p.dataset.part,
    );
  expect(parts("Weapons")).toEqual(["kept", "gained"]);
  expect(parts("Health")).toEqual(["kept", "lost"]);
  expect(parts("Class")).toEqual(["kept"]);
  expect(parts("Grenade")).toEqual(["unverified"]);
  expect(parts("Super")).toEqual(["kept", "lost", "gap", "target"]);
  expect(row("Weapons").textContent).toContain("+20");
  expect(row("Super").textContent).toContain("60 short");
  expect(
    row("Grenade").querySelector('[aria-label="Change unknown"]'),
  ).not.toBeNull();
});
