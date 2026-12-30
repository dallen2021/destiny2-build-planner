import { describe, expect, it } from "vitest";
import {
  checkBuildSave,
  reconcileBuild,
  snapshot,
  type Inventory,
} from "./library";
import {
  applyItem,
  baseDraft,
  type Draft,
  type Item,
  type LibraryEntry,
} from "./model";
import { SAMPLE } from "./sample";

const hero = SAMPLE.characters[0];
const inventory: Inventory = SAMPLE;
const draft = baseDraft(inventory.items, hero, true);
const worn = inventory.items.filter((i) => draft.selected[i.slotName] === i.id);
const helmet = worn.find((i) => i.slotName === "Helmet")!;
const spare = inventory.items.find((i) => i.name === "Wormhusk Crown")!;
const saved = snapshot("one", draft, worn, hero.id, SAMPLE.manifestVersion);
const replacement = applyItem(draft, spare);

function withChange(item: Item, change: Partial<Item>): Inventory {
  return {
    ...inventory,
    items: inventory.items.map((i) =>
      i.id === item.id ? { ...i, ...change } : i,
    ),
  };
}

function remember(entry: LibraryEntry, item: Item) {
  return {
    ...entry,
    hashes: { ...entry.hashes, [item.id]: item.itemHash },
    names: { ...entry.names, [item.id]: item.name },
  };
}

describe("UI restoration contract", () => {
  it("retains the original slot identity and verifies the first-seen hash of a replacement", () => {
    const source = remember(saved, spare);
    const allowed = reconcileBuild(source, inventory, replacement);
    expect(allowed.issues).toEqual([]);
    expect(allowed.active.selected.Helmet).toBe(spare.id);
    const drift = withChange(spare, { itemHash: helmet.itemHash });
    const report = reconcileBuild(source, drift, allowed.plan);
    expect(report.issues).toEqual([
      { slot: "Helmet", id: spare.id, name: spare.name, reason: "identity" },
    ]);
    expect(report.gear.some((i) => i.slotName === "Helmet")).toBe(false);
    expect(report.plan).toEqual(replacement);
    expect(checkBuildSave(report.plan, report.gear, hero.id).ok).toBe(false);
    expect(reconcileBuild(source, inventory, report.plan)).toEqual(allowed);
    expect(saved.hashes[spare.id]).toBeUndefined();
  });

  it("accepts a synthetic source with blank metadata but requires the hashes of its original choices", () => {
    const temp = { ...saved, id: "", version: "", saved: "" };
    expect(reconcileBuild(temp, inventory).issues).toEqual([]);
    const broken = structuredClone(temp);
    delete broken.hashes[helmet.id];
    expect(reconcileBuild(broken, inventory).issues).toMatchObject([
      { reason: "identity", slot: "Helmet" },
    ]);
    expect(reconcileBuild(broken, inventory, replacement).issues).toEqual([]);
    const absent = {
      ...inventory,
      items: inventory.items.filter((i) => i.id !== spare.id),
      partial: true,
    };
    expect(reconcileBuild(temp, absent, replacement).issues).toMatchObject([
      { reason: "pending", slot: "Helmet" },
    ]);
    const wrong = { ...temp, hashes: { ...temp.hashes, [spare.id]: 0 } };
    expect(reconcileBuild(wrong, inventory, replacement).issues).toMatchObject([
      { reason: "identity", slot: "Helmet" },
    ]);
  });

  it("returns one reason for each affected selection in priority order", () => {
    const withoutHero = {
      ...inventory,
      characters: [],
      items: inventory.items.filter((i) => i.id !== helmet.id),
    };
    const report = reconcileBuild(saved, withoutHero);
    expect(report.issues).toHaveLength(8);
    expect(new Set(report.issues.map((i) => i.slot)).size).toBe(8);
    expect(report.issues.filter((i) => i.reason === "guardian")).toHaveLength(
      7,
    );
    expect(report.issues.find((i) => i.slot === "Helmet")?.reason).toBe(
      "missing",
    );
    const legs = worn.find((i) => i.slotName === "Legs")!;
    const conflict = reconcileBuild(
      saved,
      withChange(legs, { rarity: "Exotic" }),
    );
    expect(conflict.issues.map((i) => i.slot).sort()).toEqual([
      "Helmet",
      "Legs",
    ]);
    expect(conflict.issues.every((i) => i.reason === "exotic")).toBe(true);
    expect(
      conflict.gear.some((i) => i.id === helmet.id || i.id === legs.id),
    ).toBe(false);
    expect(conflict.plan).toEqual(draft);
  });

  it("distinguishes orphaned choices from unresolved selected gear", () => {
    const pinned: Draft = {
      ...draft,
      pins: [helmet.id],
      mods: { [helmet.id]: [{ index: 0, hash: 2532323436 }] },
    };
    const partial = worn.filter((i) => i !== helmet);
    expect(checkBuildSave(pinned, partial, hero.id, saved)).toEqual({
      ok: false,
      unresolvedSlots: ["Helmet"],
      orphanedMods: false,
      orphanedPins: false,
    });
    const orphaned = { ...pinned, selected: replacement.selected };
    expect(
      checkBuildSave(orphaned, [...partial, spare], hero.id, saved),
    ).toEqual({
      ok: false,
      unresolvedSlots: [],
      orphanedMods: true,
      orphanedPins: true,
    });
  });

  it("restores a vaulted weapon without a wearer verdict and rejects blocked or bound copies", () => {
    const gun = worn.find((i) => i.kind === "weapon")!;
    const state = {
      ...gun.state,
      canEquip: false,
      canTransfer: true,
      transferStatus: 0,
      cannotEquipReason: 16,
      isWrapper: false,
    };
    const vault = {
      location: "vault" as const,
      characterId: null,
      isEquipped: false,
      state,
    };
    const pinned = { ...draft, pins: [gun.id] };
    const report = reconcileBuild(saved, withChange(gun, vault), pinned);
    expect(report.issues).toEqual([]);
    expect(report.active.pins).toContain(gun.id);
    expect(report.gear.find((i) => i.id === gun.id)?.state.canEquip).toBe(
      false,
    );
    expect(checkBuildSave(report.plan, report.gear, hero.id, saved).ok).toBe(
      true,
    );
    for (const patch of [
      { ...vault, state: { ...state, cannotEquipReason: 16 + 4 } },
      { ...vault, state: { ...state, isWrapper: true } },
      { ...vault, state: { ...state, canTransfer: false, transferStatus: 2 } },
      { ...vault, state: { ...state, notEquippable: true as const } },
      {
        ...vault,
        location: "carried" as const,
        characterId: "another",
        state: {
          ...state,
          canEquip: true,
          canTransfer: false,
          transferStatus: 2,
        },
      },
    ]) {
      expect(
        reconcileBuild(saved, withChange(gun, patch), pinned).issues,
      ).toMatchObject([{ id: gun.id, reason: "unusable" }]);
    }
  });

  it("can restore, pin and resave a Vault helmet without a current equip verdict", () => {
    const vault = withChange(helmet, {
      location: "vault",
      characterId: null,
      isEquipped: false,
      state: { ...helmet.state, canEquip: false, cannotEquipReason: 0 },
    });
    const pinned = { ...draft, pins: [helmet.id] };
    const report = reconcileBuild(saved, vault, pinned);
    expect(report.issues).toEqual([]);
    expect(report.active.pins).toEqual([helmet.id]);
    expect(checkBuildSave(report.plan, report.gear, hero.id, saved).ok).toBe(
      true,
    );
    const copy = snapshot(
      "copy",
      pinned,
      report.gear,
      hero.id,
      SAMPLE.manifestVersion,
    );
    expect(reconcileBuild(copy, vault).active).toEqual(pinned);
    expect(report.gear.find((i) => i.id === helmet.id)?.state.canEquip).toBe(
      false,
    );
  });

  it("keeps blocked gear in the plan and rejects writes even when the user makes a copy", () => {
    for (const patch of [
      { location: "postmaster" as const, isEquipped: false },
      {
        isEquipped: false,
        location: "vault" as const,
        state: { ...helmet.state, canEquip: false },
      },
    ]) {
      const report = reconcileBuild(saved, withChange(helmet, patch));
      expect(report.issues[0].reason).toBe(
        patch.location === "postmaster" ? "postmaster" : "unusable",
      );
      expect(report.plan).toEqual(draft);
      for (const previous of [saved, undefined])
        expect(
          checkBuildSave(report.plan, report.gear, hero.id, previous).ok,
        ).toBe(false);
    }
  });

  it("is stable on its own translated plan, including while a sample is absent", () => {
    const source = structuredClone(saved);
    source.draft.mods[helmet.id] = [{ index: 0, hash: 1025 }];
    const partial = {
      ...inventory,
      partial: true,
      items: inventory.items.filter((i) => i.id !== helmet.id),
    };
    const opened = reconcileBuild(source, partial);
    expect(opened.plan.mods[helmet.id]).toEqual([
      { index: 0, hash: 2532323436 },
    ]);
    expect(reconcileBuild(source, partial, opened.plan)).toEqual(opened);
    const back = reconcileBuild(source, inventory, opened.plan);
    expect(back.issues).toEqual([]);
    expect(reconcileBuild(source, inventory, back.plan)).toEqual(back);
    expect(source.draft.mods[helmet.id][0].hash).toBe(1025);
    expect(checkBuildSave(back.plan, back.gear, hero.id, source).ok).toBe(true);
    const copy = snapshot(
      "copy",
      back.plan,
      back.gear,
      hero.id,
      SAMPLE.manifestVersion,
    );
    expect(copy.draft).toEqual(back.plan);
    expect(reconcileBuild(copy, inventory).plan).toEqual(back.plan);
  });
});
