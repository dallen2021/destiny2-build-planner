import { decodeInventory, type EncodedInventory } from "./inventory-wire";

// v2 is opt-in. Both earlier formats still work during a rolling deployment.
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
};

// One accepted snapshot per mounted planner. Never persist or cache it globally.
export type InventorySync = {
  data: Inventory;
  keys: string[];
  table?: EncodedInventory["plugTable"];
};

const validKey = (key: string) =>
  typeof key === "string" && /^[a-zA-Z0-9_-]{43}$/.test(key);

export function pageKeys(header: string | null) {
  if (!header || header.length > 44 * maxPages) return [];
  const keys = header.split(".");
  return keys.length <= maxPages && keys.every(validKey) ? keys : [];
}

export function inventoryHeaders(previous?: InventorySync) {
  return {
    Accept: pageAccept,
    ...(previous?.keys.length && { [pageHeader]: previous.keys.join(".") }),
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
  const { metadata, keys, count, pages } = input;
  const plugTable =
    input.plugTable === null ? previous?.table : input.plugTable;
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !Array.isArray(pages) ||
    pages.length !== Math.ceil(count / pageSize) ||
    !Array.isArray(keys) ||
    !Array.isArray(plugTable) ||
    pages.includes(null) !== (input.plugTable === null) ||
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
  const items: Inventory["items"] = [];
  for (const [page, rows] of pages.entries()) {
    const start = page * pageSize;
    const size = Math.min(pageSize, count - start);
    if (rows === null) {
      if (
        !same ||
        !keys.length ||
        previous?.keys[page] !== keys[page] ||
        Math.min(pageSize, prior.items.length - start) !== size
      )
        invalid();
      for (let i = start; i < start + size; i++) items.push(prior.items[i]);
    } else {
      if (!Array.isArray(rows) || rows.length !== size) invalid();
      items.push(
        ...decodeInventory({ ...metadata, items: rows, plugTable }).items,
      );
    }
  }
  const unchanged =
    same && count === prior.items.length && pages.every((p) => p === null);
  return {
    data: { ...metadata, items: unchanged ? prior.items : items },
    keys,
    table: keys.length ? plugTable : undefined,
  };
}
