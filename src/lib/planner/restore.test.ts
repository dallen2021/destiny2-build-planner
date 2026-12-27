import { describe, it, expect } from "vitest";
import { game } from "./gear";
import { loadLibrary, restore, sameDraft, snapshot } from "./library";
import {
  adjustment,
  baseDraft,
  selectedOption,
  totals,
  type Item,
} from "./model";
import { SAMPLE } from "./sample";
import { solve } from "./search";

const hunter = SAMPLE.characters[0];
const gear = SAMPLE.items.filter(
  (i) => i.characterId === hunter.id && i.isEquipped,
);
const helmet = gear.find((i) => i.itemHash === 3960926756)!;
const minor = { index: 0, hash: 2532323436 };
function saved() {
  const draft = baseDraft(gear, hunter, true);
  draft.mods[helmet.id] = [minor];
  draft.pins = [helmet.id];
  return snapshot("build", draft, gear, hunter.id, game.version);
}
function replace(item: Item) {
  return gear.map((i) => (i.id === item.id ? item : i));
}

describe("Copy-aware build restoration", () => {
  it.each(SAMPLE.characters)(
    "round-trips the top three $className plans including the weapon roll",
    (hero) => {
      const items = SAMPLE.items;
      const equipped = items.filter(
        (i) => i.isEquipped && i.characterId === hero.id,
      );
      const offset = adjustment(hero, equipped);
      const draft = baseDraft(items, hero, true);
      draft.allowMods = true;
      const gun = items.find((i) => i.itemHash === 2171478765)!;
      const trait = gun.sockets.find((s) => s.name === "Firefly")!;
      const roll = [
        { index: trait.index, hash: trait.reusablePlugs[0].plugHash },
      ];
      draft.selected[gun.slotName] = gun.id;
      draft.mods[gun.id] = roll;
      const result = solve({
        items,
        draft,
        cls: hero.classType,
        offset,
        character: hero.id,
        excluded: [],
      });
      expect(result.complete).toBe(true);
      expect(result.matches).toHaveLength(3);
      for (const match of result.matches) {
        const armor = items.filter((item) => match.ids.includes(item.id));
        const plan = structuredClone(draft);
        for (const item of armor) plan.selected[item.slotName] = item.id;
        Object.assign(plan.mods, match.mods);
        plan.pins = [armor[0].id];
        const selected = items.filter(
          (item) => plan.selected[item.slotName] === item.id,
        );
        expect(selected).toHaveLength(8);
        const record = snapshot("saved", plan, selected, hero.id, game.version);
        const [loaded] = loadLibrary(JSON.stringify([record]));
        const restored = restore(loaded, items);
        expect(restored.missing).toEqual([]);
        expect(restored.draft).toEqual(plan);
        expect(totals(selected, restored.draft, offset)).toEqual(match.stats);
        expect(
          armor.reduce(
            (n, i) => n + selectedOption(i, restored.draft.mods[i.id])!.free!,
            0,
          ),
        ).toBe(match.energy);
      }
    },
  );
  it("recognizes an installed armor change without double-counting or losing a pin", () => {
    const entry = saved();
    const original = structuredClone(entry);
    const worn = structuredClone(helmet);
    const socket = worn.sockets[0];
    Object.assign(
      socket,
      socket.reusablePlugs.find((p) => p.plugHash === minor.hash),
    );
    socket.reusablePlugs = [];
    worn.stats.find((s) => s.name === "Health")!.value += 5;
    worn.inspector!.energy!.used += 1;
    const after = replace(worn);
    const { draft, missing } = restore(entry, after);
    expect(missing).toEqual([]);
    expect(draft.pins).toEqual([helmet.id]);
    expect(draft.mods[helmet.id]).toBeUndefined();
    expect(selectedOption(worn, draft.mods[helmet.id])?.free).toBe(0);
    const zero = Array(6).fill(0);
    expect(totals(after, draft, zero)).toEqual(totals(gear, entry.draft, zero));
    expect(entry).toEqual(original);
  });

  it("retains a pending weapon perk after another saved perk was installed", () => {
    const gun = structuredClone(
      SAMPLE.items.find((i) => i.itemHash === 2171478765)!,
    );
    const draft = baseDraft(gear, hunter);
    const [first, second] = gun.sockets.filter((s) => s.reusablePlugs.length);
    const mods = [first, second].map((s) => ({
      index: s.index,
      hash: s.reusablePlugs[0].plugHash,
    }));
    draft.selected[gun.slotName] = gun.id;
    draft.mods[gun.id] = mods;
    const entry = snapshot(
      "roll",
      draft,
      [...gear, gun],
      hunter.id,
      game.version,
    );
    Object.assign(first, first.reusablePlugs[0]);
    first.reusablePlugs = [];
    const { draft: loaded, missing } = restore(entry, [...gear, gun]);
    expect(missing).toEqual([]);
    expect(loaded.mods[gun.id]).toEqual([mods[1]]);
    first.isEnabled = false;
    expect(restore(entry, [...gear, gun]).missing).toEqual([gun.name]);
  });

  it("withholds moved, ambiguous, unusable or changed gear without substituting copies", () => {
    const entry = saved();
    const spare = { ...helmet, id: "other", itemInstanceId: "other" };
    const unavailable: Item[][] = [
      replace({ ...helmet, location: "postmaster", isEquipped: false }),
      replace({ ...helmet, itemHash: 1 }),
      replace({ ...helmet, itemInstanceId: "other" }),
      replace({ ...helmet, isEquipped: false, classType: 2 }),
      replace({
        ...helmet,
        isEquipped: false,
        state: { ...helmet.state, canEquip: false },
      }),
      replace({ ...helmet, sockets: [] }),
      [...gear, helmet],
    ];
    for (const items of unavailable) {
      const { draft, missing } = restore(entry, [...items, spare]);
      expect(missing).toEqual([helmet.name]);
      expect(draft.selected.Helmet).toBeUndefined();
      expect(draft.mods[helmet.id]).toBeUndefined();
      expect(draft.pins).toEqual([]);
    }
    expect(entry.draft.selected.Helmet).toBe(helmet.id);
  });

  it("allows an Exotic of each kind and never picks a winner between conflicting armor pieces", () => {
    const entry = saved();
    expect(restore(entry, gear).missing).toEqual([]);
    const legs = gear.find((i) => i.slotName === "Legs")!;
    const { draft, missing } = restore(
      entry,
      replace({ ...legs, rarity: "Exotic" }),
    );
    expect(missing.sort()).toEqual([helmet.name, legs.name].sort());
    expect(draft.selected["Kinetic Weapons"]).toBe(
      entry.draft.selected["Kinetic Weapons"],
    );
    expect(draft.pins).toEqual([]);
  });

  it("separates edits on both sides of a save and preserves stored metadata", () => {
    const draft = baseDraft(gear, hunter, true);
    const entry = snapshot("sample", draft, gear, hunter.id, game.version);
    const raw = JSON.stringify([{ ...entry, untouched: "legacy" }]);
    draft.targets[1] = 1;
    expect(entry.draft.targets[1]).not.toBe(1);
    const entries = loadLibrary(raw);
    const next = restore(entries[0], gear);
    next.draft.targets[0] = 42;
    next.draft.sets["AION Renewal"] = 2;
    next.draft.excluded.push(helmet.id);
    expect(entries).toEqual(JSON.parse(raw));
  });
  it("compares independent edits as a set while retaining target order", () => {
    const a = saved().draft;
    a.excluded = ["one", "two"];
    a.mods.gun = [
      { index: 2, hash: 2 },
      { index: 1, hash: 1 },
    ];
    const b = structuredClone(a);
    b.excluded.reverse();
    b.mods.gun.reverse();
    b.ranking = "stat";
    b.sets["AION Renewal"] = 0;
    expect(sameDraft(a, b)).toBe(true);
    expect(b.mods.gun[0].index).toBe(1);
    b.targets.reverse();
    expect(sameDraft(a, b)).toBe(false);
  });
});
