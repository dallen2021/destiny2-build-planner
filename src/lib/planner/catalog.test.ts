import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../../app/api/destiny/catalog/route";
import { catalogDetail, catalogSearch } from "./catalog";

function find(q: string, perks: string[] = [], kind = "") {
  return catalogSearch(q, perks, kind, 0).results.map((r) => r.hash);
}

describe("Armory lookup", () => {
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
