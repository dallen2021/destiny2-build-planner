import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { zipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { getGearAsset } from "./gear-asset-db";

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
