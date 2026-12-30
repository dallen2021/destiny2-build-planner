import { describe, expect, it } from "vitest";
import { catalogDetail } from "./catalog";
import { game, projectWeapon, validRoll, weaponCurves } from "./gear";
import { parseRoll, rollLink } from "./roll-link";
import type { Item, Mod } from "./model";
import conversions from "./weapon-curves.json";

const trust = catalogDetail(810474118)!.item;
const appended = { index: 2, hash: 1087426260 };
const backup = { index: 6, hash: 3336648220 };
function stat(item: Item, mods: Mod[], name: string) {
  return projectWeapon(item, mods, item.location === "catalog").find(
    (s) => s.name === name,
  );
}

describe("Definition roll projections", () => {
  it("checks every generated curve against the catalog's unmodified display stat", () => {
    expect(conversions.version).toBe(game.version);
    const curves = conversions.curves;
    let checked = 0;
    expect(conversions.refs).toHaveLength(conversions.deltas.length);
    expect(
      conversions.deltas.every((d) => Number.isSafeInteger(d) && d > 0),
    ).toBe(true);
    expect(weaponCurves().size).toBe(conversions.refs.length);
    for (const [hash, rows] of weaponCurves()) {
      const { item } = catalogDetail(hash)!;
      for (const [id, raw] of rows) {
        const curve = curves[id];
        const base = item.stats.find((s) => s.hash === curve.hash);
        if (
          !base ||
          base.linear ||
          base.value !== curve.display[raw] ||
          base.maximum !== curve.display.length - 1
        )
          throw Error("Invalid conversion for " + hash + "/" + curve.hash);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });
  it("combines additive investments before rounding and clamping Trust's magazine", () => {
    // Investment 51 maps to 12. Appended Mag adds 20, Backup Mag 30.
    const magazine = (mods: Mod[]) => stat(trust, mods, "Magazine");
    expect(magazine([])?.value).toBe(12);
    expect(magazine([appended])).toMatchObject({
      value: 15,
      unsupported: false,
    });
    expect(magazine([backup])?.value).toBe(16);
    expect(magazine([appended, backup])?.value).toBe(19);
    expect(magazine([backup, appended])).toEqual(magazine([appended, backup]));
    expect(magazine([])?.value).toBe(12);
  });
  it.each([
    [2271714488, 1, 2801223209, "Draw Time", 800, 733],
    [2187717691, 2, 2420895100, "Reload Speed", 50, 32],
    [2150643740, 7, 3128594062, "Charge Time", 533, 500],
  ] as const)(
    "scales stat changes for definition %d",
    (id, index, hash, label, before, after) => {
      const { item } = catalogDetail(id)!;
      expect(stat(item, [], label)?.value).toBe(before);
      expect(stat(item, [{ index, hash }], label)).toMatchObject({
        value: after,
        unsupported: false,
      });
    },
  );
  it("does not reverse a rounded owned stat, a changed baseline, or a capped stat", () => {
    const copy: Item = {
      ...trust,
      location: "vault",
      id: "copy",
      itemInstanceId: "copy",
    };
    expect(stat(copy, [appended], "Magazine")?.unsupported).toBe(true);
    const changed = {
      ...trust,
      stats: trust.stats.map((s) => ({ ...s, value: s.value + 1 })),
    };
    expect(stat(changed, [appended], "Magazine")?.unsupported).toBe(true);
    const capped = {
      ...copy,
      stats: copy.stats.map((s) => ({ ...s, value: 100 })),
    };
    expect(
      stat(capped, [{ index: 2, hash: 3177308360 }], "Range")?.unsupported,
    ).toBe(true);
  });
  it("requires the exact socket, version, and definition on a public roll link", () => {
    const url = new URL(
      rollLink(trust.itemHash, [appended], game.version),
      "https://example.test",
    );
    const params = url.searchParams;
    expect(parseRoll(params, trust, game.version)).toEqual([appended]);
    const other = catalogDetail(2171478765)!.item;
    expect(validRoll(other, [appended])).toBe(true);
    expect(parseRoll(params, other, game.version)).toBeNull();
    for (const key of ["item", "v", "roll"]) {
      const repeated = new URLSearchParams(params);
      repeated.append(key, params.get(key)!);
      expect(parseRoll(repeated, trust, game.version)).toBeNull();
    }
  });
  it("withholds projections for inaccessible choices on that copy", () => {
    for (const change of [
      { isVisible: false },
      { isEnabled: false },
      { canInsert: false },
      { enhanced: true },
      { index: 7 },
    ]) {
      const item = structuredClone(trust);
      const socket = item.sockets.find((s) => s.index === appended.index)!;
      const plug = socket.reusablePlugs.find(
        (p) => p.plugHash === appended.hash,
      )!;
      Object.assign(plug, change);
      expect(validRoll(item, [appended])).toBe(false);
      expect(stat(item, [appended], "Magazine")?.unsupported).toBe(true);
    }
  });
});
