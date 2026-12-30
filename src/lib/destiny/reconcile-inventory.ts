import type { NormalizedPlug } from "./inventory";
import { decodeInventory, type EncodedInventory } from "./inventory-wire";

// v3 verifies each page with just the plugs it uses. Keep accepting
// ordinary JSON, compact v1 and global-table v2 during rolling deploys.
export const independentPageAccept = "application/vnd.d2bp.inventory.v3+json";
export const pageAccept = "application/vnd.d2bp.inventory.v2+json";
export const pageHeader = "X-D2BP-Pages";
export const pageSize = 64;
export const maxPages = 32; // Keep the request header under 1.5 KB.

type Inventory = ReturnType<typeof decodeInventory>;
type Paged = {
  metadata: Omit<Inventory, "items">;
  keys: string[];
  count: number;
  pages: (EncodedInventory["items"] | null)[];
  plugTable: EncodedInventory["plugTable"] | null;
  tableKey?: string;
  pagePlugs?: (number[] | null)[];
};

// One accepted snapshot per mounted planner. Never persist or cache it globally.
export type InventorySync = {
  data: Inventory;
  keys: string[];
  table?: EncodedInventory["plugTable"];
  tableKey?: string;
};

const validKey = (key: string) =>
  typeof key === "string" && /^[a-zA-Z0-9_-]{43}$/.test(key);

export function pageKeys(header: string | null, independent = false) {
  const limit = maxPages + Number(independent);
  if (!header || header.length > 44 * limit) return [];
  const keys = header.split(".");
  return keys.length <= limit && keys.every(validKey) ? keys : [];
}

export function inventoryHeaders(previous?: InventorySync) {
  const keys = previous?.keys;
  const prefix = previous?.tableKey ? previous.tableKey + "." : "";
  return {
    Accept: independentPageAccept,
    ...(keys?.length && { [pageHeader]: prefix + keys.join(".") }),
  };
}

function invalid(): never {
  throw Error("Incomplete inventory. Refresh to try again.");
}

// Only the caller's accepted in-memory snapshot may satisfy a page reference.
// Copy all other fields (including actions and loadout protections) from now.
export function reconcileInventory(
  input: Paged | Parameters<typeof decodeInventory>[0],
  previous?: InventorySync,
): InventorySync {
  if (!("pages" in input)) return { data: decodeInventory(input), keys: [] };
  const { metadata, keys, count, pages, tableKey, pagePlugs } = input;
  const independent = tableKey !== undefined || pagePlugs !== undefined;
  const plugTable =
    input.plugTable === null ? previous?.table : input.plugTable;
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !Array.isArray(pages) ||
    pages.length !== Math.ceil(count / pageSize) ||
    !Array.isArray(keys) ||
    !Array.isArray(plugTable) ||
    (independent
      ? !tableKey ||
        !validKey(tableKey) ||
        !keys.length ||
        !Array.isArray(pagePlugs) ||
        pagePlugs.length !== pages.length
      : pages.includes(null) !== (input.plugTable === null)) ||
    (keys.length &&
      (metadata.partial ||
        keys.length !== pages.length ||
        keys.length > maxPages ||
        !keys.every(validKey)))
  )
    invalid();
  const prior = previous?.data;
  const same =
    prior &&
    !prior.partial &&
    !metadata.partial &&
    prior.membershipId === metadata.membershipId &&
    prior.membershipType === metadata.membershipType &&
    prior.manifestVersion === metadata.manifestVersion &&
    prior.manifestLanguage === metadata.manifestLanguage;
  if (
    independent &&
    input.plugTable === null &&
    (!same || previous?.tableKey !== tableKey)
  )
    invalid();
  // Avoid walking every old item or rebuilding the board on an exact
  // repeat. Validate every key even when no rows need decoding. Character
  // data (including loadouts and artifact progress) may change on its own.
  if (same && count === prior.items.length && pages.every((p) => p === null)) {
    for (let i = 0; i < pages.length; i++) {
      if (
        pages[i] !== null ||
        !keys[i] ||
        previous?.keys[i] !== keys[i] ||
        (pagePlugs && pagePlugs[i] !== null)
      )
        invalid();
    }
    const characters =
      JSON.stringify(metadata.characters) === JSON.stringify(prior.characters)
        ? prior.characters
        : metadata.characters;
    return {
      data: { ...metadata, characters, items: prior.items },
      keys,
      tableKey,
      table: keys.length ? plugTable : undefined,
    };
  }
  const items: Inventory["items"] = [];
  const alternatives = new Map<NormalizedPlug, NormalizedPlug>();
  for (const [page, rows] of pages.entries()) {
    const start = page * pageSize;
    const size = Math.min(pageSize, count - start);
    if (rows === null) {
      if (
        !same ||
        !keys[page] ||
        (pagePlugs && pagePlugs[page] !== null) ||
        previous?.keys[page] !== keys[page] ||
        Math.min(pageSize, prior.items.length - start) !== size
      )
        invalid();
      for (let i = start; i < start + size; i++) items.push(prior.items[i]);
    } else {
      if (!Array.isArray(rows) || rows.length !== size) invalid();
      let table = plugTable;
      if (pagePlugs) {
        const refs = pagePlugs[page];
        if (!Array.isArray(refs)) invalid();
        table = refs.map((index) => {
          if (!Number.isSafeInteger(index) || index < 0 || !plugTable[index])
            invalid();
          return plugTable[index];
        });
      }
      items.push(
        ...decodeInventory(
          { ...metadata, items: rows, plugTable: table },
          alternatives,
        ).items,
      );
    }
  }
  return {
    data: { ...metadata, items },
    keys,
    tableKey,
    table: keys.length ? plugTable : undefined,
  };
}
