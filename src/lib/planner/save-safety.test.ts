// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { loadLibrary, restore, snapshot, checkBuildSave } from "./library";
import { baseDraft, type Item, type LibraryEntry } from "./model";
import { search } from "./search";
import { SAMPLE } from "./sample";
import { readLocal } from "./storage";

const hero = SAMPLE.characters[0];
const draft = baseDraft(SAMPLE.items, hero, true);
const gear = SAMPLE.items.filter((i) => draft.selected[i.slotName] === i.id);
const ace = gear.find((i) => i.itemHash === 347366834)!;
const legacy = "d2bp:builds:v1:0:sample";
const key = legacy.replace(":v1:", ":v2:");

function build(items = gear, plan = draft, id = "original") {
  return snapshot(
    id,
    plan,
    items,
    hero.id,
    SAMPLE.manifestVersion,
    "Gunslinger",
  );
}

// Follow the planner's submit path, including the round trip before writing.
function save(store: ReturnType<typeof readLocal>, ...entries: LibraryEntry[]) {
  store.save(loadLibrary(JSON.stringify(entries)));
}
afterEach(() => localStorage.clear());

describe("Saved build write safety", () => {
  it.each([key, legacy])(
    "keeps the last complete build in %s when a partial refresh omits Ace of Spades",
    (source) => {
      const original = build();
      const raw = JSON.stringify([original]);
      localStorage.setItem(source, raw);
      const store = readLocal(localStorage, legacy);
      const { draft: editing } = restore(
        loadLibrary(store.initial)[0],
        SAMPLE.items,
      );
      editing.name = "My local edits";
      const partial = gear.filter((item) => item.id !== ace.id);
      expect(
        checkBuildSave(editing, partial, hero.id, original).unresolvedSlots,
      ).toEqual([ace.slotName]);
      expect(() => save(store, build(partial, editing))).toThrow(
        /Kinetic Weapons/,
      );
      expect(localStorage.getItem(source)).toBe(raw);
      if (source === legacy) expect(localStorage.getItem(key)).toBeNull();
      expect(
        restore(loadLibrary(readLocal(localStorage, legacy).initial)[0], gear)
          .missing,
      ).toEqual([]);

      // A complete refresh can be retried on the same handle without reloading.
      expect(
        checkBuildSave(editing, gear, hero.id, original).unresolvedSlots,
      ).toEqual([]);
      save(store, build(gear, editing));
      const [recovered] = loadLibrary(localStorage.getItem(key));
      expect(recovered.draft.name).toBe("My local edits");
      expect(recovered.names[ace.id]).toBe(ace.name);
      expect(recovered.hashes[ace.id]).toBe(ace.itemHash);
      if (source === legacy) expect(localStorage.getItem(legacy)).toBe(raw);
    },
  );

  it.each(gear)(
    "refuses a new build missing the exact $slotName instance",
    (item) => {
      const store = readLocal(localStorage, legacy);
      const spare = { ...item, id: "spare", itemInstanceId: "spare" };
      const items = gear.map((i) => (i === item ? spare : i));
      expect(() => save(store, build(items))).toThrow(item.slotName);
      expect(localStorage.getItem(key)).toBeNull();
    },
  );

  it("refuses a lost slot or a redefined instance on update, even when the new record alone looks complete", () => {
    const store = readLocal(localStorage, legacy);
    save(store, build());
    const raw = localStorage.getItem(key);
    const without = structuredClone(draft);
    delete without.selected[ace.slotName];
    expect(
      checkBuildSave(without, gear, hero.id, build()).unresolvedSlots,
    ).toEqual([ace.slotName]);
    expect(() => save(store, build(gear, without))).toThrow(/Kinetic Weapons/);
    const changed = gear.map((i) =>
      i === ace ? { ...i, itemHash: 810474118 } : i,
    );
    expect(() => save(store, build(changed))).toThrow(/Kinetic Weapons/);
    expect(localStorage.getItem(key)).toBe(raw);
  });

  it("does not use a different slot, ambiguous copy or unequippable item as proof of ownership", () => {
    const store = readLocal(localStorage, legacy);
    const other = gear.filter((item) => item !== ace);
    const damaged: Item[][] = [
      [ace, ace],
      [{ ...ace, slotName: "Energy Weapons" }],
      [{ ...ace, itemInstanceId: "other" }],
      [{ ...ace, kind: "armor" }],
      [{ ...ace, name: "  " }],
      [{ ...ace, itemHash: 0 }],
      [{ ...ace, location: "postmaster", isEquipped: false }],
      [{ ...ace, isEquipped: false, state: { ...ace.state, canEquip: false } }],
    ];
    for (const sightings of damaged) {
      expect(() => save(store, build([...other, ...sightings]))).toThrow(
        /Kinetic Weapons/,
      );
      expect(localStorage.getItem(key)).toBeNull();
    }
  });
});

describe("Preserving edits and existing libraries", () => {
  it("accepts an intentional replacement and a moved copy with a valid roll", () => {
    const store = readLocal(localStorage, legacy);
    save(store, build());
    const gun = SAMPLE.items.find((i) => i.itemHash === 2171478765)!;
    const socket = gun.sockets.find((s) => s.reusablePlugs.length)!;
    const plan = structuredClone(draft);
    plan.selected[gun.slotName] = gun.id;
    plan.mods[gun.id] = [
      { index: socket.index, hash: socket.reusablePlugs[0].plugHash },
    ];
    const items = [
      ...gear,
      { ...gun, characterId: hero.id, location: "carried" as const },
    ];
    expect(
      checkBuildSave(plan, items, hero.id, build()).unresolvedSlots,
    ).toEqual([]);
    save(store, build(items, plan));
    const [record] = loadLibrary(localStorage.getItem(key));
    expect(record.hashes[gun.id]).toBe(gun.itemHash);
    expect(record.hashes[ace.id]).toBeUndefined();
    expect(restore(record, SAMPLE.items)).toEqual({ draft: plan, missing: [] });
  });

  it("allows an intentionally unfilled weapon slot in a new build", () => {
    const plan = structuredClone(draft);
    delete plan.selected[ace.slotName];
    expect(checkBuildSave(plan, gear, hero.id).unresolvedSlots).toEqual([]);
    const store = readLocal(localStorage, legacy);
    save(store, build(gear, plan, "armor"));
    const [entry] = loadLibrary(localStorage.getItem(key));
    expect(restore(entry, gear)).toEqual({ draft: plan, missing: [] });
  });

  it("rejects stale socket edits, duplicate IDs and changes attached to gear outside the draft", () => {
    const store = readLocal(localStorage, legacy);
    save(store, build());
    const original = localStorage.getItem(key);
    const stale = structuredClone(draft);
    stale.mods[ace.id] = [{ index: 900, hash: 123 }];
    expect(checkBuildSave(stale, gear, hero.id).unresolvedSlots).toEqual([
      ace.slotName,
    ]);
    expect(() => save(store, build(gear, stale))).toThrow(/Kinetic Weapons/);
    const duplicate = structuredClone(draft);
    duplicate.selected.Helmet = ace.id;
    expect(
      checkBuildSave(duplicate, gear, hero.id).unresolvedSlots.sort(),
    ).toEqual(["Helmet", "Kinetic Weapons"]);
    expect(() => save(store, build(gear, duplicate))).toThrow(/unresolved/);
    const other = structuredClone(draft);
    other.pins = ["absent"];
    expect(() => save(store, build(gear, other))).toThrow(/pin/);
    other.pins = [];
    other.mods.absent = [{ index: 0, hash: 350061697 }];
    expect(checkBuildSave(other, gear, hero.id)).toMatchObject({
      ok: false,
      orphanedMods: true,
    });
    expect(() => save(store, build(gear, other))).toThrow(/changes/);
    expect(localStorage.getItem(key)).toBe(original);
  });

  it("requires an explicit unpin before saving a Without result and preserves the previous build", () => {
    const pinned = { ...draft, pins: [draft.selected.Helmet] };
    const original = build(gear, pinned);
    const store = readLocal(localStorage, legacy);
    save(store, original);
    const previous = localStorage.getItem(key);
    const { without } = search({
      items: SAMPLE.items,
      draft: pinned,
      cls: hero.classType,
      character: hero.id,
      offset: [0, 0, 0, 0, 0, 0],
      excluded: [],
      tryId: pinned.selected.Helmet,
    });
    const match = without!.matches[0];
    const plan = structuredClone(pinned);
    plan.mods = match.mods;
    for (const piece of SAMPLE.items.filter((i) => match.ids.includes(i.id)))
      plan.selected[piece.slotName] = piece.id;

    expect(plan.selected.Helmet).not.toBe(pinned.selected.Helmet);
    expect(checkBuildSave(plan, SAMPLE.items, hero.id, original)).toMatchObject(
      {
        ok: false,
        orphanedPins: true,
        unresolvedSlots: [],
      },
    );
    expect(() => save(store, build(SAMPLE.items, plan))).toThrow(/pin/);
    expect(localStorage.getItem(key)).toBe(previous);
    plan.pins = [];
    expect(checkBuildSave(plan, SAMPLE.items, hero.id, original).ok).toBe(true);
    save(store, build(SAMPLE.items, plan));
    const [saved] = loadLibrary(localStorage.getItem(key));
    expect(restore(saved, SAMPLE.items)).toEqual({ draft: plan, missing: [] });
    expect(pinned.pins).toEqual([draft.selected.Helmet]);
  });

  it("does not lock out a library containing an earlier damaged entry", () => {
    const damaged = { ...build(), custom: { keep: true } };
    delete damaged.hashes[ace.id];
    delete damaged.names[ace.id];
    const raw = JSON.stringify([damaged]);
    localStorage.setItem(key, raw);
    const store = readLocal(localStorage, legacy);
    const [older] = loadLibrary(store.initial);
    expect(restore(older, gear).missing).toEqual([ace.slotName]);
    expect(() => save(store, { ...older, saved: "changed" })).toThrow(
      /Kinetic Weapons/,
    );
    expect(localStorage.getItem(key)).toBe(raw);
    const healthy = build(gear, draft, "new");
    save(store, healthy, older);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual([healthy, damaged]);
    save(store, healthy);
    expect(loadLibrary(localStorage.getItem(key))).toEqual([healthy]);
    save(store);
    expect(localStorage.getItem(key)).toBe("[]");
  });

  it("still detects a write from a second tab between a failed save and retry", () => {
    const first = readLocal(localStorage, legacy);
    save(first, build());
    const second = readLocal(localStorage, legacy);
    expect(() => save(first, build([]))).toThrow(/unresolved/);
    save(second, build(gear, { ...draft, name: "Other tab" }));
    expect(() => save(first, build())).toThrow(/Local data changed/);
    expect(loadLibrary(localStorage.getItem(key))[0].draft.name).toBe(
      "Other tab",
    );
  });

  it("validates serialized writes even without the planner, without changing tag storage", () => {
    const store = readLocal(localStorage, legacy);
    const entry = build();
    delete entry.names[ace.id];
    expect(() => store.save([entry])).toThrow(/Kinetic Weapons/);
    expect(() => store.save(undefined)).toThrow();
    expect(localStorage.getItem(key)).toBeNull();
    const tags = readLocal(localStorage, "d2bp:item-tags:v1:0:sample");
    tags.save({ [ace.id]: ["keep"] });
    expect(localStorage.getItem("d2bp:item-tags:v2:0:sample")).toBe(
      JSON.stringify({ [ace.id]: ["keep"] }),
    );
  });
});
