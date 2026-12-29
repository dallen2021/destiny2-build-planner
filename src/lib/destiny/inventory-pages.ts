import { createHash } from "node:crypto";
import { encodeInventory } from "./inventory-wire";
import { pageSize, maxPages, pageKeys } from "./reconcile-inventory";

// The IDs describe the exact JSON the client would receive. They are hints
// from a previous read, never used for identity, authorization or game actions.
// Rebuild the full profile every time. Nothing private is cached on the server.
export function inventoryPages(
  snapshot: Parameters<typeof encodeInventory>[0],
  hint: string | null,
  independent = false,
) {
  const { items, plugTable, ...metadata } = encodeInventory(snapshot);
  const count = Math.ceil(items.length / pageSize);
  const reusable = !metadata.partial && count <= maxPages;
  const local = independent && reusable && count > 0;
  const serialized = local ? plugTable.map((plug) => JSON.stringify(plug)) : [];
  const table = local
    ? "[" + serialized.join(",") + "]"
    : JSON.stringify(plugTable);
  const previous = reusable ? pageKeys(hint, local) : [];
  const scope = reusable
    ? createHash("sha256")
        .update(
          JSON.stringify([
            local ? "inventory.v3" : "inventory.v2",
            metadata.membershipType,
            metadata.membershipId,
            metadata.manifestVersion,
            metadata.manifestLanguage,
          ]),
        )
        .update(local ? "" : table)
    : null;
  const tableKey =
    local && scope
      ? scope.copy().update("table").update(table).digest("base64url")
      : undefined;
  const pagePlugs: (number[] | null)[] = [];
  const pages: string[] = [];
  const keys: string[] = [];
  // In v2 one matching page proves the table is unchanged. In v3 a
  // different page can introduce new plugs, so check the table separately.
  let reuseTable = local && previous.shift() === tableKey;
  for (let page = 0; page < count; page++) {
    const from = page * pageSize;
    if (page) pages.push(",");
    const rows = items.slice(from, from + pageSize);
    const refs: number[] = [];
    if (local) {
      // Only touch the encoder's new reference arrays. Number plugs in
      // page order so a new plug on page 0 cannot shift IDs on page 1.
      const ids = new Map<number, number>();
      for (const item of rows)
        for (const socket of item.sockets) {
          for (let i = 0; i < socket.length; i++) {
            const id = socket[i];
            let position = ids.get(id);
            if (position === undefined) {
              ids.set(id, (position = refs.length));
              refs.push(id);
            }
            socket[i] = position;
          }
        }
    }
    const json = JSON.stringify(rows);
    if (scope) {
      const content = scope.copy().update(String(page));
      if (local)
        content.update("[" + refs.map((i) => serialized[i]).join(",") + "]");
      const key = content.update(json).digest("base64url");
      keys.push(key);
      if (previous[page] === key) {
        if (local) pagePlugs.push(null);
        else reuseTable = true;
        pages.push("null");
        continue;
      }
    }
    if (local) pagePlugs.push(refs);
    pages.push(json);
  }
  // Serialize each large array only once, including on a cold request.
  return new Blob([
    '{"metadata":',
    JSON.stringify(metadata),
    ',"keys":',
    JSON.stringify(keys),
    ...(local
      ? [
          ',"tableKey":',
          JSON.stringify(tableKey),
          ',"pagePlugs":',
          JSON.stringify(pagePlugs),
        ]
      : []),
    ',"count":',
    String(items.length),
    ',"pages":[',
    ...pages,
    '],"plugTable":',
    reuseTable ? "null" : table,
    "}",
  ]);
}
