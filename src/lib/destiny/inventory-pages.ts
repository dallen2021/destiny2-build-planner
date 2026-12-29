import { createHash } from "node:crypto";
import { encodeInventory } from "./inventory-wire";
import { pageSize, maxPages, pageKeys } from "./reconcile-inventory";

// The IDs describe the exact JSON the client would receive. They are hints
// from a previous read, never used for identity, authorization or game actions.
// Rebuild the full profile every time. Nothing private is cached on the server.
export function inventoryPages(
  snapshot: Parameters<typeof encodeInventory>[0],
  hint: string | null,
) {
  const { items, plugTable, ...metadata } = encodeInventory(snapshot);
  const count = Math.ceil(items.length / pageSize);
  const reusable = !metadata.partial && count <= maxPages;
  const table = JSON.stringify(plugTable);
  const previous = reusable ? pageKeys(hint) : [];
  const scope = reusable
    ? createHash("sha256")
        .update(
          JSON.stringify([
            "inventory.v2",
            metadata.membershipType,
            metadata.membershipId,
            metadata.manifestVersion,
            metadata.manifestLanguage,
          ]),
        )
        .update(table)
    : null;
  const pages: string[] = [];
  const keys: string[] = [];
  // One identical page proves the entire plug table is already on the client.
  let reuseTable = false;
  for (let page = 0; page < count; page++) {
    const from = page * pageSize;
    if (page) pages.push(",");
    const json = JSON.stringify(items.slice(from, from + pageSize));
    if (scope) {
      // A reference into a different plug table is never interchangeable.
      const key = scope
        .copy()
        .update(String(page))
        .update(json)
        .digest("base64url");
      keys.push(key);
      if (previous[page] === key) {
        reuseTable = true;
        pages.push("null");
        continue;
      }
    }
    pages.push(json);
  }
  // Serialize each large array only once, including on a cold request.
  return new Blob([
    '{"metadata":',
    JSON.stringify(metadata),
    ',"keys":',
    JSON.stringify(keys),
    ',"count":',
    String(items.length),
    ',"pages":[',
    ...pages,
    '],"plugTable":',
    reuseTable ? "null" : table,
    "}",
  ]);
}
