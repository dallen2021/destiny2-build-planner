import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { zipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { getGearAsset, getGearDyes } from "./gear-asset-db";

afterEach(() => vi.unstubAllGlobals());

it("retries bad archives and shares the database across concurrent body and shader lookups", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gear-test-"));
  try {
    const file = path.join(dir, "gear.sqlite");
    const db = new DatabaseSync(file);
    db.exec(
      "CREATE TABLE DestinyGearAssetsDefinition(id INTEGER PRIMARY KEY, json BLOB)",
    );
    const add = db.prepare(
      "INSERT INTO DestinyGearAssetsDefinition VALUES (?,?)",
    );
    add.run(
      -1,
      gzipSync(
        JSON.stringify({
          content: [
            {
              platform: "mobile",
              geometry: ["a", "b"],
              textures: ["cloth"],
              male_index_set: { geometry: [0] },
              female_index_set: { geometry: [1] },
            },
          ],
        }),
      ),
    );
    add.run(5, Buffer.from('{"gear":["shader.js"]}\0'));
    db.close();
    const response = () =>
      Response.json({
        Response: { mobileGearAssetDataBases: [{ path: "/gear.zip" }] },
      });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(new Response("bad ZIP"))
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(
        new Response(Uint8Array.from(zipSync({ db: readFileSync(file) }))),
      );
    vi.stubGlobal("fetch", fetch);
    expect(await getGearAsset(5)).toBeNull();
    expect(
      await Promise.all([
        getGearAsset(0xffffffff),
        getGearAsset(0xffffffff, true),
        getGearAsset(5),
        getGearAsset(9),
      ]),
    ).toEqual([
      { geometry: ["a"], textures: ["cloth"], gear: [] },
      { geometry: ["b"], textures: ["cloth"], gear: [] },
      { geometry: [], textures: [], gear: ["shader.js"] },
      null,
    ]);
    expect(fetch).toHaveBeenCalledTimes(4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("shares successful file reads, preserves zeroes, wear, independent finishes and retries", async () => {
  const file = {
    custom_dyes: [
      {
        slot_type_index: 2,
        investment_hash: 22,
        textures: { diffuse: { name: "57_star_wisp_plate" } },
        material_properties: {
          primary_albedo_tint: [1, 0, 0, 1],
          secondary_albedo_tint: [0.3, 1.4, 3, 1],
          primary_material_params: [1, 0, 0, 0],
          secondary_material_params: [1, 0, 0, 1],
          secondary_emissive_tint_color: [0.4, 0.7, 0.8, 1],
          secondary_roughness_remap: [1, -1, 1, -1],
          secondary_wear_remap: [-1, 2, 0, 1],
          secondary_worn_albedo_tint: [0.2, 0.2, 0.2, 1],
          secondary_worn_material_parameters: [0, 0, 1, 0.1],
        },
      },
    ],
    locked_dyes: [{ slot_type_index: 1, investment_hash: 100 }],
  };
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json(file));
  vi.stubGlobal("fetch", fetch);
  const read = () => getGearDyes(["public-material.js"]);
  expect(await read()).toEqual([]);
  const [a, b] = await Promise.all([read(), read()]);
  expect(a).toEqual(b);
  expect(a[0]).toMatchObject({ locked: true, slot: 1 });
  expect(a[1]).toMatchObject({
    investment: 22,
    slot: 2,
    wisp: true,
    primary: [1, 0, 0],
    secondary: [0.3, 1.4, 3],
    metalness: 0,
    roughness: 0,
  });
  expect(a[1].surfaces?.[1]).toMatchObject({
    metal: 1,
    glow: [0.4, 0.7, 0.8],
    gloss: [1, -1, 1, -1],
    wear: [-1, 2, 0, 1],
    worn: [0.2, 0.2, 0.2],
    wornMetal: 0.1,
  });
  expect(fetch).toHaveBeenCalledTimes(2);
});
