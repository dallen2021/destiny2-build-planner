import { describe, expect, it, vi } from "vitest";
import * as catalog from "@/lib/planner/catalog";
import { NextRequest } from "next/server";
import {
  catalogIndex,
  catalogSearch,
  catalogVersion,
} from "@/lib/planner/catalog";
import {
  createCatalogSearch,
  type CatalogIndex,
} from "@/lib/planner/catalog-search";
import { GET } from "./route";

const request = (query: string) =>
  GET(new NextRequest("https://example.test/api/destiny/catalog?" + query));
const version = encodeURIComponent(catalogVersion);
const cache = (res: Response) => res.headers.get("cache-control");
describe("public catalog route", () => {
  it("serves independent streams and headers from the pinned index", async () => {
    const first = request("index=" + version);
    const second = request("index=" + version);
    first.headers.set("x-request-test", "only here");
    expect(second.headers.has("x-request-test")).toBe(false);
    expect(second.headers.get("content-type")).toBe("application/json");
    const [one, two] = await Promise.all([first.text(), second.text()]);
    expect(one === two).toBe(true);
    expect(one === JSON.stringify(catalogIndex())).toBe(true);
    expect(request("index=stale").status).toBe(409);
    expect((await request("index=" + version).text()) === one).toBe(true);
  });

  it("serves only searchable definitions and a shared pool dictionary at the pinned version", async () => {
    const res = request("index=" + version);
    expect(res.status).toBe(200);
    expect(cache(res)).toContain("immutable");
    expect(res.headers.has("set-cookie")).toBe(false);
    const raw = await res.text();
    // Leave headroom below the Vercel function response limit.
    expect(Buffer.byteLength(raw)).toBeLessThan(4_500_000);
    const index: CatalogIndex = JSON.parse(raw);
    expect(index.version).toBe(catalogVersion);
    expect(index.items.length).toBe(catalogSearch("", [], "", 0).count);
    expect(
      index.items.every((i) =>
        Object.keys(i).every((k) =>
          [
            "hash",
            "name",
            "kind",
            "icon",
            "type",
            "slot",
            "damage",
            "rarity",
            "classType",
            "ammo",
            "watermark",
            "pools",
          ].includes(k),
        ),
      ),
    ).toBe(true);
    expect(
      createCatalogSearch(index)(
        "810474118",
        ["Firefly", "Explosive Payload"],
        "weapon",
      ).results.map((i) => i.hash),
    ).toEqual([810474118]);
  });
  it("only gives a long lifetime to matching, available versioned detail", async () => {
    const pinned = request("hash=2850664015&version=" + version);
    const plain = request("hash=2850664015");
    expect(cache(pinned)).toContain("immutable");
    expect(cache(plain)).not.toContain("immutable");
    expect(await pinned.json()).toEqual(await plain.json());
    const missing = request("hash=0&version=" + version);
    expect(missing.status).toBe(404);
    expect(cache(missing)).toBe("no-store");
  });
  it.each(["index=old", "index=", "hash=810474118&version=old"])(
    "does not serve current bytes under stale %s",
    (q) => {
      const response = request(q);
      expect(response.status).toBe(409);
      expect(cache(response)).toBe("no-store");
    },
  );
  it("keeps the old page size and supports smaller and larger pages", async () => {
    for (const n of [undefined, 1, 80, 120, 200]) {
      const res = request("kind=armor&offset=7" + (n ? "&limit=" + n : ""));
      const page = await res.json();
      expect(page.results).toHaveLength(n ?? 40);
      expect(page).toEqual(catalogSearch("", [], "armor", 7, n));
      expect(cache(res)).not.toContain("immutable");
    }
  });
  it.each([
    "limit=201",
    "limit=0",
    "limit=-1",
    "limit=1.5",
    "limit=1e2",
    "limit=1&limit=2",
    "offset=-1",
    "offset=Infinity",
    "hash=abc",
    "version=old",
    "hash=810474118&index=" + version,
    "index=old&index=" + version,
  ])("rejects invalid or ambiguous %s", (q) => {
    const response = request(q);
    expect(response.status).toBe(400);
    expect(cache(response)).toBe("no-store");
  });
});

it("reuses only public detail bytes with independent streams and cache policies", async () => {
  const lookup = vi.spyOn(catalog, "catalogDetail");
  try {
    const first = request("hash=810474118&version=" + version);
    first.headers.set("x-local", "one");
    const again = request("hash=810474118");
    expect(again.headers.has("x-local")).toBe(false);
    expect(again.headers.get("content-type")).toBe("application/json");
    expect(cache(again)).not.toContain("immutable");
    expect(cache(first)).toContain("immutable");
    expect(await first.json()).toEqual(await again.json());
    expect(request("hash=810474118&version=old").status).toBe(409);
    expect(lookup).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 2; i++) expect(request("hash=0").status).toBe(404);
    expect(lookup).toHaveBeenCalledTimes(3);
  } finally {
    lookup.mockRestore();
  }
});

it("evicts cold details by recency and size, and skips oversized bodies", () => {
  const sample = catalog.catalogDetail(810474118)!;
  const lookup = vi.spyOn(catalog, "catalogDetail");
  const get = (id: number) => request("hash=" + (4000000000 + id));
  try {
    lookup.mockReturnValue({
      ...sample,
      item: { ...sample.item, sockets: [] },
    });
    for (let i = 0; i < 64; i++) get(i);
    get(0);
    get(64);
    expect(lookup).toHaveBeenCalledTimes(65);
    get(0);
    get(1);
    expect(lookup).toHaveBeenCalledTimes(66);
    lookup.mockReturnValue({ ...sample, source: "x".repeat(1_100_000) });
    get(65);
    get(66);
    get(65);
    expect(lookup).toHaveBeenCalledTimes(69);
    lookup.mockReturnValue({ ...sample, source: "x".repeat(2_100_000) });
    expect(get(67).status).toBe(200);
    expect(get(67).status).toBe(200);
    get(65);
    expect(lookup).toHaveBeenCalledTimes(71);
  } finally {
    lookup.mockRestore();
  }
});
