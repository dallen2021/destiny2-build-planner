// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  checkBuildSave,
  loadLibrary,
  reconcileBuild,
  restore,
  snapshot,
} from "./library";
import {
  applyItem,
  baseDraft,
  totals,
  values,
  type Draft,
  type Item,
} from "./model";
import { SAMPLE } from "./sample";
import { readLocal } from "./storage";

const hunter = SAMPLE.characters[0];
const items = SAMPLE.items;
const initial = baseDraft(items, hunter, true);
const equipped = items.filter((i) => initial.selected[i.slotName] === i.id);
const helmet = equipped.find((i) => i.slotName === "Helmet")!;
const copies = items.filter((i) => i.itemHash === 2171478765);
const gun = copies[0];
const barrel = gun.sockets.find((s) => s.name === "Fluted Barrel")!;
const roll = { index: barrel.index, hash: barrel.reusablePlugs[0].plugHash };
const minor = { index: 0, hash: 2532323436 };
const legacy = "d2bp:builds:v1:0:sample";
const key = legacy.replace(":v1:", ":v2:");

function record(plan: Draft, inventory = items, id = "original") {
  return snapshot(
    id,
    plan,
    inventory.filter((i) => plan.selected[i.slotName] === i.id),
    hunter.id,
    SAMPLE.manifestVersion,
    "Gunslinger",
  );
}

function savedRoll() {
  const plan = applyItem(initial, gun);
  plan.pins = [helmet.id];
  plan.mods[helmet.id] = [minor];
  plan.mods[gun.id] = [roll];
  return record(plan);
}

function without(...absent: Item[]) {
  return items.filter((i) => !absent.includes(i));
}

afterEach(() => localStorage.clear());

describe("Opening a build before inventory finishes syncing", () => {
  it.each(equipped)(
    "retains the exact $slotName reference through a retry without overwriting the library",
    (item) => {
      const original = record(initial);
      const raw = JSON.stringify([original]);
      localStorage.setItem(key, raw);
      const store = readLocal(localStorage, legacy);
      const partial = without(item);
      const { draft, missing } = restore(
        loadLibrary(store.initial)[0],
        partial,
      );
      expect(missing).toEqual([item.name]);
      expect(draft.selected[item.slotName]).toBe(item.id);
      draft.name = "Retry";
      for (const id of ["original", "new"]) {
        const updating = id === original.id;
        expect(
          checkBuildSave(
            draft,
            partial,
            hunter.id,
            updating ? original : undefined,
          ).unresolvedSlots,
        ).toEqual([item.slotName]);
        const next = record(draft, partial, id);
        expect(() => store.save(updating ? [next] : [next, original])).toThrow(
          item.slotName,
        );
        expect(localStorage.getItem(key)).toBe(raw);
      }
      const recovered = record(draft, items, "new");
      store.save([recovered, original]);
      const [copy, prior] = loadLibrary(localStorage.getItem(key));
      expect(prior).toEqual(original);
      expect(copy.hashes[item.id]).toBe(item.itemHash);
      expect(copy.names[item.id]).toBe(item.name);
      expect(restore(copy, items)).toEqual({
        draft: { ...initial, name: "Retry" },
        missing: [],
      });
    },
  );

  it("keeps the absent Fatebringer roll and pinned helmet without using a spare", () => {
    const entry = savedRoll();
    const raw = JSON.stringify(entry);
    const partial = without(gun, helmet);
    expect(partial.some((i) => i.itemHash === gun.itemHash)).toBe(true);
    const { draft, missing } = restore(entry, partial);
    expect(missing).toEqual(expect.arrayContaining([helmet.name, gun.name]));
    expect(draft.selected[gun.slotName]).toBe(gun.id);
    expect(draft.mods[gun.id]).toEqual([roll]);
    expect(draft.mods[helmet.id]).toEqual([minor]);
    expect(draft.pins).toEqual([helmet.id]);
    expect(checkBuildSave(draft, items, hunter.id, entry).ok).toBe(true);
    expect(restore(record(draft), items).draft).toEqual(entry.draft);
    draft.mods[gun.id][0].hash = 1;
    draft.pins.length = 0;
    expect(JSON.stringify(entry)).toBe(raw);
  });
});

describe("Reconciling the editable plan with the latest inventory", () => {
  it("keeps the plan separate from the stat and optimizer inputs through staggered syncs", () => {
    const entry = savedRoll();
    const original = structuredClone(entry);
    const incomplete = without(helmet, gun);
    const first = reconcileBuild(entry, {
      ...SAMPLE,
      items: incomplete,
      partial: true,
    });
    expect(first.emptySlots).toEqual([]);
    expect(first.issues.map((i) => [i.slot, i.reason])).toEqual(
      expect.arrayContaining([
        ["Helmet", "pending"],
        ["Kinetic Weapons", "pending"],
      ]),
    );
    expect(first.plan).toEqual(entry.draft);
    expect(first.active.selected.Helmet).toBeUndefined();
    expect(first.active.selected[gun.slotName]).toBeUndefined();
    expect(first.active.mods).toEqual({});
    expect(first.active.pins).toEqual([]);
    const pieces = incomplete.filter(
      (i) => first.active.selected[i.slotName] === i.id,
    );
    expect(pieces).toHaveLength(6);
    const zero = [0, 0, 0, 0, 0, 0];
    const completeTotals = totals(equipped, entry.draft, zero);
    const remaining = totals(pieces, first.active, zero);
    expect(completeTotals.map((n, i) => n - remaining[i])).toEqual(
      values(helmet).map((n, i) => (i === 1 ? n + 5 : n)),
    );

    first.plan.name = "Waiting for sync";
    first.plan.targets[2] = 122;
    first.plan.excluded.push(copies[1].id);
    const second = reconcileBuild(
      entry,
      { ...SAMPLE, items: without(gun), manifestMissingDefinitionCount: 1 },
      first.plan,
    );
    expect(second.issues).toEqual([
      { reason: "pending", name: gun.name, slot: gun.slotName, id: gun.id },
    ]);
    expect(second.active.mods[helmet.id]).toEqual([minor]);
    expect(second.active.pins).toEqual([helmet.id]);
    const last = reconcileBuild(entry, SAMPLE, second.plan);
    expect(last.issues).toEqual([]);
    expect(last.active).toEqual(first.plan);
    expect(last.plan).toEqual(first.plan);
    last.active.targets[2] = 0;
    last.active.mods[gun.id][0].hash = 0;
    expect(last.plan.targets[2]).toBe(122);
    expect(last.plan.mods[gun.id]).toEqual([roll]);
    expect(entry).toEqual(original);
  });

  it("distinguishes deliberately empty slots from missing copies even on a full sync", () => {
    const entry = savedRoll();
    delete entry.draft.selected["Power Weapons"];
    const report = reconcileBuild(entry, { ...SAMPLE, items: without(gun) });
    expect(report.issues.map((i) => i.reason)).toEqual(["missing"]);
    expect(report.emptySlots).toEqual(["Power Weapons"]);
    expect(report.plan.selected[gun.slotName]).toBe(gun.id);
    expect(report.active.selected[gun.slotName]).toBeUndefined();
    expect(report.active.selected["Power Weapons"]).toBeUndefined();
  });

  it("never reverts an explicit replacement when the old copy comes back", () => {
    const entry = savedRoll();
    const partial = { ...SAMPLE, items: without(gun), partial: true };
    const { plan } = reconcileBuild(entry, partial);
    const replacement = applyItem(plan, copies[1]);
    expect(
      checkBuildSave(replacement, partial.items, hunter.id, entry).ok,
    ).toBe(true);
    const refreshed = reconcileBuild(entry, SAMPLE, replacement);
    expect(refreshed.issues).toEqual([]);
    expect(refreshed.active.selected[gun.slotName]).toBe(copies[1].id);
    expect(refreshed.plan.mods[gun.id]).toBeUndefined();
    expect(entry.draft.mods[gun.id]).toEqual([roll]);
  });

  it("does not save a conflicting return as a new copy or overwrite a newer edit", () => {
    const entry = savedRoll();
    const original = JSON.stringify([entry]);
    localStorage.setItem(key, original);
    const store = readLocal(localStorage, legacy);
    const opening = reconcileBuild(entry, {
      items: without(gun),
      partial: true,
    });
    const wrong = items.map((i) => (i === gun ? { ...gun, itemHash: 1 } : i));
    const retry = reconcileBuild(entry, { items: wrong }, opening.plan);
    expect(retry.issues.map((i) => i.reason)).toEqual(["identity"]);
    expect(retry.gear.some((i) => i.id === gun.id)).toBe(false);
    expect(checkBuildSave(retry.plan, retry.gear, hunter.id).ok).toBe(false);
    expect(() =>
      store.save([record(retry.plan, retry.gear, "copy"), entry]),
    ).toThrow(gun.slotName);
    expect(localStorage.getItem(key)).toBe(original);

    const newer = structuredClone(entry);
    newer.draft.name = "Other tab";
    readLocal(localStorage, legacy).save([newer]);
    const resolved = reconcileBuild(entry, SAMPLE, retry.plan);
    const copy = record(resolved.plan, resolved.gear, "copy");
    expect(copy.hashes[gun.id]).toBe(gun.itemHash);
    expect(() => store.save([copy, entry])).toThrow(/Local data changed/);
    expect(loadLibrary(localStorage.getItem(key))).toEqual([newer]);
  });

  it("waits for missing component data on a partial sync, even if the instance is listed", () => {
    const entry = savedRoll();
    const incomplete = items.map((i) =>
      i === gun
        ? { ...gun, sockets: [] }
        : i === helmet
          ? { ...helmet, stats: [] }
          : i,
    );
    const waiting = reconcileBuild(entry, {
      ...SAMPLE,
      items: incomplete,
      partial: true,
    });
    expect(waiting.issues.map((i) => i.reason)).toEqual(["pending", "pending"]);
    expect(waiting.gear).toHaveLength(6);
    expect(waiting.plan).toEqual(entry.draft);
    expect(checkBuildSave(waiting.plan, waiting.gear, hunter.id).ok).toBe(
      false,
    );
    const full = reconcileBuild(
      entry,
      { ...SAMPLE, items: incomplete },
      waiting.plan,
    );
    expect(full.issues.map((i) => i.reason).sort()).toEqual([
      "mods",
      "unusable",
    ]);
    expect(reconcileBuild(entry, SAMPLE, full.plan).active).toEqual(
      entry.draft,
    );
  });

  it("does not trust repeated slots or a saved copy with no definition during a retry", () => {
    const entry = savedRoll();
    entry.draft.selected.Legs = helmet.id;
    delete entry.hashes[gun.id];
    const partial = reconcileBuild(entry, {
      items: without(helmet, gun),
      partial: true,
    });
    const complete = reconcileBuild(entry, SAMPLE, partial.plan);
    for (const report of [partial, complete]) {
      expect(report.issues.map((i) => i.reason).sort()).toEqual([
        "ambiguous",
        "ambiguous",
        "identity",
      ]);
      expect(report.gear).toHaveLength(5);
      expect(report.active.pins).toEqual([]);
      expect(report.active.mods).toEqual({});
      expect(report.plan).toEqual(entry.draft);
    }
  });

  it("keeps an installed perk in the plan and rechecks it if removed or disabled", () => {
    const entry = savedRoll();
    const fitted = structuredClone(gun);
    const slot = fitted.sockets.find((s) => s.index === roll.index)!;
    Object.assign(
      slot,
      slot.reusablePlugs.find((p) => p.plugHash === roll.hash),
    );
    slot.reusablePlugs = [];
    const inventory = { ...SAMPLE, items: [...without(gun), fitted] };
    const loaded = reconcileBuild(entry, inventory);
    expect(loaded.active.mods[gun.id]).toBeUndefined();
    expect(loaded.plan.mods[gun.id]).toEqual([roll]);
    expect(loaded.issues).toEqual([]);
    for (const field of ["isEnabled", "isVisible"] as const) {
      slot[field] = false;
      const blocked = reconcileBuild(entry, inventory, loaded.plan);
      expect(blocked.issues.map((i) => i.reason)).toEqual(["mods"]);
      expect(blocked.active.selected[gun.slotName]).toBeUndefined();
      expect(blocked.plan.mods[gun.id]).toEqual([roll]);
      slot[field] = true;
    }
    const removed = reconcileBuild(entry, SAMPLE, loaded.plan);
    expect(removed.active.mods[gun.id]).toEqual([roll]);
    expect(removed.issues).toEqual([]);
  });

  it("distinguishes a bad identity, conflicting sightings, gear restrictions and unavailable mods", () => {
    const entry = savedRoll();
    const start = reconcileBuild(entry, {
      items: without(helmet),
      partial: true,
    });
    const cases: [Partial<Item>[], string][] = [
      [[{ itemHash: 1 }], "identity"],
      [[{ itemInstanceId: "unrelated" }], "identity"],
      [[{ slotName: "Legs" }], "identity"],
      [[{}, {}], "ambiguous"],
      [[{ isEquipped: false, location: "postmaster" }], "postmaster"],
      [
        [{ isEquipped: false, state: { ...helmet.state, canEquip: false } }],
        "unusable",
      ],
      [[{ isEquipped: false, classType: 2 }], "unusable"],
      [[{ sockets: [] }], "mods"],
    ];
    for (const [changes, reason] of cases) {
      const inventory = {
        ...SAMPLE,
        items: [
          ...without(helmet),
          ...changes.map((patch) => ({ ...helmet, ...patch })),
        ],
      };
      const result = reconcileBuild(entry, inventory, start.plan);
      expect(result.issues.map((i) => i.reason)).toEqual([reason]);
      expect(result.active.selected.Helmet).toBeUndefined();
      expect(result.active.pins).toEqual([]);
      expect(result.active.mods[helmet.id]).toBeUndefined();
      expect(result.plan).toEqual(entry.draft);
      expect(
        checkBuildSave(result.plan, inventory.items, hunter.id, entry).ok,
      ).toBe(false);
      expect(reconcileBuild(entry, SAMPLE, result.plan).active).toEqual(
        entry.draft,
      );
    }
  });

  it("withholds gear for an absent Guardian and conflicting Exotics without discarding the original choices", () => {
    const entry = savedRoll();
    const absent = reconcileBuild(entry, {
      ...SAMPLE,
      characters: SAMPLE.characters.slice(1),
      partial: true,
    });
    expect(absent.active.selected).toEqual({});
    expect(absent.issues).toHaveLength(8);
    expect(absent.issues.every((i) => i.reason === "guardian")).toBe(true);
    const changed = items.map((i) =>
      i.id === entry.draft.selected.Legs ? { ...i, rarity: "Exotic" } : i,
    );
    const conflict = reconcileBuild(entry, { items: changed }, absent.plan);
    expect(conflict.issues.map((i) => i.reason)).toEqual(["exotic", "exotic"]);
    expect(conflict.active.selected.Helmet).toBeUndefined();
    expect(conflict.active.selected.Legs).toBeUndefined();
    expect(conflict.plan).toEqual(entry.draft);
  });
});
