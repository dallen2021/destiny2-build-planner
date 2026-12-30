import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { normalizeDestinyInventory } from "../../destiny/inventory";
import { baseDraft, armorBaseline, totals, values, plus } from "../model";
import { SAMPLE } from "../sample";
import { search, solve, searchBlocked, type Request } from "../search";
import { loadLibrary, reconcileBuild, snapshot } from "../library";
import {
  abilityCatalog,
  abilitySearchStatus,
  abilitySource,
  createPlan,
  editPlan,
  evaluatePlan,
  withAbilityDraft,
  type AbilityPlan,
} from ".";

const hero = SAMPLE.characters[2];
const armor = SAMPLE.items.filter(
  (i) => i.kind === "armor" && i.characterId === hero.id && i.isEquipped,
);
const helmet = armor.find((i) => i.slotName === "Helmet")!;
const id = "6917529450000000001";
const shade = abilityCatalog.subclasses[3291545503];
const conduction = createPlan(shade.hash);
conduction.sockets[5] = 668903196;
conduction.sockets[7] = 2483898429;
const hunger = editPlan(conduction, {
  kind: "socket",
  index: 7,
  plugHash: 2483898431,
});
const delta = [0, -10, 0, 0, -10, -20];

function equipped(
  before = conduction,
  disabled = false,
  missingEnabled = false,
) {
  const sockets = shade.sockets.map((s) => ({
    plugHash: before.sockets[s.index] ?? s.empty[0],
    isVisible: true,
    isEnabled: missingEnabled && s.index === 7 ? undefined : true,
  }));
  const component = { disabled, data: { [id]: { sockets } } };
  return normalizeDestinyInventory(
    {
      characterEquipment: {
        data: {
          [hero.id]: { items: [{ itemHash: shade.hash, itemInstanceId: id }] },
        },
      },
      itemComponents: { sockets: component },
    },
    {
      inventoryItems: {
        [shade.hash]: {
          classType: 2,
          inventory: { bucketTypeHash: 3284755031 },
          displayProperties: { name: shade.name },
        },
      },
    },
  ).items[0];
}
function inventory(subclass = equipped()) {
  return { ...SAMPLE, items: [...armor, subclass] };
}
function request(plan: AbilityPlan = hunger, before = conduction): Request {
  const data = inventory(equipped(before));
  const draft = withAbilityDraft(
    { ...baseDraft(data.items, hero), targets: values(hero), priority: 3 },
    { plan },
  );
  return {
    draft,
    character: hero.id,
    cls: hero.classType,
    items: armor,
    offset: armorBaseline(hero, armor).offset,
    excluded: [],
    abilitySource: abilitySource(data, hero.id, draft),
  };
}
const worker = {
  onmessage: undefined as undefined | ((event: MessageEvent<Request>) => void),
  postMessage: vi.fn<(output: ReturnType<typeof search>) => void>(),
};
beforeAll(async () => {
  vi.stubGlobal("self", worker);
  await import("../solver.worker");
});
afterAll(() => vi.unstubAllGlobals());
function send(input: Request) {
  const data = structuredClone(input);
  worker.postMessage.mockClear();
  worker.onmessage!({ data } as MessageEvent<Request>);
  expect(data).toEqual(input);
  expect(worker.postMessage).toHaveBeenCalledOnce();
  return worker.postMessage.mock.calls[0][0];
}
function blocked(input: Request, reason: RegExp) {
  const result = solve(input);
  expect(result).toMatchObject({ visited: 0, matches: [] });
  expect(searchBlocked(result)).toBe(true);
  expect(result.error).toMatch(reason);
  const pair = send({ ...input, tryId: helmet.id });
  for (const row of [pair.withItem, pair.without]) {
    expect(row).toMatchObject({ visited: 0, matches: [] });
    expect(row?.error).toBeTruthy();
  }
}

describe("verified fragment effects in the armor solver", () => {
  it("accepts a compatible alternate empty even when the Guardian has unspent points", () => {
    const req = request();
    const sub = equipped();
    sub.sockets[12].plugHash = 330751742;
    const source = abilitySource(inventory(sub), hero.id, req.draft);
    expect(source).toMatchObject({ adjustmentDelta: delta });
    expect(solve({ ...req, abilitySource: source })).toEqual(solve(req));
    sub.sockets[12].plugHash = 3363787531;
    blocked(
      {
        ...req,
        abilitySource: abilitySource(inventory(sub), hero.id, req.draft),
      },
      /equipped subclass/i,
    );
  });

  it("uses saved choices and the current equipped subclass exactly once after a round trip", () => {
    const req = request();
    const entry = snapshot(
      "one",
      req.draft,
      armor,
      hero.id,
      SAMPLE.manifestVersion,
    );
    const [saved] = loadLibrary(JSON.stringify([entry]));
    const { active, gear } = reconcileBuild(saved, inventory());
    expect(gear).toHaveLength(5);
    const expected = plus(values(hero), delta);
    const projected = abilitySearchStatus({ ...req, draft: active });
    if ("error" in projected) throw Error(projected.error);
    expect(projected.adjustmentDelta).toEqual(delta);
    expect(totals(gear, active, projected.offset)).toEqual(expected);
    for (const draft of [req.draft, active]) {
      const result = send({ ...req, draft }).withItem;
      expect(result.matches[0]).toMatchObject({ stats: expected, missing: 40 });
      expect(result).toEqual(solve({ ...req, draft }));
    }
    blocked({ ...req, offset: projected.offset }, /original character/);
  });
  it("rejects stale plan bindings and malformed adjustments at the worker boundary", () => {
    const req = request();
    blocked(
      { ...req, draft: withAbilityDraft(req.draft, { plan: conduction }) },
      /changed/,
    );
    for (const adjustmentDelta of [
      [],
      [0, 0, 0, 0, 0, Infinity],
      [0, 0, 0, 0, 0, 0.5],
    ]) {
      const { character, selection } = req.abilitySource!;
      blocked(
        { ...req, abilitySource: { character, selection, adjustmentDelta } },
        /fragment adjustment/,
      );
    }
  });
  it("removes the delta once the same fragments actually become equipped", () => {
    const first = request();
    const change = plus(values(hero), delta);
    const guardian = {
      ...hero,
      stats: hero.stats.map((s, i) => ({ ...s, value: change[i] })),
    };
    const data = { ...inventory(equipped(hunger)), characters: [guardian] };
    const refreshed = {
      ...first,
      abilitySource: abilitySource(data, hero.id, first.draft),
      offset: armorBaseline(guardian, armor).offset,
    };
    expect(abilitySearchStatus(refreshed)).toMatchObject({
      adjustmentDelta: [0, 0, 0, 0, 0, 0],
    });
    expect(solve(refreshed).matches[0]).toEqual(solve(first).matches[0]);
    expect(solve(request(conduction, hunger)).matches[0].stats).toEqual(
      plus(
        values(hero),
        delta.map((n) => -n),
      ),
    );
  });
  it.each(["stat", "edits", "energy"] as const)(
    "changes the winning combination and both try paths for %s",
    (ranking) => {
      const betterHealth = {
        ...helmet,
        id: "spare",
        itemInstanceId: "spare",
        isEquipped: false,
        location: "vault" as const,
        stats: helmet.stats.map((s) => ({
          ...s,
          value:
            s.value +
            (s.name === "Health" ? 10 : s.name === "Grenade" ? -1 : 0),
        })),
      };
      const req = request();
      const draft = {
        ...req.draft,
        ranking,
        targets: [0, values(hero)[1], 0, 0, 0, 0],
      };
      const compared = {
        ...req,
        draft,
        items: [...armor, betterHealth],
        tryId: betterHealth.id,
      };
      const legacy = { ...compared, draft: withAbilityDraft(draft, null) };
      expect(solve(legacy).matches[0].ids).toContain(helmet.id);
      expect(solve(compared).matches[0].ids).toContain(betterHealth.id);
      const pair = send(compared);
      expect(pair.withItem.matches[0].missing).toBe(0);
      expect(pair.without?.matches[0].missing).toBe(10);
      expect(pair.without?.matches[0].stats).toEqual(plus(values(hero), delta));
    },
  );
  it("honors armor mod costs and locks current gear when pinned", () => {
    const req = request();
    const draft = {
      ...req.draft,
      allowMods: true,
      pins: armor.map((i) => i.id),
    };
    const result = solve({
      ...req,
      draft,
      items: SAMPLE.items.filter((i) => i.kind === "armor"),
    });
    const match = result.matches[0];
    expect(match.ids.sort()).toEqual(draft.pins.slice().sort());
    expect(match.missing).toBeLessThan(40);
    expect(
      totals(armor, { ...draft, mods: match.mods }, plus(req.offset, delta)),
    ).toEqual(match.stats);
  });
  it("uses live perk limits over manual points without treating artifact effects as stat bonuses", () => {
    const req = request();
    const artifact = abilityCatalog.artifacts[2894222926];
    const perk = artifact.tiers[0].perks[0].hash;
    const plan = {
      ...hunger,
      artifact: { artifactHash: artifact.hash, perkHashes: [perk] },
    };
    const pending = withAbilityDraft(req.draft, { plan });
    blocked(
      {
        ...req,
        draft: pending,
        abilitySource: abilitySource(inventory(), hero.id, pending),
      },
      /manual budget/,
    );
    const draft = withAbilityDraft(req.draft, { plan, artifactPoints: 9 });
    const input = {
      ...req,
      draft,
      abilitySource: abilitySource(inventory(), hero.id, draft),
    };
    expect(solve(input)).toEqual(solve(req));
    const artifactProgress = {
      active: { artifactHash: artifact.hash, perkHashes: [] },
      artifactPoints: 0,
      visible: [perk],
    };
    const refresh = () => ({
      ...input,
      abilitySource: abilitySource(
        { ...inventory(), characters: [{ ...hero, artifactProgress }] },
        hero.id,
        draft,
      ),
    });
    blocked(refresh(), /over-budget/);
    artifactProgress.visible = [];
    blocked(refresh(), /hidden-perk/);
  });
});

describe("when a fragment adjustment cannot be established", () => {
  it("does not fall back to a different Guardian, partial sync, missing item or conflicting instance", () => {
    const req = request();
    const data = inventory();
    const subclass = data.items.at(-1)!;
    for (const sync of [
      { ...data, items: armor },
      { ...data, partial: true },
      { ...data, items: [...armor, { ...subclass, characterId: "other" }] },
      { ...data, items: [...armor, { ...subclass, itemInstanceId: null }] },
      {
        ...data,
        items: [...data.items, { ...subclass, id: "2", itemInstanceId: "2" }],
      },
      {
        ...data,
        items: [...data.items, { ...subclass, characterId: "other" }],
      },
      { ...data, characters: [...data.characters, hero] },
    ]) {
      const source = abilitySource(sync, hero.id, req.draft);
      expect(source).toBeUndefined();
      blocked({ ...req, abilitySource: source }, /refresh/i);
    }
    blocked({ ...req, character: "other" }, /refresh/i);
    blocked({ ...req, cls: 1 }, /refresh/i);
  });
  it("requires explicit enabled readings and all empty sockets before comparison", () => {
    const req = request();
    const missing = equipped();
    missing.sockets.pop();
    for (const item of [
      equipped(conduction, true),
      equipped(conduction, false, true),
      missing,
    ]) {
      const source = abilitySource(inventory(item), hero.id, req.draft);
      blocked({ ...req, abilitySource: source }, /equipped subclass/i);
    }
  });
  it("blocks a changed conditional source, invalid plug or wrong class", () => {
    const changed = editPlan(hunger, {
      kind: "socket",
      index: 7,
      plugHash: 3469412969,
    });
    expect(evaluatePlan(changed).stats?.sources[0].conditional).toBe(true);
    blocked(request(changed), /conditional/);
    blocked(
      request({ ...hunger, sockets: { ...hunger.sockets, 8: 42 } }),
      /invalid-plug/,
    );
    blocked(request(createPlan(2240888816)), /wrong-class/);
    const overflow = editPlan(hunger, {
      kind: "socket",
      index: 5,
      plugHash: null,
    });
    blocked(request(overflow), /fragment-overflow/);
    const req = request();
    blocked(
      { ...req, draft: { ...req.draft, abilities: { plan: { version: 2 } } } },
      /unreadable/,
    );
  });
  it("subtracts the old fragments when changing subclass on the same Guardian", () => {
    const req = request(createPlan(3941205951));
    req.draft.priorities = [1, 1, 0, 0, 2, 0];
    req.draft.allowMods = false;
    const expected = [0, -10, 0, 0, -10, 0];
    expect(req.abilitySource).toMatchObject({ adjustmentDelta: expected });
    const result = send(req).withItem;
    expect(result.error).toBeUndefined();
    expect(result.matches[0].stats).toEqual(
      values(hero).map((n, i) => n + expected[i]),
    );
  });
  it("rejects definition drift on either side of a saved plan", () => {
    const req = request();
    blocked(request({ ...hunger, manifestVersion: "old" }), /stale-manifest/);
    req.abilitySource = abilitySource(
      { ...inventory(), manifestVersion: "later" },
      hero.id,
      req.draft,
    );
    blocked(req, /equipped subclass/i);
  });
  it("requires equipped readings for any ranked stat in both worker searches", () => {
    const r = request();
    r.draft.targets = [0, 0, 0, 0, 0, 0];
    r.draft.priorities = [1, 0, 0, 0, 0, 2];
    const items = r.items.map((i) =>
      i.id === helmet.id
        ? { ...i, stats: i.stats.filter((s) => s.name !== "Melee") }
        : i,
    );
    const pair = send({ ...r, items, tryId: helmet.id });
    expect(pair.withItem.error).toMatch(/Melee.*Helmet/);
    expect(pair.without?.error).toBe(pair.withItem.error);
    blocked(
      { ...r, draft: { ...r.draft, priorities: [0, 7, 0, 0, 0, 0] } },
      /priority/,
    );
  });
  it("requires the original target and priority readings even when the numeric offset fallback is zero", () => {
    const req = request();
    const guardian = req.abilitySource!.character;
    guardian.stats = guardian.stats.filter((s) => s.name !== "Melee");
    expect(armorBaseline(guardian, armor).offset).toEqual(req.offset);
    blocked(req, /character stats/i);
    blocked(
      {
        ...req,
        draft: { ...req.draft, targets: [0, 0, 0, 0, 0, 0], priority: 5 },
      },
      /character stats/i,
    );
    const verifiedTargets = {
      ...req,
      draft: { ...req.draft, targets: [0, 90, 0, 0, 0, 0] },
    };
    expect(solve(verifiedTargets).matches.length).toBe(1);
  });
  it("keeps legacy armor-only searches unchanged without subclass data", () => {
    const req = request();
    const draft = baseDraft(armor, hero);
    const before = send({ ...req, draft, abilitySource: undefined });
    expect(before.withItem.matches[0].stats).toEqual(values(hero));
    expect(send({ ...req, draft })).toEqual(before);
    expect(
      send({
        ...req,
        draft: withAbilityDraft(req.draft, null),
        abilitySource: undefined,
      }),
    ).toEqual(send(request(conduction)));
  });
});
