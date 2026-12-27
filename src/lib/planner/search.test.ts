import { describe, it, expect } from "vitest";
import { SAMPLE } from "./sample";
import {
  SLOTS,
  STATS,
  adjustment,
  baseDraft,
  deficits,
  options,
  totals,
  type Item,
  values,
} from "./model";
import { solve, search, searchBlocked, type Request } from "./search";
import { restore, snapshot, loadLibrary } from "./library";

const hunter = SAMPLE.characters[0];
const equipped = SAMPLE.items.filter(
  (i) => i.isEquipped && i.characterId === hunter.id,
);
const pool = SAMPLE.items.filter(
  (i) => i.kind === "armor" && i.classType === hunter.classType,
);
const draft = baseDraft(SAMPLE.items, hunter, true);
const zero = STATS.map(() => 0);
const pieces = SLOTS.map((s) =>
  pool.find((i) => i.slotName === s && i.isEquipped)!,
);
function req(items: Item[] = pieces): Request {
  return {
    items,
    draft: { ...draft, targets: zero },
    cls: 1,
    offset: zero,
    excluded: [],
    character: hunter.id,
  };
}
function piece(
  slot: number,
  health: number,
  grenade: number,
  id = String(slot),
): Item {
  return {
    ...pieces[slot],
    id,
    itemInstanceId: id,
    rarity: "Legendary",
    stats: pieces[slot].stats.map((s, i) => ({
      ...s,
      value: [0, health, 0, grenade, 0, 0][i],
    })),
  };
}

describe("Whole armor sets", () => {
  it("does not count a negative estimate against an unset target", () => {
    const r = req(SLOTS.map((_, i) => piece(i, 20, 0)));
    r.offset = [0, 0, 0, -10, 0, 0];
    r.draft.priority = 1;
    r.draft.targets = [0, 100, 0, 0, 0, 0];
    const match = solve(r).matches[0];
    expect(match.stats[3]).toBe(-10);
    expect(match.missing).toBe(0);
    expect(deficits(match.stats, r.draft.targets)).toEqual([]);
  });

  it("distinguishes a proof of infeasibility from validation independently of visit count", () => {
    const r = req();
    const impossible = solve({
      ...r,
      draft: { ...r.draft, sets: { Nonexistent: 5 } },
    });
    expect(impossible.error).toMatch(/No legal combination/);
    expect(searchBlocked({ ...impossible, visited: 0 })).toBe(false);
    const blocked = solve({ ...r, draft: { ...r.draft, pins: ["absent"] } });
    expect(searchBlocked({ ...blocked, visited: 1 })).toBe(true);
    expect(searchBlocked(solve(r))).toBe(false);
  });

  it("beats an individually strong roll and uses a legal +5 mod only once", () => {
    const fixed = [0, 1, 2, 3].map((i) => ({
      ...piece(i, 20, i ? 25 : 30),
      sockets: [],
    }));
    const b = piece(4, 20, 20, "b");
    b.inspector = { energy: { used: 9, capacity: 10 } };
    const r = req([...fixed, piece(4, 30, 5, "a"), b]);
    r.draft = { ...r.draft, targets: [0, 100, 0, 130, 0, 0], priority: 1 };
    const near = solve(r).matches[0];
    expect(near.missing).toBe(5);
    expect(near.ids).toContain("b");
    const m = solve({ ...r, draft: { ...r.draft, allowMods: true } })
      .matches[0];
    expect(m.stats).toEqual([0, 100, 0, 130, 0, 0]);
    expect(m.missing).toBe(0);
    expect(m.mods.b).toHaveLength(1);
    expect(totals([...fixed, b], { ...r.draft, mods: m.mods }, zero)).toEqual(
      m.stats,
    );
  });
  it("rejects unavailable plugs and credits a replaced mod's cost and signed contribution", () => {
    const item = piece(1, 22, 17);
    const active = item.sockets[0];
    const tuning = "core.gear_systems.armor_tiering.plugs.tuning.mods";
    const choices = active.reusablePlugs
      .slice(0, 3)
      .map((p, i) => ({
        ...p,
        category: tuning,
        changes: { Health: -5, Grenade: 5 },
        cost: i === 2 ? 4 : 1,
        canInsert: i !== 1,
      }));
    item.inspector = { energy: { capacity: 10, used: 10 } };
    item.sockets = [
      {
        ...active,
        category: tuning,
        cost: 3,
        changes: { Health: 5, Grenade: -5 },
        reusablePlugs: choices,
      },
    ];
    expect(options(item, true)).toHaveLength(2);
    expect(options(item, true)[1]).toMatchObject({
      stats: [0, 12, 0, 27, 0, 0],
      free: 2,
    });
    item.inspector = {};
    expect(options(item, true)).toHaveLength(1);
  });
  it("matches exhaustive enumeration over small inventories with mixed Exotics and subclass offsets", () => {
    let seed = 77;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed % 57;
    };
    for (let t = 0; t < 35; t++) {
      const candidates = SLOTS.flatMap((_, s) =>
        [0, 1, 2].map((n) => ({
          ...piece(s, next(), next(), s + "-" + n),
          rarity: n === 1 ? "Exotic" : "Legendary",
        })),
      );
      const r = req(candidates);
      r.offset = [0, -10, 0, 5, 0, 0];
      r.draft.targets = [0, 110 + next(), 0, 115 + next(), 0, 0];
      const result = solve(r);
      expect(result.complete).toBe(true);
      const scores: number[][] = [];
      for (let j = 0; j < 243; j++) {
        const ids = SLOTS.map((_, s) => s * 3 + (Math.floor(j / 3 ** s) % 3));
        if (ids.filter((n) => n % 3 === 1).length > 1) continue;
        const h = ids.reduce((sum, n) => sum + values(candidates[n])[1], -10);
        const g = ids.reduce((sum, n) => sum + values(candidates[n])[3], 5);
        scores.push([
          Math.max(0, r.draft.targets[1] - h) +
            Math.max(0, r.draft.targets[3] - g),
          Math.min(200, g),
          Math.max(0, h - 200) + Math.max(0, g - 200),
        ]);
      }
      scores.sort((a, b) => a[0] - b[0] || b[1] - a[1] || a[2] - b[2]);
      expect(
        result.matches.map((m) => [
          m.missing,
          Math.min(200, m.stats[3]),
          m.overflow,
        ]),
      ).toEqual(scores.slice(0, 3));
    }
  });
  it("honors class, exclusions, postmaster, set thresholds, and locked Exotic pins", () => {
    const r = req(pool);
    r.draft.pins = [pieces[0].id];
    r.draft.sets = { "AION Renewal": 4 };
    const best = solve(r).matches[0];
    expect(best.ids).toContain(pieces[0].id);
    expect(
      best.ids.filter(
        (id) =>
          pool.find((i) => i.id === id)?.inspector?.setBonus?.name ===
          "AION Renewal",
      ),
    ).toHaveLength(4);
    expect(solve({ ...r, excluded: r.draft.pins }).error).toMatch(/excluded/);
    expect(solve({ ...req(), cls: 2 }).error).toMatch(/eligible/);
    expect(
      solve(req([{ ...pieces[0], location: "postmaster" }, ...pieces.slice(1)]))
        .error,
    ).toMatch(/Helmet/);
    expect(
      solve(req(pieces.map((i) => ({ ...i, rarity: "Exotic" })))).error,
    ).toMatch(/legal/);
    expect(
      solve({ ...r, draft: { ...r.draft, sets: { unknown: 2 } } }).error,
    ).toMatch(/legal/);
  });
  it("compares one copy against a search that excludes it", () => {
    const r = search({ ...req(pool), tryId: pieces[0].id });
    expect(r.withItem.matches[0].ids).toContain(pieces[0].id);
    expect(r.without!.matches[0].ids).not.toContain(pieces[0].id);
  });
  it("can prefer the fewest changes or the most free energy", () => {
    const spare = piece(1, 5, 1, "spare");
    spare.inspector = { energy: { capacity: 10, used: 0 } };
    const r = req([...pieces, spare]);
    r.draft.selected = draft.selected;
    r.draft.ranking = "energy";
    expect(solve(r).matches[0].ids).toContain(spare.id);
    r.draft.ranking = "edits";
    expect(solve(r).matches[0].edits).toBe(0);
  });
  it("labels budget-limited results", () => {
    const r = req(pool);
    r.draft.allowMods = true;
    r.draft.targets = [199, 199, 199, 199, 199, 199];
    expect(solve(r, 0).complete).toBe(false);
  });
  it("reconciles the equipped baseline across classes", () => {
    for (const hero of SAMPLE.characters) {
      const gear = SAMPLE.items.filter(
        (i) => i.isEquipped && i.characterId === hero.id,
      );
      const d = baseDraft(gear, hero);
      expect(Object.keys(d.selected)).toHaveLength(8);
      expect(totals(gear, d, adjustment(hero, gear))).toEqual(values(hero));
    }
  });
  it("round trips without substituting a different copy for a missing pin", () => {
    const save = snapshot(
      "my-id",
      { ...draft, pins: [pieces[0].id] },
      equipped,
      hunter.id,
      "v1",
    );
    const [entry] = loadLibrary(JSON.stringify([save]));
    expect(restore(entry, equipped).draft).toEqual(save.draft);
    const copy = restore(
      entry,
      equipped.map((i) => (i === pieces[0] ? { ...i, id: "new" } : i)),
    );
    expect(copy.missing).toEqual([pieces[0].name]);
    expect(copy.draft.pins).toEqual([]);
    expect(() => loadLibrary("[{}]")).toThrow();
  });
});
