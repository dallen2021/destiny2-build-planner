import { describe, expect, it } from "vitest";
import { snapshot } from "@/lib/planner/library";
import { baseDraft, type Item } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { activeSubclass, checkBuild, drift } from "./build-check";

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
const state = (items: Item[], slot = "Helmet") =>
  checkBuild(entry, items, hunter, "1").gear.find((g) => g.slot === slot)!
    .state;

describe("saved build check", () => {
  it("accepts gear that is equipped, carried or somewhere else", () => {
    const { gear, changed } = checkBuild(entry, SAMPLE.items, hunter, "1");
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
    expect(state(items)).toBe("unusable");
    expect(checkBuild(entry, items, hunter, "1").named("missing")).toEqual([]);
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
    const { named } = checkBuild(wrong, SAMPLE.items, hunter, "1");
    expect(named("mods")).toHaveLength(1);
    expect(named("missing")).toEqual([]);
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
    const { gear, draft: opened } = checkBuild(planned, items, hunter, "1");
    expect(gear.every((g) => g.state === "equipped")).toBe(true);
    expect(opened.selected.Helmet).toBe(helmet);
  });

  it("names empty slots as incomplete, not equipped", () => {
    const { "Kinetic Weapons": gone, ...selected } = draft.selected;
    expect(gone).toBeTruthy();
    const partial = { ...entry, draft: { ...draft, selected } };
    const { gear } = checkBuild(partial, SAMPLE.items, hunter, "1");
    expect(gear.filter((g) => g.state === "empty").map((g) => g.slot)).toEqual([
      "Kinetic Weapons",
    ]);
  });

  it("treats a reused id with another item behind it as missing", () => {
    expect(state(edit(helmet, { itemHash: 1 }))).toBe("missing");
  });

  it("does not blame gear when the Guardian is gone", () => {
    const { gear } = checkBuild(entry, SAMPLE.items, undefined, "1");
    expect(new Set(gear.map((g) => g.state))).toEqual(new Set(["found"]));
  });

  it("notices changed definitions, rules and subclass", () => {
    expect(drift(entry, "2", subclass).definitions).toBe(true);
    expect(drift({ ...entry, rules: 2 }, "1", subclass).definitions).toBe(true);
    const night = { ...entry, subclass: "Nightstalker" };
    expect(checkBuild(night, SAMPLE.items, hunter, "1")).toMatchObject({
      subclass,
      changed: { definitions: false, subclass: true },
    });
  });
});
