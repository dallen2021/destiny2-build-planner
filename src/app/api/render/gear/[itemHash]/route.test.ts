import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import {
  getGearAsset,
  getGearDyes,
  getShaderDetail,
} from "@/lib/render/gear-asset-db";
import { extractGearMeshes } from "@/lib/render/tgxm";
import { loadGear } from "@/lib/render/gear-model";
import type { Mesh, MeshStandardMaterial } from "three";

vi.mock("@/lib/render/gear-asset-db", () => ({
  getGearAsset: vi.fn(),
  getGearDyes: vi.fn(),
  getShaderDetail: vi.fn(),
  getItemDyes: vi.fn(),
}));
vi.mock("@/lib/render/tgxm", () => ({ extractGearMeshes: vi.fn() }));

function request(format: string, itemHash = "123") {
  return GET(
    new NextRequest(
      "https://example.test/api/render/gear/" + itemHash + "?format=" + format,
    ),
    { params: Promise.resolve({ itemHash }) },
  );
}
async function unpack(response: Response) {
  const bytes = await response.arrayBuffer();
  const len = new DataView(bytes).getUint32(0, true);
  return {
    header: JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, len))),
    data: new Uint8Array(bytes, 4 + len),
  };
}
const asset = { gear: ["shader.js"], geometry: [], textures: ["example"] };
const dye: import("@/lib/render/gear-asset-db").GearDye = {
  slot: 0,
  cloth: false,
  investment: 33,
  primary: [1, 1, 0],
  secondary: [0, 0, 1],
  metalness: 0,
  roughness: 1,
  emissive: [0, 1, 1],
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("rejects bad hashes and geometry before downloading a palette", async () => {
  expect((await request("dye1", "-1")).status).toBe(400);
  expect(getGearAsset).not.toHaveBeenCalled();
  vi.mocked(getGearAsset).mockResolvedValue({ ...asset, geometry: ["mesh"] });
  expect((await request("dye1")).status).toBe(404);
  expect(getGearDyes).not.toHaveBeenCalled();
});

it("returns a small dye-only payload and never lights up ordinary textures", async () => {
  vi.mocked(getGearAsset).mockResolvedValue(asset);
  vi.mocked(getGearDyes).mockResolvedValue([structuredClone(dye)]);
  const res = await request("dye1");
  expect(res.status).toBe(200);
  const { header, data } = await unpack(res);
  expect(header).toEqual({ dyes: [dye], wisp: 0 });
  expect(data.length).toBe(0);
  expect(getShaderDetail).not.toHaveBeenCalled();
  expect(extractGearMeshes).not.toHaveBeenCalled();
});

it("carries the named wisp, shares simultaneous container reads and retries failures", async () => {
  vi.mocked(getGearAsset).mockResolvedValue(asset);
  vi.mocked(getGearDyes).mockResolvedValue([{ ...dye, wisp: true }]);
  vi.mocked(getShaderDetail).mockResolvedValue({
    textures: ["test-wisp"],
    name: "star_wisp",
  });
  const file = new Uint8Array(290);
  const v = new DataView(file.buffer);
  file.set(new TextEncoder().encode("TGXM"));
  v.setUint32(8, 16, true);
  v.setUint32(12, 1, true);
  file.set(new TextEncoder().encode("star_wisp"), 16);
  v.setUint32(16 + 256, 288, true);
  v.setUint32(16 + 264, 2, true);
  file.set([7, 99], 288);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(file));
  vi.stubGlobal("fetch", fetch);
  expect((await unpack(await request("dye1"))).header.wisp).toBe(0);
  const pair = await Promise.all([request("dye1"), request("dye1")]);
  for (const response of pair) {
    const result = await unpack(response);
    expect(result.header.wisp).toBe(2);
    expect([...result.data]).toEqual([7, 99]);
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("starts independent asset requests together and retains legacy rig order", async () => {
  vi.mocked(getGearAsset).mockResolvedValue({
    ...asset,
    geometry: ["mesh1", "mesh2"],
    textures: ["texture"],
  });
  let finish!: () => void;
  const first = new Promise<Response>((res) => {
    finish = () => res(new Response(Uint8Array.of(1)));
  });
  const fetch = vi.fn(async (url: string) =>
    url.endsWith("mesh1") ? first : new Response(Uint8Array.of(2)),
  );
  vi.stubGlobal("fetch", fetch);
  vi.mocked(getGearDyes).mockResolvedValue([]);
  vi.mocked(extractGearMeshes).mockImplementation((buffer) => [
    {
      positions: [new Uint8Array(buffer)[0], 0, 0],
      normals: [1, 0, 0],
      uvs: [0, 0],
      indices: [],
      dyeIndex: [1],
      skin: new Uint8Array(8),
      diffusePlate: null,
      normalPlate: null,
      gearstackPlate: null,
      dyeslotPlate: null,
    },
  ]);
  const pending = request("rig1");
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(getGearDyes).toHaveBeenCalledOnce();
  finish();
  const bytes = await (await pending).arrayBuffer();
  const v = new DataView(bytes),
    n = v.getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n)));
  expect(h.skin).toBe(true);
  expect(h.parts).toHaveLength(2);
  expect(v.getFloat32((n + 7) & ~3, true)).toBe(1);
  expect(v.getFloat32(((n + 7) & ~3) + 32, true)).toBe(2);
});

it("shares public meshes only while in flight and retries failed loads", async () => {
  vi.mocked(getGearAsset).mockResolvedValue({
    gear: [],
    geometry: ["shared"],
    textures: [],
  });
  vi.mocked(getGearDyes).mockResolvedValue([]);
  vi.mocked(extractGearMeshes).mockReturnValue([]);
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async () => new Response(Uint8Array.of(1)));
  vi.stubGlobal("fetch", fetch);
  expect((await request("rig1")).status).toBe(500);
  const pair = await Promise.all([
    request("rig1", "1"),
    request("rig1&compact=1", "2"),
  ]);
  expect(pair.map((r) => r.status)).toEqual([404, 404]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(extractGearMeshes).toHaveBeenCalledOnce();
  expect((await request("rig1")).status).toBe(404);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("round trips shared maps, padded short indices and separate material draws", async () => {
  const plate = {
    width: 32,
    height: 32,
    placements: [{ x: 0, y: 16, w: 32, h: 16, name: "diffuse" }],
  };
  const part = {
    positions: [0, 0, 1, 1, 0, 1, 0, 1, 1],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
    uvs: [0, 0.5, 1, 0.5, 1, 1],
    skin: new Uint8Array(24),
    dyeIndex: [1, 1, 1],
    diffusePlate: plate,
    normalPlate: null,
    gearstackPlate: null,
    dyeslotPlate: null,
  };
  vi.mocked(getGearAsset).mockResolvedValue({
    ...asset,
    geometry: ["raw"],
    textures: ["dedup"],
  });
  vi.mocked(getGearDyes).mockResolvedValue([]);
  vi.mocked(extractGearMeshes).mockReturnValue([
    part,
    { ...part, dyeIndex: [3, 3, 3] },
    {
      ...part,
      diffusePlate: null,
      staticMaps: { diffuse: "diffuse", normal: "normal", mrc: "mrc" },
    },
  ]);
  const file = new Uint8Array(16 + 3 * (272 + 24)),
    v = new DataView(file.buffer);
  file.set(new TextEncoder().encode("TGXM"));
  v.setUint32(8, 16, true);
  v.setUint32(12, 3, true);
  for (const [i, name] of ["diffuse", "normal", "mrc"].entries()) {
    const base = 16 + i * 272,
      at = 16 + 3 * 272 + i * 24;
    file.set(new TextEncoder().encode(name), base);
    v.setUint32(base + 256, at, true);
    v.setUint32(base + 264, 24, true);
    v.setUint32(at, 0x89504e47);
    v.setUint32(at + 12, 0x49484452);
    v.setUint32(at + 16, 32);
    v.setUint32(at + 20, 16);
  }
  vi.stubGlobal("fetch", async () => new Response(file));
  const legacy = await unpack(await request("rig1"));
  expect(legacy.header.parts[1].diffuse.placements).toHaveLength(1);
  expect(legacy.header.parts[1].short).toBeUndefined();
  const response = await request("rig1&compact=1");
  const { header } = await unpack(response.clone());
  expect(header.parts[1]).toMatchObject({
    short: true,
    atlas: 0,
    diffuse: null,
  });
  expect(header.parts[2].staticSurface).toBe(true);
  const close = vi.fn();
  const bitmap = vi.fn(async () => ({ close }));
  vi.stubGlobal("createImageBitmap", bitmap);
  vi.stubGlobal("fetch", async () => response);
  const gear = await loadGear("/local", new AbortController().signal);
  try {
    const [first, other, last] = gear.model.children as Mesh[];
    expect(Array.from(other.geometry.getAttribute("aDyeIndex").array)).toEqual([
      3, 3, 3,
    ]);
    expect(last.geometry.index!.array).toEqual(Uint16Array.of(0, 1, 2));
    expect(bitmap).toHaveBeenCalledTimes(4);
    expect(bitmap).toHaveBeenCalledWith(expect.any(Blob), {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
    const map = (first.material as MeshStandardMaterial).map!;
    expect(map).toBe((other.material as MeshStandardMaterial).map);
    expect(map.repeat.toArray()).toEqual([1, 2]);
    expect(map.offset.y).toBe(-1);
    expect(
      (last.material as MeshStandardMaterial).customProgramCacheKey(),
    ).toMatch(/static/);
    gear.shade({ dyes: [dye], pattern: null }, []);
    expect(
      (last.material as MeshStandardMaterial).customProgramCacheKey(),
    ).toMatch(/static/);
  } finally {
    gear.dispose();
  }
  expect(close).toHaveBeenCalledTimes(4);
});
