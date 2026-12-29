import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../../app/api/destiny/catalog/route";
import { catalogDetail, catalogIndex, catalogSearch } from "./catalog";
import {
  catalogQuery,
  createCatalogSearch,
  type CatalogIndex,
} from "./catalog-search";

function find(q: string, perks: string[] = [], kind = "") {
  return catalogSearch(q, perks, kind, 0).results.map((r) => r.hash);
}

describe("Database lookup", () => {
  it("combines fields in any order and ignores name punctuation", () => {
    expect(find("solar hand cannon")).toContain(810474118);
    expect(find("cannon type:hand-cannon element:solar slot:energy")).toContain(
      810474118,
    );
    expect(find("class:hunter helmet exotic")).toContain(3960926756);
    expect(find("class:titan helmet exotic")).not.toContain(3960926756);
    expect(find("ikelos smg v1.0.3")).toContain(2149683300);
    expect(find("darci")).toContain(3141979346);
    expect(find("assassins cowl")).toContain(2203146422);
    expect(find("hash:810474118 rarity:legendary ammo:primary")).toEqual([
      810474118,
    ]);
    expect(find("trust", [], "armor")).not.toContain(810474118);
  });
  it("matches all four selected columns on Trust and rejects a competing pair", () => {
    const perks = [
      "Hammer Forged Rifling",
      "Appended Mag",
      "Firefly",
      "Explosive Payload",
    ];
    expect(find("810474118", perks)).toEqual([810474118]);
    expect(find("810474118", perks.slice().reverse())).toEqual([810474118]);
    expect(find("810474118", ["Hammer Forged Rifling", "Full Bore"])).toEqual(
      [],
    );
    expect(find("810474118", ["Firefly", "Firefly"])).toEqual([]);
    expect(find("810474118", ["---"])).toEqual([]);
    expect(find("Fatebringer", ["Firefly", "Explosive Payload"])).toContain(
      2171478765,
    );
  });
  it("does not match an enhanced-only alternative rejected by the inspector", () => {
    const hash = 2149683300;
    const { item } = catalogDetail(hash)!;
    const enhanced = item.sockets
      .flatMap((s) => s.reusablePlugs)
      .filter((p) => p.name === "Enhanced Range");
    expect(enhanced.length).toBeGreaterThan(0);
    expect(enhanced.every((p) => p.enhanced)).toBe(true);
    expect(find(String(hash), ["Enhanced Range"])).toEqual([]);
  });
  it("keeps exact versions together and pages the same index without repeats", () => {
    const { item, versions } = catalogDetail(810474118)!;
    expect(versions.length).toBeGreaterThan(0);
    expect(
      versions.every((v) => v.hash !== item.itemHash && v.name === item.name),
    ).toBe(true);
    const first = catalogSearch("solar hand cannon", [], "weapon", 0);
    const second = catalogSearch("solar hand cannon", [], "weapon", 40);
    expect(first.count).toBeGreaterThan(40);
    expect(first.count).toBe(second.count);
    expect(
      new Set([...first.results, ...second.results].map((r) => r.hash)).size,
    ).toBe(Math.min(first.count, 80));
    expect(first.results[0].name).toBe("Trust");
    expect(
      catalogSearch("solar hand cannon", [], "weapon", first.count).results,
    ).toEqual([]);
  });
  it("serves the existing public response through the catalog API", async () => {
    const params = new URLSearchParams({
      q: "element:solar type:hand-cannon",
      kind: "weapon",
      perks: "Firefly, Explosive Payload",
    });
    const response = GET(
      new NextRequest("https://example.test/api/destiny/catalog?" + params),
    );
    expect(response.headers.get("cache-control")).toContain("public");
    expect(await response.json()).toEqual(
      catalogSearch(
        params.get("q")!,
        ["Firefly", "Explosive Payload"],
        "weapon",
        0,
      ),
    );
  });
});

describe("browser Database search", () => {
  // Use the serialized form, as an actual browser would receive it.
  const data: CatalogIndex = JSON.parse(JSON.stringify(catalogIndex()));
  const search = createCatalogSearch(data);

  it("pages the same ranked results as the server without losing the count", () => {
    const full = search("solar hand cannon", [], "weapon");
    expect(full.count).toBe(full.results.length);
    expect(full.count).toBeGreaterThan(40);
    expect(full.results[0]).toMatchObject({
      hash: 810474118,
      ammo: "Primary",
      slot: "Energy Weapons",
      watermark: expect.stringContaining("/icons/"),
    });
    expect(search("solar hand cannon", [], "weapon", 10, 19)).toEqual(
      catalogSearch("solar hand cannon", [], "weapon", 10, 19),
    );
    expect(search("solar hand cannon", [], "weapon", 40).results).toEqual(
      full.results.slice(40),
    );
    expect(
      search("solar hand cannon", [], "weapon", full.count).results,
    ).toEqual([]);
    expect(search("", [], "").results).toHaveLength(data.items.length);
  });

  it("keeps class, hash, punctuation, perk and kind matches across serialization", () => {
    for (const [q, perks, kind] of [
      ["class:hunter helmet exotic", "", "armor"],
      ["D.A.R.C.I.", "", "weapon"],
      ["hash:810474118", "Explosive Payload,Firefly", ""],
      ["Trust", "Full Bore,Hammer-Forged Rifling", "weapon"],
      ["2149683300", "Enhanced Range", "weapon"],
      ["", "Firefly", ""],
    ]) {
      const { query, perks: filters } = catalogQuery(
        new URLSearchParams({ q, perks }),
      );
      expect(search(query, filters, kind, 0, 40)).toEqual(
        catalogSearch(query, filters, kind, 0),
      );
    }
    expect(
      search("class:hunter helmet exotic", [], "armor").results.find(
        (r) => r.hash === 3960926756,
      )?.classType,
    ).toBe(1);
    expect(
      search("810474118", ["Hammer Forged Rifling", "Full Bore"], "").count,
    ).toBe(0);
    expect(search("2149683300", ["Enhanced Range"], "").count).toBe(0);
  });

  it("shares identical pools but keeps repeated sockets distinct", () => {
    expect(new Set(data.pools).size).toBe(data.pools.length);
    expect(data.items.every((i) => i.pools.every((n) => !!data.pools[n]))).toBe(
      true,
    );
    const [first, second] = data.items;
    const run = createCatalogSearch({
      version: "fixture",
      pools: ["one two", "two"],
      items: [
        { ...first, pools: [0, 0] },
        { ...second, pools: [0, 1] },
      ],
    });
    expect(run("", ["one", "one"], "").results.map((i) => i.hash)).toEqual([
      first.hash,
    ]);
    expect(run("", ["two", "one"], "").count).toBe(2);
    expect(run("", ["onetwo"], "").count).toBe(0);
    expect(run("", ["one", "one", "one"], "").count).toBe(0);
  });
  it("switches between browsing, perk filters and text search without leaking matches", () => {
    const [first, second] = data.items;
    const items = [
      { ...first, name: "Trust", type: "Hand Cannon", pools: [0, 0] },
      { ...second, name: "Trustee", type: "Scout Rifle", pools: [0, 1] },
    ];
    const run = createCatalogSearch({
      version: "fixture",
      pools: ["firefly", "rapidhit"],
      items,
    });
    expect(run("", [], "", 1, 1).results[0]).not.toHaveProperty("pools");
    expect(
      run("", ["Firefly", "Firefly"], "").results.map((r) => r.name),
    ).toEqual(["Trust"]);
    expect(
      run("type:scout", ["Rapid Hit"], "").results.map((r) => r.name),
    ).toEqual(["Trustee"]);
    expect(run("type:hand", ["Rapid Hit"], "").count).toBe(0);
    expect(run("  ", ["---"], "").count).toBe(0);
    expect(run("", [], "").count).toBe(2);
    expect(items.map((item) => item.pools)).toEqual([
      [0, 0],
      [0, 1],
    ]);
  });
  it("retains the public input limits and trims empty perk choices", () => {
    const q = "a".repeat(120);
    expect(
      catalogQuery(new URLSearchParams({ q, perks: "a, b, ,c,d,e" })),
    ).toEqual({
      query: q.slice(0, 100),
      perks: ["a", "b", "c", "d"],
      kind: "",
    });
    expect(
      catalogQuery(new URLSearchParams({ perks: "z".repeat(170) })).perks,
    ).toEqual(["z".repeat(160)]);
  });
  it("does not transfer a drop source from another edition or a Collections warning", () => {
    expect(catalogDetail(2850664015)?.source).toContain("Gambit");
    expect(catalogDetail(810474118)?.source).toBeUndefined();
  });
});
