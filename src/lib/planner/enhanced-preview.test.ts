import { describe, expect, it } from "vitest";
import { catalogDetail } from "./catalog";
import {
  canPreviewEnhanced,
  choice,
  projectWeapon,
  replaceChoice,
  validRoll,
} from "./gear";
import { selectedOption, type Item, type Mod } from "./model";
import { parseRoll, rollLink } from "./roll-link";

const { item: trust, version } = catalogDetail(810474118)!;
const barrel = { index: 1, hash: 1147230557 }; // Enhanced Hammer-Forged Rifling
const trait = { index: 4, hash: 64866129 }; // Enhanced Explosive Payload
const standard = { index: 1, hash: 3250034553 };
const link = (item: Item, mods: Mod[]) =>
  new URL(rollLink(item.itemHash, mods, version), "https://example.test")
    .searchParams;

describe("Database enhanced perk previews", () => {
  it("previews an exact mixed roll and restores Trust without changing the definition", () => {
    const socket = trust.sockets.find((s) => s.index === 1)!;
    const original = structuredClone(trust);
    const range = (mods: Mod[]) =>
      projectWeapon(trust, mods, true).find((s) => s.name === "Range")!;
    const base = [standard, trait];
    const next = replaceChoice(base, socket, choice(socket, [barrel]));
    expect(selectedOption(trust, next)?.mods).toEqual([trait, barrel]);
    expect(parseRoll(link(trust, base), trust, version)).toEqual(base);
    expect(parseRoll(link(trust, next), trust, version)).toEqual(next);
    expect(range([]).value).toBe(37);
    expect(range(base).value).toBe(47);
    expect(range(next)).toMatchObject({ value: 49, unsupported: false });
    expect(range(replaceChoice(next, socket, socket)).value).toBe(37);
    expect(trust).toEqual(original);
  });

  it("uses the exact plug hash even with suffixes and duplicate perk names", () => {
    for (const [itemHash, index, hash] of [
      [2198166292, 4, 4290541820], // Golden Tricorn Enhanced
      [2150643740, 2, 3839493627], // both versions are named Enhanced Battery
      [963732594, 3, 1685378950], // two versions of Pulse Monitor
      [963732594, 3, 320071920],
      [2194955522, 3, 1961144892], // standard Quickdraw is the default
      [2194955522, 4, 2675184851], // Incandescent has no stat investment
    ]) {
      const { item } = catalogDetail(itemHash)!;
      const mods = [{ index, hash }];
      expect(canPreviewEnhanced(item, index, hash)).toBe(true);
      expect(parseRoll(link(item, mods), item, version)).toEqual(mods);
    }
  });

  it("rejects enhanced mods, wrong sockets, stale links and ambiguous rolls", () => {
    expect(canPreviewEnhanced(trust, standard.index, standard.hash)).toBe(
      false,
    );
    for (const mods of [
      [{ index: 6, hash: 1523545668 }], // Enhanced Backup Mag
      [{ index: 6, hash: 260490301 }], // Enhanced Range
      [{ ...trait, index: 3 }],
      [{ ...trait, hash: 0 }],
      [trait, trait],
      [standard, barrel],
    ]) {
      expect(validRoll(trust, mods)).toBe(false);
      expect(parseRoll(link(trust, mods), trust, version)).toBeNull();
    }
    const params = link(trust, [trait]);
    expect(parseRoll(params, trust, "stale")).toBeNull();
    expect(
      parseRoll(params, catalogDetail(2194955522)!.item, version),
    ).toBeNull();
    params.delete("item");
    expect(parseRoll(params, trust, version)).toBeNull();
  });

  it("does not infer a perk from a name, an enhancement flag or an unavailable plug", () => {
    for (const change of [
      { isEnabled: false },
      { isVisible: false },
      { canInsert: false },
      { index: 4 },
      { category: "intrinsics" },
      { name: "Unknown" },
    ]) {
      const item = structuredClone(trust);
      const socket = item.sockets.find((s) => s.index === 1)!;
      Object.assign(choice(socket, [barrel]), change);
      expect(canPreviewEnhanced(item, 1, barrel.hash)).toBe(false);
      expect(validRoll(item, [barrel])).toBe(false);
    }
    for (const change of [
      { isEnabled: false },
      { isVisible: false },
      { role: "Masterwork" },
    ]) {
      const item = structuredClone(trust);
      Object.assign(
        item.sockets.find((s) => s.index === 1)!,
        change,
      );
      expect(canPreviewEnhanced(item, 1, barrel.hash)).toBe(false);
      expect(validRoll(item, [barrel])).toBe(false);
    }
  });

  it("keeps catalog links separate from owned eligibility and installed stats", () => {
    const copy: Item = {
      ...structuredClone(trust),
      id: "copy",
      itemInstanceId: "copy",
      location: "vault",
    };
    expect(canPreviewEnhanced(copy, 1, barrel.hash)).toBe(false);
    expect(
      canPreviewEnhanced({ ...copy, location: "catalog" }, 1, barrel.hash),
    ).toBe(false);
    expect(
      canPreviewEnhanced({ ...trust, kind: "armor" }, 1, barrel.hash),
    ).toBe(false);
    expect(parseRoll(link(trust, [barrel]), copy, version)).toBeNull();
    // An owned choice still depends on the copy's own reusable plugs.
    const socket = copy.sockets.find((s) => s.index === 1)!;
    expect(validRoll(copy, [barrel])).toBe(true);
    choice(socket, [barrel]).canInsert = false;
    expect(validRoll(copy, [barrel])).toBe(false);
    expect(selectedOption(copy, [barrel])).toBeUndefined();
    expect(projectWeapon(copy, [barrel]).every((s) => s.unsupported)).toBe(
      true,
    );
    expect(projectWeapon(copy).map((s) => s.value)).toEqual(
      copy.stats.map((s) => s.value),
    );
  });

  it("rejects ambiguous sockets, duplicate plug identities and missing counterparts", () => {
    const item = structuredClone(trust);
    const slot = item.sockets.find((s) => s.index === 1)!;
    item.sockets.push(structuredClone(slot));
    expect(validRoll(item, [barrel])).toBe(false);
    item.sockets.pop();
    const perk = choice(slot, [barrel]);
    slot.reusablePlugs.push({ ...perk });
    expect(validRoll(item, [barrel])).toBe(false);
    slot.reusablePlugs = [perk];
    expect(validRoll(item, [barrel])).toBe(false);
    expect(parseRoll(link(item, [barrel]), item, version)).toBeNull();
  });
});
