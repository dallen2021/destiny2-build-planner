import { expect, it } from "vitest";
import { SAMPLE } from "../planner/sample";
import type { DestinyInventoryApiPayload } from "./inventory";
import { encodeInventory } from "./inventory-wire";
import { inventoryPages } from "./inventory-pages";
import {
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
) =>
  JSON.parse(
    await inventoryPages(
      snapshot,
      inventoryHeaders(prior)[pageHeader] ?? null,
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
