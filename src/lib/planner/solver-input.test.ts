import { expect, it } from "vitest";
import { SAMPLE } from "./sample";
import { adjustment, baseDraft, options, type Item } from "./model";
import { search, type Request } from "./search";
import { sameSearch, solverInput } from "./solver-input";
import { armorPool, searchPool } from "./armor-pool";

const hero = SAMPLE.characters[0];
const items = SAMPLE.items.filter((item) => item.kind === "armor");
const request: Request = {
  items,
  character: hero.id,
  cls: hero.classType,
  draft: baseDraft(items, hero, true),
  excluded: [],
  offset: adjustment(hero, items),
};
const equipped = items.filter((i) => i.isEquipped && i.characterId === hero.id);

function compare(input: Request) {
  const compact = structuredClone(solverInput(input));
  expect(compact.items.map((i) => i.id)).toEqual(input.items.map((i) => i.id));
  const reasons = (rows: ReturnType<typeof searchPool>["rows"]) =>
    rows.map(({ id, reason, restriction, missingStats }) => ({
      id,
      reason,
      restriction,
      missingStats,
    }));
  expect(reasons(searchPool(compact).rows)).toEqual(
    reasons(armorPool(input).rows),
  );
  expect(searchPool(compact).exotics).toEqual(armorPool(input).exotics);
  expect(search(compact)).toEqual(search(input));
}

it("projects every legal stat and tuning option without sharing display tables", () => {
  const withMods = solverInput({
    ...request,
    draft: { ...request.draft, allowMods: true },
  });
  expect(withMods.items.some((i) => options(i, true).length > 1)).toBe(true);
  for (const [i, projected] of withMods.items.entries()) {
    expect(options(projected, true)).toEqual(options(items[i], true));
    expect(projected).not.toHaveProperty("perks");
  }
  expect(solverInput(request).items.every((i) => !i.sockets.length)).toBe(true);
});

it("shares only identical mod alternatives within one worker message", () => {
  const source = equipped.find((i) => i.sockets[0]?.reusablePlugs.length)!;
  const socket = source.sockets[0];
  const plug = socket.reusablePlugs[0];
  const project = (patch: Partial<typeof plug>) => {
    const item = {
      ...source,
      sockets: [
        {
          ...socket,
          reusablePlugs: [plug, { ...plug }, { ...plug, ...patch }],
        },
      ],
    };
    return solverInput({
      ...request,
      items: [item],
      draft: { ...request.draft, allowMods: true },
    }).items[0].sockets[0].reusablePlugs;
  };
  for (const patch of [
    { index: plug.index + 1 },
    { category: "different" },
    { cost: (plug.cost ?? 0) + 1 },
    { changes: { Health: -7 } },
    { canInsert: !plug.canInsert },
    { isEnabled: !plug.isEnabled },
    { isVisible: !plug.isVisible },
  ]) {
    const alternatives = project(patch);
    const [first, copy, changed] = structuredClone(alternatives);
    expect(copy).toBe(first);
    expect(changed).not.toBe(first);
    expect(changed).toMatchObject(patch);
    expect(alternatives[0]).not.toBe(project(patch)[0]);
  }
});

it("keeps ranking, mod choices, Exotic pins and both trial outcomes", () => {
  compare(request);
  const exotic = items.find(
    (i) => i.rarity === "Exotic" && i.classType === hero.classType,
  )!;
  const draft = {
    ...request.draft,
    allowMods: true,
    priorities: [0, 1, 0, 1, 0, 0],
  };
  compare({ ...request, draft, tryId: equipped[0].id });
  compare({
    ...request,
    draft: { ...draft, pins: [exotic.id], exoticHash: exotic.itemHash },
  });
});

it("retains conflicting sightings, missing readings, restrictions and protected copies", () => {
  const [first, second, third, fourth] = equipped;
  const broken: Item[] = [
    ...equipped,
    { ...first, location: "vault", isEquipped: false },
    { ...second, itemInstanceId: third.id },
    { ...fourth, id: "bad", itemInstanceId: "bad", stats: [] },
    {
      ...fourth,
      id: "unlock",
      itemInstanceId: "unlock",
      isEquipped: false,
      state: { ...fourth.state, missingEquipUnlock: true },
    },
  ];
  compare({
    ...request,
    items: broken,
    excluded: [fourth.id],
    tryId: first.id,
  });
});

it("compares all result inputs and displayed gear, skipping unchanged rows", () => {
  expect(sameSearch(request, structuredClone(request))).toBe(true);
  expect(sameSearch(request, { ...request, items: [...items].reverse() })).toBe(
    false,
  );
  expect(sameSearch(request, { ...request, excluded: [items[0].id] })).toBe(
    false,
  );
  expect(sameSearch(request, { ...request, offset: [1, 2, 3, 4, 5, 6] })).toBe(
    false,
  );
  expect(
    sameSearch(request, {
      ...request,
      draft: { ...request.draft, priorities: [1, 1, 0, 0, 0, 0] },
    }),
  ).toBe(false);
  expect(
    sameSearch(request, {
      ...request,
      items: items.map((i, k) => (k ? i : { ...i, name: "Changed" })),
    }),
  ).toBe(false);
});

it("shares identical readings within one message and preserves conflicts", () => {
  const first = equipped[0].stats[0];
  const item = {
    ...equipped[0],
    stats: [
      first,
      { ...first },
      { ...first, name: "other" },
      { ...first, value: first.value + 1 },
      { ...first, hash: first.hash + 1 },
    ],
  };
  const project = () =>
    solverInput({ ...request, items: [item] }).items[0].stats;
  const rows = project();
  const [a, b, ...different] = structuredClone(rows);
  expect(b).toBe(a);
  for (const row of different) expect(row).not.toBe(a);
  expect(rows).toEqual(
    item.stats.map(({ hash, name, value }) => ({ hash, name, value })),
  );
  expect(project()[0]).not.toBe(rows[0]);
});

it("keeps conflicting weapon sightings without copying weapon rolls", () => {
  const item = equipped[0];
  const weapon = { ...item, kind: "weapon" as const };
  const input = {
    ...request,
    items: [...items, weapon],
    draft: { ...request.draft, pins: [item.id], allowMods: true },
  };
  const compact = solverInput(input);
  expect(compact.items.at(-1)).toMatchObject({
    kind: "weapon",
    id: item.id,
    stats: [],
    sockets: [],
  });
  expect(search(compact).withItem.error).toMatch(/pinned/i);
  compare(input);
});

it("shares complete socket and state projections only for equivalent copies", () => {
  const source = equipped.find((i) => i.sockets[0]?.reusablePlugs.length > 1)!;
  const s = source.sockets[0];
  const setBonus = {
    name: "Set A",
    equippedCount: 1,
    requiredForFull: 2,
    perks: [],
  };
  const energy = { capacity: 10, used: 5 };
  const original = { ...source, inspector: { energy, setBonus }, sockets: [s] };
  const copy = {
    ...original,
    state: { ...original.state },
    inspector: { energy: { ...energy }, setBonus: { ...setBonus } },
    sockets: [{ ...s, reusablePlugs: s.reusablePlugs.map((p) => ({ ...p })) }],
  };
  const project = (change: Partial<Item>) =>
    structuredClone(
      solverInput({
        ...request,
        draft: { ...request.draft, allowMods: true },
        items: [original, copy, { ...copy, ...change }],
      }),
    ).items;
  const [a, b] = project({});
  expect(a.sockets).toBe(b.sockets);
  expect(a.sockets[0]).toBe(b.sockets[0]);
  expect(a.state).toBe(b.state);
  expect(a.inspector).toBe(b.inspector);
  for (const socket of [
    { ...s, canInsert: !s.canInsert },
    { ...s, reusablePlugs: s.reusablePlugs.slice(1) },
    { ...s, reusablePlugs: s.reusablePlugs.slice().reverse() },
    {
      ...s,
      reusablePlugs: s.reusablePlugs.map((p, i) =>
        i ? p : { ...p, canInsert: !p.canInsert },
      ),
    },
  ]) {
    const [first, , last] = project({ sockets: [socket] });
    expect(first.sockets[0]).not.toBe(last.sockets[0]);
    expect(
      last.sockets[0].reusablePlugs.map((p) => [p.plugHash, p.canInsert]),
    ).toEqual(socket.reusablePlugs.map((p) => [p.plugHash, p.canInsert]));
  }
  for (const inspector of [
    { energy: { ...energy, capacity: 9 }, setBonus },
    { energy, setBonus: { ...setBonus, name: "Set B" } },
    { energy: null, setBonus },
  ]) {
    const [first, , last] = project({ inspector });
    expect(first.inspector).not.toBe(last.inspector);
    expect(last.inspector).toEqual({
      energy: inspector.energy,
      setBonus: { name: inspector.setBonus.name },
    });
  }
  const [first, , last] = project({
    state: {
      ...original.state,
      missingEquipUnlock: !original.state.missingEquipUnlock,
    },
  });
  expect(first.state.missingEquipUnlock).not.toBe(
    last.state.missingEquipUnlock,
  );
});

it("keeps Exotic labels and omits other display data from the worker", () => {
  const [first, second] = equipped;
  const gear = [
    { ...first, rarity: "Exotic" },
    { ...second, rarity: "Legendary" },
  ];
  const project = () =>
    structuredClone(solverInput({ ...request, items: gear })).items;
  const [exotic, legendary] = project();
  expect(exotic).toMatchObject({ name: first.name, icon: first.icon });
  expect(legendary).not.toHaveProperty("name");
  expect(legendary).not.toHaveProperty("icon");
  expect(exotic.sockets).toBe(legendary.sockets);
  expect(project()[0].sockets).not.toBe(exotic.sockets);
});
