import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import {
  populateStore,
  readStore,
  type Entry,
  type Snapshot,
} from "./catalog-store";

const entry: Entry = {
  hash: 0xffffffff,
  name: "A Guardian's weapon",
  kind: "weapon",
  type: "Hand Cannon",
  bucket: 2465295065,
  icon: "/item",
  rarity: "Legendary",
  classType: 3,
  group: 0,
  sockets: [],
};
const snapshot: Snapshot = {
  version: "one",
  items: [
    entry,
    { ...entry, hash: 30 },
    { ...entry, hash: 20, kind: "armor" },
    { ...entry, hash: 10 },
    { ...entry, hash: 5, name: "Another weapon" },
  ],
  plugs: {},
  groups: {},
};
const index = { version: "one", items: [], pools: [] };

it("keeps unsigned hashes and manifest order, excluding the same name in another kind", () => {
  const db = new DatabaseSync(":memory:");
  try {
    populateStore(db, snapshot, index);
    const store = readStore(db, "one");
    expect(store.entry(0xffffffff)).toEqual(entry);
    expect(store.entry(-1)).toBeUndefined();
    expect(store.editions(entry).map((item) => item.hash)).toEqual([30, 10]);
    expect(store.indexJSON()).toBe(JSON.stringify(index));
    expect(store.definitions()).toBe(store.definitions());
  } finally {
    db.close();
  }
});

it("keeps the public index and unrelated rolls independent of detail parsing", () => {
  const db = new DatabaseSync(":memory:");
  try {
    populateStore(db, snapshot, index);
    db.exec("UPDATE items SET body = 'invalid' WHERE hash = 5");
    db.exec("DELETE FROM metadata WHERE key = 'definitions'");
    const store = readStore(db, "one");
    expect(store.indexJSON()).toBe(JSON.stringify(index));
    expect(store.entry(entry.hash)).toEqual(entry);
    expect(store.editions(entry)).toHaveLength(2);
    expect(() => store.definitions()).toThrow("Incomplete catalog");
  } finally {
    db.close();
  }
});

it("rejects stale artifacts during generation and on first read", () => {
  const db = new DatabaseSync(":memory:");
  try {
    expect(() =>
      populateStore(db, snapshot, { ...index, version: "old" }),
    ).toThrow("version mismatch");
    populateStore(db, snapshot, index);
    expect(() => readStore(db, "two")).toThrow("version mismatch");
  } finally {
    db.close();
  }
});
