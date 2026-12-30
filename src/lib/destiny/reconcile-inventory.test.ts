import { expect, it } from "vitest";
import { SAMPLE } from "../planner/sample";
import type { DestinyInventoryApiPayload } from "./inventory";
import { encodeInventory } from "./inventory-wire";
import { inventoryPages } from "./inventory-pages";
import {
  independentPageAccept,
  inventoryHeaders,
  pageHeader,
  pageKeys,
  pageSize,
  reconcileInventory,
  type InventorySync,
} from "./reconcile-inventory";

function fixture() {
  const item = SAMPLE.items.find(
    (i) => i.kind === "armor" && i.sockets.length,
  )!;
  const items = Array.from({ length: pageSize * 2 + 1 }, (_, index) => {
    const id = String(9007199254740992n + BigInt(index));
    // Only encode normalizer-style aliases to installed sockets.
    return {
      ...item,
      id,
      itemInstanceId: id,
      perks: [item.sockets[0]],
      masterwork: null,
      ornament: null,
    };
  });
  return {
    items,
    characters: SAMPLE.characters,
    currencies: [],
    vaultSummary: { itemCount: items.length },
    postmasterSummary: { itemCount: 0, quantity: 0 },
    membershipType: 3,
    membershipId: "one",
    manifestVersion: "one",
    manifestLanguage: "en",
    partial: false,
    fetchedAt: "first",
    mintedAt: null,
    itemActions: "off",
    loadoutItems: ["protected"],
    definitionSource: "manifest",
    manifestDefinitionCount: 1,
    manifestMissingDefinitionCount: 0,
  } satisfies Omit<
    DestinyInventoryApiPayload,
    "armor" | "weapons" | "postmasterItems"
  >;
}
const wire = async (
  snapshot: Parameters<typeof inventoryPages>[0],
  prior?: InventorySync,
  independent = false,
) =>
  JSON.parse(
    await inventoryPages(
      snapshot,
      inventoryHeaders(prior)[pageHeader] ?? null,
      independent,
    ).text(),
  );
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

it("reuses the exact item array on repeat and only replaces a modified page", async () => {
  const data = fixture();
  const first = reconcileInventory(await wire(data));
  expect(first.data).toEqual(json(data));
  const fresh = { ...data, fetchedAt: "second", loadoutItems: null };
  const same = await wire(fresh, first);
  expect(same.pages).toEqual([null, null, null]);
  expect(same.plugTable).toBeNull();
  expect(JSON.stringify(same).length).toBeLessThan(
    JSON.stringify(data).length / 10,
  );
  const second = reconcileInventory(same, first);
  expect(second.data.items).toBe(first.data.items);
  expect(second.data.characters).toBe(first.data.characters);
  const characters = structuredClone(data.characters);
  characters[0].light = (characters[0].light ?? 0) + 1;
  const progress = reconcileInventory(
    await wire({ ...fresh, characters }, second),
    second,
  );
  expect(progress.data.items).toBe(second.data.items);
  expect(progress.data.characters).not.toBe(second.data.characters);
  expect(progress.data.characters[0].light).toBe(characters[0].light);
  expect(second.data.loadoutItems).toBeNull();
  expect(second.data.fetchedAt).toBe("second");
  data.items[pageSize].state = {
    ...data.items[pageSize].state,
    locked: !data.items[pageSize].state.locked,
  };
  const changed = await wire(data, second);
  expect(changed.plugTable).toBeNull();
  expect(changed.pages.map(Array.isArray)).toEqual([false, true, false]);
  const next = reconcileInventory(changed, second);
  expect(next.data).toEqual(json(data));
  expect(next.data.items[0]).toBe(first.data.items[0]);
  expect(next.data.items[pageSize]).not.toBe(first.data.items[pageSize]);
  expect(next.data.items[pageSize * 2]).toBe(first.data.items[pageSize * 2]);
  expect(next.data.items[pageSize].perks[0]).toBe(
    next.data.items[pageSize].sockets[0],
  );
  data.items.pop();
  expect(reconcileInventory(await wire(data, next), next).data).toEqual(
    json(data),
  );
  data.items.reverse();
  expect(reconcileInventory(await wire(data, next), next).data).toEqual(
    json(data),
  );
});

it("forces a fresh read on table, scope and coverage changes", async () => {
  const data = fixture();
  const first = reconcileInventory(await wire(data));
  for (const change of [
    { membershipId: "two" },
    { membershipType: 1 },
    { manifestVersion: "two" },
    { manifestLanguage: "fr" },
    { partial: true },
  ]) {
    const pages = await wire({ ...data, ...change }, first);
    expect(pages.pages.every(Array.isArray)).toBe(true);
  }
  data.items[0].sockets[0].canInsert = !data.items[0].sockets[0].canInsert;
  const newTable = await wire(data, first);
  expect(newTable.pages.every(Array.isArray)).toBe(true);
  expect(reconcileInventory(newTable, first).data).toEqual(json(data));
});

it("rejects absent, mismatched, badly scoped or truncated page references", async () => {
  const data = fixture();
  const first = reconcileInventory(await wire(data));
  const repeat = await wire(data, first);
  expect(() => reconcileInventory(repeat)).toThrow(/Incomplete/);
  expect(() => reconcileInventory({ ...repeat, keys: [] }, first)).toThrow();
  expect(() =>
    reconcileInventory({ ...repeat, count: repeat.count + 1 }, first),
  ).toThrow();
  expect(() => reconcileInventory({ ...repeat, pages: [] }, first)).toThrow();
  expect(() =>
    reconcileInventory({ ...repeat, keys: [...repeat.keys].reverse() }, first),
  ).toThrow();
  expect(() =>
    reconcileInventory(
      { ...repeat, metadata: { ...repeat.metadata, membershipId: "other" } },
      first,
    ),
  ).toThrow();
  expect(pageKeys(".".repeat(50000))).toEqual([]);
  expect(pageKeys("a".repeat(42))).toEqual([]);
  expect(() =>
    reconcileInventory({ ...repeat, plugTable: [] }, first),
  ).toThrow();
  expect(() =>
    reconcileInventory(repeat, { ...first, table: undefined }),
  ).toThrow();
  const initial = await wire(data);
  initial.pages[0][0].sockets[0][0] = 999999;
  expect(() => reconcileInventory(initial, first)).toThrow();
});

it("accepts older deployments and never uses an old page key after fallback", () => {
  const data = fixture();
  for (const raw of [json(data), json(encodeInventory(data))]) {
    const current = reconcileInventory(raw);
    expect(current.data).toEqual(json(data));
    expect(inventoryHeaders(current)).not.toHaveProperty(pageHeader);
  }
});

it("only sends the affected page when a plug shifts shared table positions", async () => {
  const data = fixture();
  const raw = json(data);
  const initial = await wire(data, undefined, true);
  const first = reconcileInventory(initial);
  expect(first.data).toEqual(raw);
  expect(inventoryHeaders(first).Accept).toBe(independentPageAccept);
  expect(inventoryHeaders(first)[pageHeader]).toHaveLength(44 * 4 - 1);
  // Change only the first piece, keeping the original socket on every other
  // copy. Later pages will now address different global table positions.
  const item = structuredClone(data.items[0]);
  item.sockets[0].isEnabled = !item.sockets[0].isEnabled;
  data.items[0] = item;
  const delta = await wire(data, first, true);
  expect(delta.plugTable).not.toBeNull();
  expect(delta.pages.map(Array.isArray)).toEqual([true, false, false]);
  expect(delta.pagePlugs.slice(1)).toEqual([null, null]);
  const next = reconcileInventory(delta, first);
  expect(next.data).toEqual(json(data));
  expect(next.data.items[pageSize]).toBe(first.data.items[pageSize]);
  expect(first.data).toEqual(raw);
  // A state-only change can safely reuse the new table on the next read.
  const last = data.items.at(-1)!;
  last.state = { ...last.state, locked: !last.state.locked };
  const update = await wire(data, next, true);
  expect(update.plugTable).toBeNull();
  expect(update.pages.map(Array.isArray)).toEqual([false, false, true]);
  expect(reconcileInventory(update, next).data).toEqual(json(data));
  expect(() => reconcileInventory(update, first)).toThrow(/Incomplete/);
  expect(() =>
    reconcileInventory({ ...delta, plugTable: null }, first),
  ).toThrow(/Incomplete/);
});

it("never borrows independently indexed pages or tables from an incompatible refresh", async () => {
  const data = fixture();
  const first = reconcileInventory(await wire(data, undefined, true));
  const repeat = await wire(data, first, true);
  expect(repeat.pages).toEqual([null, null, null]);
  expect(repeat.plugTable).toBeNull();
  expect(reconcileInventory(repeat, first).data.items).toBe(first.data.items);
  for (const patch of [
    { membershipId: "other" },
    { membershipType: 1 },
    { manifestVersion: "other" },
    { manifestLanguage: "it" },
    { partial: true },
  ]) {
    const fresh = await wire({ ...data, ...patch }, first, true);
    expect(fresh.plugTable).not.toBeNull();
    expect(fresh.pages.every(Array.isArray)).toBe(true);
    expect(reconcileInventory(fresh, first).data).toEqual(
      json({ ...data, ...patch }),
    );
    expect(() =>
      reconcileInventory(
        { ...repeat, metadata: { ...repeat.metadata, ...patch } },
        first,
      ),
    ).toThrow(/Incomplete/);
  }
  const legacy = reconcileInventory(await wire(data));
  expect((await wire(data, legacy, true)).pages.every(Array.isArray)).toBe(
    true,
  );
  expect((await wire(data, first)).pages.every(Array.isArray)).toBe(true);
  for (const patch of [
    { pagePlugs: [] },
    { tableKey: "broken" },
    { pagePlugs: [[0], null, null] },
    { keys: repeat.keys.slice(1) },
  ])
    expect(() => reconcileInventory({ ...repeat, ...patch }, first)).toThrow(
      /Incomplete/,
    );
  const broken = await wire(data, undefined, true);
  broken.pagePlugs[0][0] = 999999;
  expect(() => reconcileInventory(broken)).toThrow(/Incomplete/);
});

it("shares exact alternatives across pages even when local plug numbers collide", async () => {
  const data = fixture();
  const socket = data.items[0].sockets.findIndex(
    (s) => s.reusablePlugs.length > 0,
  );
  expect(socket).toBeGreaterThanOrEqual(0);
  const changed = structuredClone(data.items[pageSize]);
  const variant = changed.sockets[socket].reusablePlugs[0];
  variant.canInsert = !variant.canInsert;
  data.items[pageSize] = changed;
  for (const independent of [false, true]) {
    const response = await wire(data, undefined, independent);
    const { items } = reconcileInventory(response).data;
    const choices = (i: number) => items[i].sockets[socket].reusablePlugs;
    expect(choices(0)[0]).toBe(choices(pageSize * 2)[0]);
    expect(choices(0)[0]).toBe(choices(pageSize + 1)[0]);
    expect(choices(0)).not.toBe(choices(pageSize * 2));
    expect(choices(pageSize)[0]).toEqual(json(variant));
    expect(choices(pageSize)[0]).not.toBe(choices(0)[0]);
    expect(choices(pageSize)[0].canInsert).not.toBe(choices(0)[0].canInsert);
    expect(Object.isFrozen(choices(0)[0])).toBe(true);
    expect(
      reconcileInventory(response).data.items[0].sockets[socket]
        .reusablePlugs[0],
    ).not.toBe(choices(0)[0]);
  }
});
