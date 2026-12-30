import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../../app/api/destiny/catalog/route";
import { catalogIndex, catalogVersion } from "./catalog";
import { createCatalogSearch } from "./catalog-search";
import { mapCatalog, packCatalog } from "./catalog-wire";

function get(query: string) {
  return GET(
    new NextRequest("https://example.test/api/destiny/catalog?" + query),
  );
}
const pinned = "index=" + encodeURIComponent(catalogVersion);

it("keeps editions, item data, socket order and legacy responses intact", async () => {
  const base = catalogIndex();
  const response = get(pinned + "&format=rows1");
  expect(response.headers.get("cache-control")).toContain("immutable");
  const packed = await response.json();
  expect(packed.format).toBe("rows1");
  const rows = mapCatalog(packed, (item, sockets) => ({
    ...item,
    pools: sockets,
  }));
  expect(JSON.stringify(rows)).toBe(JSON.stringify(base.items));
  const normal = createCatalogSearch(base);
  const compact = createCatalogSearch(packed);
  for (const q of [
    "",
    "Trust",
    "type:hand-cannon",
    "element:solar",
    "class:Hunter",
    "slot:Helmet",
    "hash:810474118",
  ]) {
    for (const perks of [
      [],
      ["Rapid Hit"],
      ["Rapid Hit", "Explosive Payload"],
    ]) {
      expect(compact(q, perks, "", 2, 15)).toEqual(normal(q, perks, "", 2, 15));
    }
  }
  expect(await get(pinned).text()).toBe(JSON.stringify(base));
  expect(get("index=stale&format=rows1").status).toBe(409);
  for (const bad of [
    "format=rows1",
    pinned + "&format=wrong",
    pinned + "&format=rows1&format=rows1",
  ]) {
    const error = get(bad);
    expect(error.status).toBe(400);
    expect(error.headers.get("cache-control")).toBe("no-store");
  }
});

it("supports other icon paths and repeated sockets and rejects invalid rows", () => {
  const base = catalogIndex();
  const first = {
    ...base.items[0],
    icon: "/new.png",
    watermark: undefined,
    pools: [0, 0],
  };
  const packed = packCatalog({
    ...base,
    items: [first, { ...first, hash: 1 }],
  });
  expect(packed.labels).toHaveLength(1);
  const search = createCatalogSearch(packed);
  expect(search("", [], "").results.map((r) => r.icon)).toEqual([
    "/new.png",
    "/new.png",
  ]);
  packed.rows[0][2] = -1;
  expect(() => createCatalogSearch(packed)).toThrow();
});

it("narrows typed searches across pages and resets for wider terms, other fields and different perk sockets", () => {
  const index = packCatalog(catalogIndex());
  const cached = createCatalogSearch(index, { refine: true });
  const scan = createCatalogSearch(index);
  const queries: [string, string[], string][] = [
    ["tr", [], ""],
    ["trust", [], ""],
    ["trustee", [], ""],
    ["trust", [], "weapon"],
    ["type", [], "weapon"],
    ["type:", [], "weapon"],
    ["type:hand", [], "weapon"],
    ["type:hand", ["Rap"], "weapon"],
    ["type:hand", ["Rapid Hit"], "weapon"],
    ["hand type:hand", ["Rapid Hit", "Firefly"], "weapon"],
    ["type:hand", ["Firefly", "Firefly"], "weapon"],
    ["", ["Firefly"], "weapon"],
    ["", ["Firefly"], ""],
    ["", [], "armor"],
    ["helmet", [], "armor"],
    ["class:hunter helmet", [], "armor"],
    ["helmet class:hunter", [], "armor"],
    ["", [], ""],
    ["d.a.", [], ""],
    ["D.A.R.C.I.", [], ""],
    ["810474118", [], ""],
  ];
  for (const args of queries) {
    expect(cached(...args, 1, 3)).toEqual(scan(...args, 1, 3));
    expect(cached(...args, 0, 40)).toEqual(scan(...args, 0, 40));
  }
});
