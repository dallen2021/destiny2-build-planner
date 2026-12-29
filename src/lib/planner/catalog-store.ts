import { packCatalog } from "./catalog-wire";
import type { DatabaseSync } from "node:sqlite";
import type { CatalogIndex } from "./catalog-search";
import type { game, Scale } from "./gear";
import type { Item } from "./model";

export type Entry = {
  hash: number;
  name: string;
  type: string;
  kind: "weapon" | "armor";
  icon: string;
  bucket: number;
  rarity: string;
  classType: Item["classType"];
  source?: string;
  flavor?: string;
  art?: string;
  watermark?: string;
  group: number;
  damage?: string;
  ammo?: number;
  values?: (number | null)[];
  sockets: { index: number; role: string; active?: number; pool: number[] }[];
};
export type Snapshot = {
  items: Entry[];
  plugs: typeof game.plugs;
  groups: Record<number, Scale[]>;
  version: string;
};
type Definitions = Pick<Snapshot, "plugs" | "groups">;

// Store the response separately from the detailed rolls. A page lookup never
// reads sockets, and opening one item never parses the complete list.
export function populateStore(
  db: DatabaseSync,
  data: Snapshot,
  index: CatalogIndex,
) {
  const { version, items, plugs, groups } = data;
  if (index.version !== version) throw Error("Catalog version mismatch");
  db.exec(`
    BEGIN;
    CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE items (hash INTEGER PRIMARY KEY, name TEXT, ordinal INTEGER, body TEXT);
  `);
  const meta = db.prepare("INSERT INTO metadata VALUES (?, ?)");
  meta.run("version", version);
  meta.run("index", JSON.stringify(index));
  meta.run("rows1", JSON.stringify(packCatalog(index)));
  meta.run("definitions", JSON.stringify({ plugs, groups }));
  const insert = db.prepare("INSERT INTO items VALUES (?, ?, ?, ?)");
  items.forEach((item, i) =>
    insert.run(item.hash, item.name, i, JSON.stringify(item)),
  );
  db.exec("CREATE INDEX editions ON items(name, ordinal); COMMIT;");
}

export function readStore(db: DatabaseSync, version: string) {
  const metadata = db.prepare("SELECT value FROM metadata WHERE key = ?");
  function get(key: string) {
    const value = metadata.get(key)?.value;
    if (typeof value !== "string") throw Error("Incomplete catalog");
    return value;
  }
  if (get("version") !== version) throw Error("Catalog version mismatch");
  const lookup = db.prepare("SELECT body FROM items WHERE hash = ?");
  const siblings = db.prepare(
    "SELECT body FROM items WHERE name = ? AND hash <> ? ORDER BY ordinal",
  );
  let definitions: Definitions | undefined;
  return {
    indexJSON: (key: "index" | "rows1" = "index") => get(key),
    definitions: () =>
      (definitions ??= JSON.parse(get("definitions")) as Definitions),
    entry(hash: number): Entry | undefined {
      const row = lookup.get(hash);
      if (row) return JSON.parse(row.body as string);
    },
    editions(item: Entry) {
      return siblings
        .all(item.name, item.hash)
        .map((row): Entry => JSON.parse(row.body as string))
        .filter((other) => other.kind === item.kind);
    },
  };
}
