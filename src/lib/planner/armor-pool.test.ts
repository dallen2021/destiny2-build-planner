import { describe, it, expect } from "vitest";
import {
  armorPool,
  searchPool,
  resolveArmorMatch,
  collectionKey,
  type CollectionRoll,
  type CollectionSource,
} from "./armor-pool";
import {
  armorBaseline,
  armorGoalStatus,
  baseDraft,
  swapIssue,
  SLOTS,
  STATS,
  type Item,
} from "./model";
import { checkBuildSave, loadLibrary, sameDraft, snapshot } from "./library";
import { solve, search, type Request } from "./search";
import { solverInput } from "./solver-input";
import { SAMPLE } from "./sample";

const hero = SAMPLE.characters[0];
const worn = SLOTS.map(
  (slot) =>
    SAMPLE.items.find(
      (i) => i.isEquipped && i.characterId === hero.id && i.slotName === slot,
    )!,
);
const zero = () => STATS.map(() => 0);
function piece(
  slot: number,
  id: string,
  stats = zero(),
  change: Partial<Item> = {},
): Item {
  const seed = worn[slot];
  return {
    ...seed,
    id,
    itemInstanceId: id,
    rarity: "Legendary",
    itemHash: 100 + slot,
    stats: seed.stats.map((s, i) => ({ ...s, value: stats[i] ?? 0 })),
    sockets: [],
    inspector: null,
    ...change,
  };
}
function req(...spares: Item[]): Request {
  const equipped = worn.map((item, i) => piece(i, item.id));
  return {
    items: [...equipped, ...spares],
    character: hero.id,
    cls: hero.classType,
    offset: zero(),
    excluded: [],
    draft: {
      ...baseDraft(equipped, hero),
      targets: zero(),
      allowMods: false,
      priorities: [1, 1, 1, 0, 0, 0],
    },
  };
}
const vault = {
  location: "vault",
  isEquipped: false,
  characterId: null,
} as const;
const roll: CollectionRoll = {
  name: "Test Exotic",
  icon: null,
  rarity: "Exotic",
  classType: 1,
  slotName: "Helmet",
  itemHash: 4000000000,
  collectibleHash: 29,
  stats: [30, 30, 30, 0, 10, 10],
};
const source: CollectionSource = {
  characterId: hero.id,
  classType: 1,
  manifestVersion: SAMPLE.manifestVersion,
  rolls: [roll],
};
describe("Armor objectives", () => {
  const spikes = piece(4, "spikes", [40, 35, 5], vault);
  const balanced = piece(4, "balance", [25, 25, 25], vault);
  it.each([0, 200])(
    "balances three equal priorities with a target of %i",
    (target) => {
      const r = req(spikes, balanced);
      r.offset = [155, 155, 155, 0, 0, 0];
      r.draft.targets = [target, target, target, 0, 0, 0];
      const best = solve(r).matches[0];
      expect(best.ids).toContain("balance");
      expect(best.stats.slice(0, 3)).toEqual([180, 180, 180]);
      expect(best.missing).toBe(target ? 60 : 0);
      r.draft.priorities = [1, 2, 2, 0, 0, 0];
      expect(solve(r).matches[0].ids).toContain("spikes");
    },
  );
  it("stops at a lower target and then optimizes the next rank even with an unranked shortfall", () => {
    const r = req(spikes, balanced);
    r.draft.targets = [20, 0, 0, 90, 0, 0];
    r.draft.priorities = [1, 0, 4, 0, 0, 0];
    expect(solve(r).matches[0].ids).toContain("balance");
    r.draft.targets[0] = 26;
    expect(solve(r).matches[0].ids).toContain("spikes");
  });
  it("requires each selected stat and no longer assumes the old default priority", () => {
    const r = req(balanced);
    r.draft.priority = 5;
    r.items[0].stats = r.items[0].stats.filter((s) => s.name !== "Melee");
    expect(
      armorGoalStatus(armorBaseline(hero, r.items), r.draft).canOptimize,
    ).toBe(true);
    r.draft.priorities = [0, 1, 0, 0, 0, 1];
    expect(
      armorGoalStatus(armorBaseline(hero, r.items), r.draft),
    ).toMatchObject({ canOptimize: false, unverifiedPriorities: ["Melee"] });
    expect(armorPool(r).rows[0]).toMatchObject({
      reason: "stats",
      missingStats: ["Melee"],
    });
    expect(solve(r).error).toMatch(/Helmet/);
  });
  it("keeps older builds unchanged and round-trips ranks and the required Exotic", () => {
    const base = baseDraft(SAMPLE.items, hero);
    const draft = {
      ...base,
      priorities: [3, 1, 1, 0, 0, 5],
      exoticHash: worn[0].itemHash,
    };
    const entry = snapshot(
      "id",
      draft,
      SAMPLE.items,
      hero.id,
      SAMPLE.manifestVersion,
    );
    expect(loadLibrary(JSON.stringify([entry]))[0].draft).toEqual(draft);
    expect(sameDraft(draft, { ...draft, priority: 0 })).toBe(true);
    expect(sameDraft(base, { ...base, priorities: zero() })).toBe(true);
    expect(sameDraft(base, draft)).toBe(false);
    for (const change of [
      { priorities: [1] },
      { priorities: [1, -1, 0, 0, 0, 0] },
      { priorities: [0, 0, 0, 0, 7, 0] },
      { exoticHash: -1 },
      { exoticHash: 2 ** 32 },
    ]) {
      const invalid = { ...draft, ...change };
      expect(checkBuildSave(invalid, SAMPLE.items, hero.id)).toMatchObject({
        ok: false,
        goalError: expect.any(String),
      });
      expect(() =>
        loadLibrary(JSON.stringify([{ ...entry, draft: invalid }])),
      ).toThrow();
      expect(solve({ ...req(), draft: invalid })).toMatchObject({
        visited: 0,
        error: expect.any(String),
      });
    }
  });
  it("matches independent enumeration with ties, lower targets, signed adjustments and unordered inventory", () => {
    let state = 29;
    const draw = (n: number) => (state = (state * 16807) % 2147483647) % n;
    for (let t = 0; t < 32; t++) {
      const r = req();
      // Cross the block boundary in the final slot, including a partial block.
      const width = (i: number) => (i === 4 ? 19 : 3);
      r.items = SLOTS.flatMap((_, i) =>
        Array.from({ length: width(i) }, (_, k) =>
          piece(
            i,
            i + "-" + k,
            STATS.map(() => draw(42)),
            vault,
          ),
        ),
      );
      r.offset = STATS.map(() => draw(41) - 20);
      const targets = STATS.map(() => [0, 80, 135, 200][draw(4)]);
      const ranks = [1, t % 2 ? 1 : 2, draw(3) + 1, draw(4), 0, 2];
      r.draft.targets = targets;
      r.draft.priorities = ranks;
      const expected = [];
      for (let n = 0; n < 3 ** 4 * width(4); n++) {
        const gear = SLOTS.map(
          (_, j) => r.items[j * 3 + (Math.floor(n / 3 ** j) % width(j))],
        );
        const stats = r.offset.map(
          (v, i) => v + gear.reduce((s, p) => s + p.stats[i].value, 0),
        );
        const score = [1, 2, 3, 0].flatMap((rank) =>
          ranks
            .flatMap((p, i) =>
              p === rank && (rank || targets[i])
                ? [Math.max(0, (targets[i] || 200) - stats[i])]
                : [],
            )
            .sort((a, b) => b - a),
        );
        score.push(stats.reduce((s, n) => s + Math.max(0, n - 200), 0));
        expected.push({ score, ids: gear.map((g) => g.id) });
      }
      expected.sort((a, b) => {
        for (let i = 0; i < a.score.length; i++)
          if (a.score[i] !== b.score[i]) return a.score[i] - b.score[i];
        return a.ids.join(",").localeCompare(b.ids.join(","));
      });
      const result = solve({ ...r, items: r.items.reverse() });
      expect(result.complete).toBe(true);
      expect(result.matches.map((m) => m.ids)).toEqual(
        expected.slice(0, 3).map((e) => e.ids),
      );
    }
  });
});
describe("Candidate sources and constraints", () => {
  it.each([undefined, 0, 128, 16, 16 | 128])(
    "plans Vault armor without a Guardian-specific equip verdict (%s)",
    (cannotEquipReason) => {
      const state = {
        ...worn[3].state,
        canEquip: false,
        cannotEquipReason,
        isWrapper: false,
      };
      const boots = piece(3, "vault-boots", [35, 30, 25], {
        ...vault,
        state,
        itemHash: 77,
        rarity: "Exotic",
      });
      const cloak = piece(4, "vault-cloak", [20, 20, 20], { ...vault, state });
      const r = req(boots, cloak);
      const pool = armorPool(r);
      expect(pool.rows.slice(-2).map((c) => c.reason ?? c.source)).toEqual([
        "vault",
        "vault",
      ]);
      expect(pool.exotics).toMatchObject([{ itemHash: 77, owned: 1 }]);
      expect(swapIssue(boots, r.items.slice(0, 5), r.cls, r.draft)).toBeNull();
      r.draft.exoticHash = 77;
      r.draft.pins = [cloak.id];
      const best = solve(r).matches[0];
      expect(best.ids).toEqual(expect.arrayContaining([boots.id, cloak.id]));
      expect(solve(structuredClone(solverInput(r))).matches[0]).toEqual(best);
      expect(
        resolveArmorMatch(r, best, armorBaseline(hero, r.items))?.owned,
      ).toContain(boots);
      expect(boots.state.canEquip).toBe(false);
    },
  );
  it("keeps wrappers, ambiguous and mixed restrictions out of the worker and draft", () => {
    const state = {
      ...worn[0].state,
      canEquip: false,
      cannotEquipReason: 16,
      isWrapper: false,
    };
    const invalid = [
      ...[1, 2, 4, 8, 32, 64, 256, 2 ** 32].map((flag) =>
        piece(0, "conflict-" + flag, [90], {
          ...vault,
          state: { ...state, cannotEquipReason: 16 + flag },
        }),
      ),
      piece(0, "wrapped", [90], {
        ...vault,
        state: { ...state, isWrapper: true },
      }),
      piece(0, "no-field", [90], {
        ...vault,
        state: { ...state, isWrapper: undefined },
      }),
      piece(0, "bag", [90], { location: "carried", isEquipped: false, state }),
    ];
    const r = req(...invalid);
    const worker = solverInput(r);
    expect(
      searchPool(worker)
        .rows.slice(5)
        .every((row) => row.reason === "unavailable"),
    ).toBe(true);
    expect(solve(worker).matches[0].ids[0]).toBe(worn[0].id);
    for (const copy of invalid)
      expect(swapIssue(copy, [], r.cls, r.draft, hero.id)).toMatch(
        /Unavailable/,
      );
  });

  it("respects permanent transfer restrictions even for another Guardian of the same class", () => {
    const bound = piece(0, "bound", [90, 90, 90], {
      isEquipped: false,
      location: "carried",
      characterId: "another",
      state: { ...worn[0].state, canTransfer: false, transferStatus: 2 },
    });
    const r = req(bound);
    expect(armorPool(r).rows.at(-1)?.reason).toBe("unavailable");
    expect(solve(r).matches[0].ids).not.toContain(bound.id);
    expect(swapIssue(bound, [], r.cls, r.draft, hero.id)).toMatch(
      /Unavailable/,
    );
    expect(swapIssue(bound, [], r.cls, r.draft, "another")).toBeNull();
    const wornElsewhere = {
      ...bound,
      isEquipped: true,
      location: "equipped" as const,
      state: { ...bound.state, transferStatus: 1 },
    };
    expect(solve(req(wornElsewhere)).matches[0].ids).toContain(bound.id);
    const full = { ...bound, state: { ...bound.state, transferStatus: 4 } };
    expect(solve(req(full)).matches[0].ids).toContain(bound.id);
  });

  it("keeps explicit restrictions, unknown flags and unverifiable copies out of the Vault fallback", () => {
    const blocked = [1, 2, 4, 6, 8, 16, 32, 64, 128 + 4, 256, -1, 2 ** 32];
    const state = { ...worn[0].state, canEquip: false };
    const r = req(
      ...blocked.map((cannotEquipReason) =>
        piece(0, "block-" + cannotEquipReason, zero(), {
          ...vault,
          state: { ...state, cannotEquipReason },
        }),
      ),
      piece(1, "restricted", zero(), {
        ...vault,
        state: { ...state, canTransfer: false, transferStatus: 2 },
      }),
      piece(2, "missing-unlock", zero(), {
        ...vault,
        state: { ...state, missingEquipUnlock: true },
      }),
      piece(3, "definition", zero(), {
        ...vault,
        state: { ...state, notEquippable: true },
      }),
      piece(4, "carried", zero(), {
        location: "carried",
        isEquipped: false,
        state,
      }),
      piece(4, "wrong-class", zero(), { ...vault, classType: 2, state }),
      piece(4, "post", zero(), { ...vault, location: "postmaster", state }),
      piece(4, "no-room", zero(), {
        ...vault,
        state: { ...state, canTransfer: false, transferStatus: 4 },
      }),
    );
    expect(
      armorPool(r)
        .rows.slice(5)
        .map((c) => c.reason ?? c.source),
    ).toEqual([
      ...Array(blocked.length + 4).fill("unavailable"),
      "class",
      "postmaster",
      "vault",
    ]);
  });
  it("prefers an equally scoring legendary over the equipped grey cloak and still honors a pin or fewest edits", () => {
    const r = req(piece(4, "vault-cloak", zero(), vault));
    r.items[4].rarity = "Common";
    delete r.draft.priorities;
    expect(solve(r).matches[0].ids).toContain("vault-cloak");
    r.draft.ranking = "edits";
    expect(solve(r).matches[0].ids).toContain(worn[4].id);
    r.draft.ranking = "stat";
    r.draft.pins = [worn[4].id];
    expect(solve(r).matches[0].ids).toContain(worn[4].id);
    r.draft.pins = [];
    r.items[4].stats[3].value = 1;
    expect(solve(r).matches[0].ids).toContain(worn[4].id);
  });
  it("shows which pieces were considered across the vault and every Guardian", () => {
    const points = [30, 30, 30];
    const r = req(
      piece(0, "vault", points, vault),
      piece(1, "other", points, { characterId: "other" }),
      piece(2, "bag", points, { location: "carried", isEquipped: false }),
      piece(3, "lost", points, { location: "postmaster", isEquipped: false }),
      piece(3, "tagged", points),
      piece(3, "excluded", points),
      piece(3, "titan", points, { classType: 0 }),
      piece(1, "dup"),
      piece(1, "dup"),
    );
    r.excluded = ["tagged"];
    r.draft.excluded = ["excluded"];
    expect(
      armorPool(r)
        .rows.slice(5)
        .map((c) => c.reason ?? c.source),
    ).toEqual([
      "vault",
      "otherGuardian",
      "carried",
      "postmaster",
      "filtered",
      "excluded",
      "class",
      "identity",
      "identity",
    ]);
    expect(solve(r).matches[0].ids).toEqual(
      expect.arrayContaining(["vault", "other", "bag"]),
    );
  });
  it("compares every eligible copy of a named Exotic, including a transient uniqueness restriction", () => {
    const exotic = {
      ...vault,
      itemHash: 45,
      rarity: "Exotic",
      state: { ...worn[1].state, canEquip: false, cannotEquipReason: 2 },
    };
    const r = req(
      piece(1, "first", [10, 10, 10], exotic),
      piece(1, "second", [20, 20, 20], exotic),
      piece(1, "blocked", [40, 40, 40], {
        ...exotic,
        state: { ...exotic.state, cannotEquipReason: 6 },
      }),
      piece(1, "other", [35, 35, 35], { ...exotic, itemHash: 46 }),
      piece(0, "normal", zero(), vault),
    );
    r.items[0].rarity = "Exotic";
    r.draft.exoticHash = 45;
    expect(armorPool(r).exotics.find((x) => x.itemHash === 45)).toMatchObject({
      owned: 2,
    });
    const pair = search({ ...r, tryId: "first" });
    expect(pair.withItem.matches[0].ids).toContain("first");
    expect(pair.without!.matches[0].ids).toContain("second");
    expect(solve(r).matches[0].ids).toEqual(
      expect.arrayContaining(["second", "normal"]),
    );
    r.draft.pins = [worn[0].id];
    expect(solve(r).error).toMatch(/conflict/);
    r.draft.pins = [worn[1].id];
    expect(solve(r).error).toMatch(/conflict/);
    r.draft.exoticHash = 47;
    expect(solve(r).error).toMatch(/No verified copy/);
  });
  it("limits Collections to explicit planning, without fabricated plugs or instance pins", () => {
    const r = req();
    r.draft.exoticHash = roll.itemHash;
    expect(solve(r).error).toMatch(/No verified/);
    r.manifestVersion = SAMPLE.manifestVersion;
    r.collections = source;
    const match = solve(r).matches[0];
    expect(match.collectionRolls).toEqual([roll]);
    expect(match.ids).toContain(collectionKey(roll));
    expect(match.energy).toBeNull();
    expect(match.stats).toEqual(roll.stats);
    expect(match.mods).toEqual({});
    const baseline = armorBaseline(hero, r.items);
    const preview = resolveArmorMatch(r, match, baseline)!;
    expect(preview.requiresAcquisition).toBe(true);
    expect(preview.owned).toHaveLength(4);
    expect(preview.chosen[0].roll).toEqual(roll);
    expect(preview.projection.complete).toBe(true);
    expect(
      resolveArmorMatch({ ...r, collections: undefined }, match, baseline),
    ).toBeNull();
    expect(
      resolveArmorMatch(
        {
          ...r,
          collections: { ...source, rolls: [{ ...roll, stats: zero() }] },
        },
        match,
        baseline,
      ),
    ).toBeNull();
    expect(
      resolveArmorMatch(r, { ...match, ids: match.ids.slice(1) }, baseline),
    ).toBeNull();
    r.draft.pins = [collectionKey(roll)];
    expect(solve(r).error).toMatch(/pinned/);
    r.draft.pins = [];
    r.items.push(
      piece(0, "owned", roll.stats, {
        ...vault,
        itemHash: roll.itemHash,
        rarity: roll.rarity,
      }),
    );
    expect(solve(r).matches[0].collectionRolls).toBeUndefined();
    const owned = resolveArmorMatch(r, solve(r).matches[0], baseline)!;
    expect(owned.requiresAcquisition).toBe(false);
    expect(owned.owned).toHaveLength(5);
  });
  it("rejects stale, duplicate or incomplete Collections sources", () => {
    const r = req();
    r.manifestVersion = SAMPLE.manifestVersion;
    for (const change of [
      { manifestVersion: "old" },
      { characterId: "other" },
      { classType: 2 },
      { rolls: [roll, roll] },
      { rolls: [{ ...roll, stats: [1] }] },
      { rolls: [{ ...roll, classType: 0 as const }] },
    ]) {
      expect(
        solve({ ...r, collections: { ...source, ...change } }).error,
      ).toMatch(/Collections/);
    }
  });
});
