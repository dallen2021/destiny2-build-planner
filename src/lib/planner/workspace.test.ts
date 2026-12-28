// @vitest-environment jsdom
import { afterEach, describe, it, expect } from "vitest";
import { SAMPLE } from "./sample";
import { baseDraft, selectedOption, STATS } from "./model";
import {
  loadLibrary,
  reconcileBuild,
  restore,
  snapshot,
  sameDraft,
} from "./library";
import { readLocal } from "./storage";
import { readTagMap } from "../destiny/tags";
import { protectedLoadoutItems } from "../destiny/inventory";
import { reviewVault } from "../destiny/vault-clean";
import { catalogDetail, catalogSearch } from "./catalog";
import { parseRoll, rollLink } from "./roll-link";
import { armorHashes, order, game, projectWeapon, replaceChoice } from "./gear";

const player = SAMPLE.characters[0];
const equipped = SAMPLE.items.filter(
  (i) => i.isEquipped && i.characterId === player.id,
);
const draft = baseDraft(SAMPLE.items, player, true);
const entry = snapshot("local", draft, equipped, player.id, game.version);
const helmet = equipped.find((i) => i.itemHash === 3960926756)!;
const key = "d2bp:builds:v1:0:sample";
const current = key.replace(":v1:", ":v2:");
afterEach(() => localStorage.clear());
describe("Local library boundary", () => {
  it("opens a v1 library without writing, writes a validated v2 and preserves v1", () => {
    const original = JSON.stringify([{ ...entry, custom: "retained" }]);
    localStorage.setItem(key, original);
    const store = readLocal(localStorage, key);
    const loaded = loadLibrary(store.initial);
    expect(localStorage.getItem(current)).toBeNull();
    expect(restore(loaded[0], SAMPLE.items).missing).toEqual([]);
    expect(sameDraft(draft, loaded[0].draft)).toBe(true);
    store.save(loaded);
    expect(JSON.parse(localStorage.getItem(current)!)[0].custom).toBe(
      "retained",
    );
    expect(localStorage.getItem(key)).toBe(original);
    store.save([]);
    expect(loadLibrary(readLocal(localStorage, key).initial)).toEqual([]);
  });
  it("blocks stale writes after deletion in a second tab", () => {
    localStorage.setItem(current, JSON.stringify([entry]));
    const a = readLocal(localStorage, key),
      b = readLocal(localStorage, key);
    b.save([]);
    expect(() => a.save([entry])).toThrow();
    expect(localStorage.getItem(current)).toBe("[]");
  });
  it("rejects unreadable saves, duplicate IDs and unreadable tag maps", () => {
    expect(() => loadLibrary("bad")).toThrow();
    expect(() => loadLibrary(JSON.stringify([entry, entry]))).toThrow();
    expect(() => readTagMap('{"id":["keep",false]}')).toThrow();
    expect(readTagMap('{"a":["keep","slop"]}')).toEqual({
      a: ["keep", "slop"],
    });
  });
  it("maps old sample mod IDs without mutating saved builds or swapping pieces", () => {
    const mods = { [helmet.id]: [{ index: 0, hash: 1025 }] };
    const old = { ...entry, draft: { ...entry.draft, mods } };
    const res = restore(old, SAMPLE.items);
    expect(res.missing).toEqual([]);
    expect(res.draft.mods[helmet.id][0].hash).toBe(2532323436);
    expect(mods[helmet.id][0].hash).toBe(1025);
    const items = SAMPLE.items.filter((i) => i.id !== helmet.id);
    const missing = restore(old, items);
    expect(missing.missing).toContain(helmet.name);
    expect(missing.draft.selected.Helmet).toBe(helmet.id);
    expect(missing.draft.mods[helmet.id]).toEqual(res.draft.mods[helmet.id]);
    const { active } = reconcileBuild(old, { items, partial: true });
    expect(active.selected.Helmet).toBeUndefined();
    expect(active.mods[helmet.id]).toBeUndefined();
    expect(mods[helmet.id][0].hash).toBe(1025);
  });
});
describe("Stats and sockets", () => {
  it("keeps the v1 solver order while using the verified icons in the display order", () => {
    expect(order.map((i) => STATS[i])).toEqual([
      "Health",
      "Melee",
      "Grenade",
      "Super",
      "Class",
      "Weapons",
    ]);
    for (const i of order) {
      expect(game.stats[armorHashes[i]].name).toBe(STATS[i]);
      expect(game.stats[armorHashes[i]].icon).toContain("/common/");
    }
    expect(game.stats[1240592695].icon).toContain("weapon_upgrade_range");
    expect(helmet.statTotal).toBe(89);
    expect(
      selectedOption(helmet, [{ index: 0, hash: 2532323436 }])?.stats[1],
    ).toBe(10);
    expect(
      selectedOption(helmet, [{ index: 0, hash: 1180408010 }]),
    ).toBeUndefined();
  });
  it("can reproduce a standard Trust roll and rejects other hashes, versions and duplicate selections", () => {
    const { item, version } = catalogDetail(810474118)!;
    const barrel = item.sockets.find((s) => s.role === "Barrel")!;
    expect(barrel.reusablePlugs.some((p) => p.name === "Full Choke")).toBe(
      false,
    );
    const plug = barrel.reusablePlugs.find((p) => p.plugHash === 3250034553)!;
    const mods = replaceChoice([], barrel, plug);
    const base = projectWeapon(item, [], true).find(
      (s) => s.hash === 1240592695,
    );
    expect(base?.value).toBe(37);
    expect(
      projectWeapon(item, mods, true).find((s) => s.hash === 1240592695)?.value,
    ).toBe(47);
    expect(replaceChoice(mods, barrel, barrel)).toEqual([]);
    const params = new URL(
      rollLink(item.itemHash, mods, version),
      "https://example.test",
    ).searchParams;
    expect(parseRoll(params, item, version)).toEqual(mods);
    expect(parseRoll(params, item, "other")).toBeNull();
    params.set("roll", "1-1147230557");
    expect(parseRoll(params, item, version)).toEqual([
      { index: 1, hash: 1147230557 },
    ]);
    for (const invalid of [
      "2-1147230557",
      "2-3250034553",
      "1-3250034553,1-3250034553",
      "1-0",
      "invalid",
    ]) {
      params.set("roll", invalid);
      expect(parseRoll(params, item, version)).toBeNull();
    }
  });
  it("searches for perk pairs using distinct sockets", () => {
    const f = catalogSearch(
      "Fatebringer",
      ["Firefly", "Explosive Payload"],
      "weapon",
      0,
    );
    expect(f.results.some((r) => r.hash === 2171478765)).toBe(true);
    expect(
      catalogSearch(
        "810474118",
        ["Hammer-Forged Rifling", "Full Bore"],
        "weapon",
        0,
      ).count,
    ).toBe(0);
  });
  it("persists a supported roll only on the matching instance", () => {
    const copies = SAMPLE.items.filter((i) => i.itemHash === 2171478765);
    const gun = copies[0];
    const s = gun.sockets.find((s) => s.reusablePlugs.length)!;
    const mods = replaceChoice([], s, s.reusablePlugs[0]);
    const next = {
      ...draft,
      selected: { ...draft.selected, [gun.slotName]: gun.id },
      mods: { [gun.id]: mods },
    };
    const saved = snapshot(
      "roll",
      next,
      [...equipped, gun],
      player.id,
      game.version,
    );
    expect(restore(saved, SAMPLE.items).draft.mods[gun.id]).toEqual(mods);
    expect(
      restore(
        saved,
        SAMPLE.items.filter((i) => i.id !== gun.id),
      ).missing,
    ).toContain(gun.name);
    expect(selectedOption(gun, [{ index: s.index, hash: 0 }])).toBeUndefined();
  });
});
describe("Advisory protection", () => {
  it("retains private loadout instance IDs and distinguishes missing coverage", () => {
    const chars = { characters: { data: { a: {}, b: {} } } };
    const a = {
      loadouts: [
        { items: [{ itemInstanceId: "123" }, { itemInstanceId: "0" }] },
      ],
    };
    expect(
      protectedLoadoutItems({ ...chars, characterLoadouts: { data: { a } } }),
    ).toBeNull();
    expect(
      protectedLoadoutItems({
        ...chars,
        characterLoadouts: { data: { a, b: a } },
      }),
    ).toEqual(["123"]);
  });
  it("collects independent reasons and withholds uncertain advice", () => {
    const gun = SAMPLE.items.find((i) => i.itemHash === 2171478765)!;
    const tagged = { [gun.id]: ["slop", "keep"] as ("slop" | "keep")[] };
    const report = reviewVault(
      [gun],
      tagged,
      new Map([[gun.id, ["Pinned", "In-game loadout"]]]),
      false,
    ).get(gun.id)!;
    expect(report.group).toBe("Protected");
    expect(report.reasons).toEqual(
      expect.arrayContaining(["Pinned", "Tag · keep", "In-game loadout"]),
    );
    expect(reviewVault([gun], {}, new Map(), true).get(gun.id)?.group).toBe(
      "Verify",
    );
    expect(
      reviewVault([{ ...gun, missingState: true }], {}, new Map(), false).get(
        gun.id,
      )?.group,
    ).toBe("Verify");
  });
});
