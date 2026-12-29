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
