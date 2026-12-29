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
} from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { search, type Request } from "@/lib/planner/search";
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
  const form = (start: Partial<Draft> = {}, onSave = vi.fn()) =>
    show(
      <Goals
        draft={{ ...draft, ...start }}
        plan={draft}
        current={current}
        draftRows={rows}
        items={items}
        baseline={baseline}
        recheck={null}
        ask={ask}
        identify={() => ""}
        partial={false}
        abilities={{ view: undefined }}
        editAbilities={() => {}}
        collections={null}
        onSave={onSave}
      />,
    );
  const rank = (stat: string) =>
    document.querySelectorAll<HTMLElement>(`[aria-label="${stat} rank"]`);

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
});

describe("results", () => {
  it("tells options apart and sums up the trade before the table", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (e: { data: unknown }) => void;
        postMessage(request: Request) {
          this.onmessage?.({ data: search(request) });
        }
        terminate() {}
      },
    );
    await show(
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
      />,
    );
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
