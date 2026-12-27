import { describe, expect, it } from "vitest";
import { snapshot, type RestorationIssue } from "@/lib/planner/library";
import { baseDraft, type Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import {
  activeSubclass,
  checkBuild,
  drift,
  explain,
  newSource,
  prune,
  remember,
  saveBlocks,
  waiting,
} from "./build-check";

const hunter = SAMPLE.characters[0];
const draft = baseDraft(SAMPLE.items, hunter, true);
const ids = Object.values(draft.selected);
const subclass = activeSubclass(SAMPLE.items, hunter.id);
const entry = snapshot(
  "a",
  draft,
  SAMPLE.items.filter((i) => ids.includes(i.id)),
  hunter.id,
  "1",
  subclass,
);
const helmet = draft.selected.Helmet;
const edit = (id: string, change: Partial<Item>) =>
  SAMPLE.items.map((i) => (i.id === id ? { ...i, ...change } : i));
const { characters } = SAMPLE;
const check = (items: Item[] = SAMPLE.items, from = entry, partial = false) =>
  checkBuild(from, { items, characters, partial }, "1");
const state = (items: Item[], slot = "Helmet") =>
  check(items).gear.find((g) => g.slot === slot)!.state;

describe("saved build check", () => {
  it("accepts gear that is equipped, carried or somewhere else", () => {
    const { gear, changed } = check();
    expect(new Set(gear.map((g) => g.state))).toEqual(new Set(["equipped"]));
    expect(changed).toEqual({ definitions: false, subclass: false });
    const away = { isEquipped: false, location: "vault" as const };
    expect(state(edit(helmet, { ...away, location: "carried" }))).toBe("ready");
    expect(state(edit(helmet, { ...away, characterId: null }))).toBe("moved");
  });

  it("does not call an item in the Postmaster ready", () => {
    const helm = SAMPLE.items.find((i) => i.id === helmet)!;
    const items = edit(helmet, {
      isEquipped: false,
      location: "postmaster",
      state: { ...helm.state, canEquip: false },
    });
    expect(state(items)).toBe("postmaster");
  });

  it("flags gear this Guardian cannot equip", () => {
    const helm = SAMPLE.items.find((i) => i.id === helmet)!;
    const items = edit(helmet, {
      isEquipped: false,
      location: "vault",
      state: { ...helm.state, canEquip: false },
    });
    expect(state(items)).toBe("unusable");
  });

  it("separates missing gear from missing mods", () => {
    expect(state(SAMPLE.items.filter((i) => i.id !== helmet))).toBe("missing");
    const wrong = {
      ...entry,
      draft: { ...draft, mods: { [helmet]: [{ index: 99, hash: 1 }] } },
    };
    const states = check(undefined, wrong).gear.map((g) => g.state);
    expect(states.filter((s) => s === "mods")).toHaveLength(1);
    expect(states).not.toContain("missing");
  });

  it("accepts a planned mod that is already inserted", () => {
    const helm = SAMPLE.items.find((i) => i.id === helmet)!;
    const socket = helm.sockets.find((s) => s.reusablePlugs.length)!;
    const hash = socket.reusablePlugs.find(
      (p) => p.plugHash !== socket.plugHash,
    )!.plugHash;
    const planned = {
      ...entry,
      draft: { ...draft, mods: { [helmet]: [{ index: socket.index, hash }] } },
    };
    const items = edit(helmet, {
      sockets: helm.sockets.map((s) =>
        s === socket ? { ...s, plugHash: hash } : s,
      ),
    });
    const { gear, active, plan } = check(items, planned);
    expect(gear.every((g) => g.state === "equipped")).toBe(true);
    expect(active.mods).toEqual({});
    expect(plan.mods).toEqual(planned.draft.mods);
  });

  it("names empty slots as incomplete, not equipped", () => {
    const { "Kinetic Weapons": gone, ...selected } = draft.selected;
    expect(gone).toBeTruthy();
    const partial = { ...entry, draft: { ...draft, selected } };
    const { gear } = check(undefined, partial);
    expect(gear.filter((g) => g.state === "empty").map((g) => g.slot)).toEqual([
      "Kinetic Weapons",
    ]);
  });

  it("does not show another item behind a reused id", () => {
    const found = check(edit(helmet, { itemHash: 1 })).gear.find(
      (g) => g.slot === "Helmet",
    )!;
    expect(found).toMatchObject({ state: "identity", item: undefined });
  });

  it("does not blame gear when the Guardian is gone", () => {
    const { gear } = checkBuild(
      entry,
      { items: SAMPLE.items, characters: [] },
      "1",
    );
    expect(new Set(gear.map((g) => g.state))).toEqual(new Set(["found"]));
  });

  it("notices changed definitions, rules and subclass", () => {
    expect(drift(entry, "2", subclass).definitions).toBe(true);
    expect(drift({ ...entry, rules: 2 }, "1", subclass).definitions).toBe(true);
    const night = { ...entry, subclass: "Nightstalker" };
    expect(check(undefined, night)).toMatchObject({
      subclass,
      changed: { definitions: false, subclass: true },
    });
  });

  it("waits for gear that a partial sync left out", () => {
    const without = SAMPLE.items.filter((i) => i.id !== helmet);
    const late = check(without, entry, true);
    expect(late.gear.find((g) => g.slot === "Helmet")!.state).toBe("pending");
    expect(waiting(late.issues)).toBe(true);
    expect(waiting(check(without).issues)).toBe(false);
    expect(waiting(check().issues)).toBe(false);
  });
});

describe("what the user reads about a problem", () => {
  const issue = (
    reason: RestorationIssue["reason"],
    slot = "Helmet",
    name = "Hood",
  ) => ({ reason, slot, name, id: slot });
  it("gives every reason its own sentence", () => {
    const reasons = [
      "pending",
      "missing",
      "identity",
      "ambiguous",
      "guardian",
      "postmaster",
      "unusable",
      "mods",
      "exotic",
    ] as const;
    const said = explain(reasons.map((r) => issue(r)));
    expect(new Set(said).size).toBe(reasons.length);
  });
  it("joins what has the same reason, but not both kinds of Exotic", () => {
    expect(
      explain([
        issue("missing"),
        issue("missing", "Legs", "Boots"),
        issue("exotic"),
        issue("exotic", "Power Weapons", "Launcher"),
      ]),
    ).toEqual([
      "Not in your latest inventory: Hood, Boots.",
      "Only one Exotic armor piece can be equipped. Replace one of: Hood.",
      "Only one Exotic weapon can be equipped. Replace one of: Launcher.",
    ]);
    expect(explain([issue("missing", "Kinetic Weapons", "")])[0]).toContain(
      "Kinetic item",
    );
  });
  it("explains a refused save without saying it twice", () => {
    const ok = {
      ok: true,
      unresolvedSlots: [],
      orphanedPins: false,
      orphanedMods: false,
    };
    const no = { ...ok, ok: false };
    expect(saveBlocks(ok, [])).toEqual([]);
    expect(saveBlocks(no, [])).toHaveLength(1);
    const helm = { ...no, unresolvedSlots: ["Helmet"] };
    expect(saveBlocks(helm, [])).toEqual(["Couldn’t confirm: Helmet."]);
    expect(saveBlocks(helm, [issue("missing")])).toEqual([]);
    expect(saveBlocks({ ...no, orphanedPins: true }, [])[0]).toContain("pins");
  });
  it("removes only pins and mods without gear in the draft", () => {
    const mod = [{ index: 1, hash: 2 }];
    const plan = {
      ...draft,
      pins: [helmet, "gone"],
      mods: { [helmet]: mod, gone: mod },
    };
    expect(prune(plan)).toEqual({
      ...draft,
      pins: [helmet],
      mods: { [helmet]: mod },
    });
  });
});

describe("the copies a draft without a saved build points to", () => {
  const start = remember(newSource(hunter.id, draft), draft, SAMPLE.items);
  it("are known from when they were chosen", () => {
    expect(start.hashes).toEqual(entry.hashes);
    expect(start.names).toEqual(entry.names);
    expect(remember(start, draft, SAMPLE.items)).toBe(start);
  });
  it("do not follow an item that changed behind its id", () => {
    const changed = edit(helmet, { itemHash: 1 });
    expect(remember(start, draft, changed)).toBe(start);
    // An unrelated edit must not vouch for gear that was never identified.
    const unknown = { ...start, hashes: {} };
    expect(remember(unknown, draft, changed, draft)).toBe(unknown);
    // Picking it by hand does.
    expect(
      remember(start, draft, changed, draft, [helmet]).hashes[helmet],
    ).toBe(1);
  });
});
