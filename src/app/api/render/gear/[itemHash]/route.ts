import { NextRequest, NextResponse } from "next/server";

import {
  getGearAsset,
  getGearDyes,
  getItemDyes,
  getShaderDetail,
  type GearDye,
} from "@/lib/render/gear-asset-db";
import { extractGearMeshes, type GearMesh } from "@/lib/render/tgxm";

export const dynamic = "force-dynamic";

export const maxDuration = 60;
const cdnUrl = (kind: "geometry" | "textures", file: string) =>
  `https://www.bungie.net/common/destiny2_content/geometry/platform/mobile/${kind}/${file}`;

// Texture .tgxm.bin containers are content-addressed (immutable) — cache the
// extracted PNGs by internal name across requests so we don't re-download.
type Textures = Map<string, Uint8Array>;
const textureCache = new Map<string, Promise<Textures | null>>();

// Several items and body variants use the same public meshes. Share only
// in-flight parsing so warm instances don't retain expanded geometry.
const pendingMeshes = new Map<string, Promise<GearMesh[]>>();
function geometryFile(file: string): Promise<GearMesh[]> {
  const existing = pendingMeshes.get(file);
  if (existing) return existing;
  const pending = fetch(cdnUrl("geometry", file)).then(async (response) => {
    if (!response.ok) return [];
    try {
      return extractGearMeshes(await response.arrayBuffer());
    } catch {
      return [];
    }
  });
  if (pendingMeshes.size < 64) {
    pendingMeshes.set(file, pending);
    const release = () => pendingMeshes.delete(file);
    void pending.then(release, release);
  }
  return pending;
}

function textureFile(file: string) {
  const cached = textureCache.get(file);
  if (cached) return cached;
  const pending = fetch(cdnUrl("textures", file)).then(async (response) =>
    response.ok ? readContainerFiles(await response.arrayBuffer()) : null,
  );
  if (textureCache.size >= 64)
    textureCache.delete(textureCache.keys().next().value!);
  textureCache.set(file, pending);
  const forget = () => {
    if (textureCache.get(file) === pending) textureCache.delete(file);
  };
  void pending.then((result) => {
    if (!result?.size) forget();
  }, forget);
  return pending;
}
/** Parse a TGXM container's file table into { internalName: bytes }. */
function readContainerFiles(buffer: ArrayBuffer): Map<string, Uint8Array> {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  const files = new Map<string, Uint8Array>();
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== "TGXM") return files;
  const tableOffset = dv.getUint32(8, true);
  const fileCount = dv.getUint32(12, true);
  for (let i = 0; i < fileCount; i += 1) {
    const base = tableOffset + i * 272;
    let name = "";
    for (let c = 0; c < 256; c += 1) {
      const ch = u8[base + c];
      if (ch === 0) break;
      name += String.fromCharCode(ch);
    }
    const offset = dv.getUint32(base + 256, true);
    const size = dv.getUint32(base + 264, true);
    files.set(name, u8.subarray(offset, offset + size));
  }
  return files;
}

async function loadTextureIndex(
  textureFiles: string[],
): Promise<Map<string, Uint8Array>> {
  const index: Textures = new Map();
  // Preserve manifest order even when a later container downloads first.
  for (const entries of await Promise.all(textureFiles.map(textureFile))) {
    if (!entries) continue;
    for (const [name, bytes] of entries) {
      if (!index.has(name)) index.set(name, bytes);
    }
  }
  return index;
}

// A shader changes material data, never the underlying mesh. Send its
// metadata and optional pattern once, even for a five-piece preview.
async function shaderPattern(hash: number) {
  try {
    const detail = await getShaderDetail(hash);
    if (detail) {
      for (const file of detail.textures) {
        const png = (await textureFile(file))?.get(detail.name);
        if (png) return png;
      }
    }
  } catch {
    // A missing detail texture should not discard the dye colors.
  }
  return null;
}

const cache = {
  "content-type": "application/octet-stream",
  "Cache-Control": "public, max-age=21600, stale-while-revalidate=86400",
  "Vercel-CDN-Cache-Control":
    "public, s-maxage=86400, stale-while-revalidate=604800",
};

async function palette(hash: number) {
  const asset = await getGearAsset(hash);
  if (!asset?.gear.length || asset.geometry.length)
    return NextResponse.json({ error: "Shader unavailable" }, { status: 404 });
  const dyes = await getGearDyes(asset.gear);
  if (!dyes.length)
    return NextResponse.json({ error: "No shader data" }, { status: 404 });
  const wisp = dyes.some((d) => d.wisp) ? await shaderPattern(hash) : null;
  const header = new TextEncoder().encode(
    JSON.stringify({ dyes, wisp: wisp?.length ?? 0 }),
  );
  const bytes = new Uint8Array(4 + header.length + (wisp?.length ?? 0));
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  if (wisp) bytes.set(wisp, 4 + header.length);
  return new NextResponse(bytes, { headers: cache });
}

type Placement = {
  x: number;
  y: number;
  w: number;
  h: number;
  png: Uint8Array;
};
type Plate = { w: number; h: number; placements: Placement[] };
type Part = {
  atlas?: number;
  staticSurface?: boolean;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array | Uint16Array;
  diffuse: Plate;
  normal: Plate;
  gearstack: Plate;
  dyeslot: Plate;
  dyeIndex: Uint8Array;
  skin: Uint8Array;
};

function align4(n: number): number {
  return (n + 3) & ~3;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ itemHash: string }> },
): Promise<NextResponse> {
  const { itemHash } = await context.params;
  const shaderHash = request.nextUrl.searchParams.get("shader");
  // Older viewer tabs expect only dye indices before the texture section.
  const rigged = request.nextUrl.searchParams.get("format") === "rig1";
  // Opt in independently of the skin flag so a cached rig1 response is
  // still usable during a rolling update.
  const compact = rigged && request.nextUrl.searchParams.get("compact") === "1";
  // Applied dye hashes for THIS piece (from CharacterRenderData.peerView). A
  // shader carries ~5 dye "sets"; this picks the one set the piece actually uses.
  const appliedDyes = new Set(
    (request.nextUrl.searchParams.get("dyes") ?? "")
      .split(",")
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0),
  );

  try {
    if (
      ![itemHash, shaderHash].every(
        (h) => h === null || (/^\d{1,10}$/.test(h) && Number(h) <= 0xffffffff),
      )
    ) {
      return NextResponse.json({ error: "Invalid gear hash" }, { status: 400 });
    }
    if (request.nextUrl.searchParams.get("format") === "dye1")
      return await palette(Number(itemHash));
    const content = await getGearAsset(
      Number(itemHash),
      request.nextUrl.searchParams.get("body") === "1",
    );
    const geometryFiles = content?.geometry ?? [];
    const textureFiles = content?.textures ?? [];
    if (geometryFiles.length === 0) {
      return NextResponse.json(
        { error: "no geometry for this item" },
        { status: 404 },
      );
    }

    // Public texture and dye files are known before geometry is parsed.
    // Overlap the three downloads and keep mesh order deterministic.
    const [containers, textureIndex, defaults] = await Promise.all([
      Promise.all(geometryFiles.map(geometryFile)),
      loadTextureIndex(textureFiles),
      getGearDyes(content?.gear ?? []).catch(() => []),
    ]);
    const meshes = containers.flat();
    if (!meshes.length) {
      return NextResponse.json(
        { error: "no renderable meshes" },
        { status: 404 },
      );
    }

    const resolvePlate = (plate: GearMesh["diffusePlate"]): Plate => {
      const placements: Placement[] = [];
      for (const p of plate?.placements ?? []) {
        const png = textureIndex.get(p.name);
        if (png) placements.push({ x: p.x, y: p.y, w: p.w, h: p.h, png });
      }
      return { w: plate?.width ?? 0, h: plate?.height ?? 0, placements };
    };

    // A static map is a single image, with UVs in the image's own space.
    const standalone = (name: string): Plate | null => {
      const png = textureIndex.get(name);
      if (!png || png.byteLength < 24) return null;
      const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
      if (view.getUint32(0) !== 0x89504e47 || view.getUint32(12) !== 0x49484452)
        return null;
      const w = view.getUint32(16),
        h = view.getUint32(20);
      if (!w || !h || w > 4096 || h > 4096) return null;
      return { w, h, placements: [{ x: 0, y: 0, w, h, png }] };
    };
    const atlases = new Map<string, number>();
    const parts: Part[] = meshes.map((mesh, index) => {
      // Identical names, sizes and placements within this texture index
      // imply identical bytes and UV transforms, including dye alignment.
      const key =
        compact && mesh.diffusePlate
          ? JSON.stringify([
              mesh.diffusePlate,
              mesh.normalPlate,
              mesh.gearstackPlate,
              mesh.dyeslotPlate,
            ])
          : undefined;
      const atlas = key ? atlases.get(key) : undefined;
      if (key && atlas === undefined) atlases.set(key, index);
      const maps = compact && mesh.staticMaps;
      const color = maps && standalone(maps.diffuse);
      const normal = maps && standalone(maps.normal);
      const mrc = maps && standalone(maps.mrc);
      const fixed = !!(color && normal && mrc);
      const plate = (p: GearMesh["diffusePlate"]) =>
        resolvePlate(atlas === undefined ? p : null);
      return {
        atlas,
        staticSurface: fixed ? true : undefined,
        positions: new Float32Array(mesh.positions),
        normals: new Float32Array(mesh.normals),
        uvs: new Float32Array(mesh.uvs),
        indices:
          compact && mesh.positions.length / 3 <= 65535
            ? new Uint16Array(mesh.indices)
            : new Uint32Array(mesh.indices),
        diffuse: fixed ? color : plate(mesh.diffusePlate),
        normal: fixed ? normal : plate(mesh.normalPlate),
        gearstack: fixed ? mrc : plate(mesh.gearstackPlate),
        dyeslot: plate(mesh.dyeslotPlate),
        dyeIndex: new Uint8Array(mesh.dyeIndex),
        skin: rigged ? mesh.skin : new Uint8Array(0),
      };
    });

    const headerPlate = (plate: Plate) =>
      plate.placements.length > 0
        ? {
            w: plate.w,
            h: plate.h,
            placements: plate.placements.map((pl) => ({
              x: pl.x,
              y: pl.y,
              w: pl.w,
              h: pl.h,
              png: pl.png.byteLength,
            })),
          }
        : null;

    // Existing tabs still request a combined rig and shader.
    let dyes: GearDye[] = defaults;
    if (shaderHash) {
      const shader = await getItemDyes(Number(shaderHash)).catch(() => []);
      if (shader.length)
        dyes = [...defaults.filter((d) => d.locked), ...shader];
    }
    if (appliedDyes.size) {
      const matched = dyes.filter((d) => appliedDyes.has(d.investment));
      if (matched.length)
        dyes = dyes.filter((d) => d.locked || appliedDyes.has(d.investment));
    }
    const wispPng =
      shaderHash && dyes.some((d) => d.wisp)
        ? await shaderPattern(Number(shaderHash))
        : null;

    // JSON header describes structure; geometry then diffuse PNGs then normal PNGs.
    const header = {
      dyes,
      wisp: wispPng?.byteLength ?? null,
      skin: rigged,
      parts: parts.map((part) => ({
        atlas: part.atlas,
        staticSurface: part.staticSurface,
        short: part.indices instanceof Uint16Array || undefined,
        v: part.positions.length / 3,
        i: part.indices.length,
        diffuse: headerPlate(part.diffuse),
        normal: headerPlate(part.normal),
        gearstack: headerPlate(part.gearstack),
        dyeslot: headerPlate(part.dyeslot),
      })),
    };
    const jsonBytes = new TextEncoder().encode(JSON.stringify(header));
    const geomStart = align4(4 + jsonBytes.byteLength);

    let geomBytes = 0;
    let dyeBytes = 0;
    let pngBytes = 0;
    for (const part of parts) {
      geomBytes +=
        part.positions.byteLength +
        part.normals.byteLength +
        part.uvs.byteLength +
        align4(part.indices.byteLength);
      dyeBytes += part.dyeIndex.byteLength + part.skin.byteLength;
      for (const pl of part.diffuse.placements) pngBytes += pl.png.byteLength;
      for (const pl of part.normal.placements) pngBytes += pl.png.byteLength;
      for (const pl of part.gearstack.placements) pngBytes += pl.png.byteLength;
      for (const pl of part.dyeslot.placements) pngBytes += pl.png.byteLength;
    }

    const wispBytes = wispPng?.byteLength ?? 0;
    const payload = new Uint8Array(
      geomStart + geomBytes + dyeBytes + pngBytes + wispBytes,
    );
    new DataView(payload.buffer).setUint32(0, jsonBytes.byteLength, true);
    payload.set(jsonBytes, 4);

    let cursor = geomStart;
    const writeTyped = (arr: Float32Array | Uint32Array | Uint16Array) => {
      payload.set(
        new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength),
        cursor,
      );
      cursor += arr.byteLength;
    };
    for (const part of parts) {
      writeTyped(part.positions);
      writeTyped(part.normals);
      writeTyped(part.uvs);
      writeTyped(part.indices);
      cursor = align4(cursor);
    }
    // Each part stores its dye indices, then optionally 4 joint IDs and 4 weights per vertex.
    for (const part of parts) {
      payload.set(part.dyeIndex, cursor);
      cursor += part.dyeIndex.byteLength;
      payload.set(part.skin, cursor);
      cursor += part.skin.byteLength;
    }
    for (const part of parts) {
      for (const pl of part.diffuse.placements) {
        payload.set(pl.png, cursor);
        cursor += pl.png.byteLength;
      }
    }
    for (const part of parts) {
      for (const pl of part.normal.placements) {
        payload.set(pl.png, cursor);
        cursor += pl.png.byteLength;
      }
    }
    for (const part of parts) {
      for (const pl of part.gearstack.placements) {
        payload.set(pl.png, cursor);
        cursor += pl.png.byteLength;
      }
    }
    for (const part of parts) {
      for (const pl of part.dyeslot.placements) {
        payload.set(pl.png, cursor);
        cursor += pl.png.byteLength;
      }
    }
    // The shader's wisp PNG (one, shared across parts) goes last.
    if (wispPng) {
      payload.set(wispPng, cursor);
      cursor += wispPng.byteLength;
    }

    const stats = {
      itemHash,
      parts: parts.length,
      vertexCount: parts.reduce((n, p) => n + p.positions.length / 3, 0),
      triangleCount: parts.reduce((n, p) => n + p.indices.length / 3, 0),
      textured: parts.filter(
        (p, i) => parts[p.atlas ?? i].diffuse.placements.length > 0,
      ).length,
      dyes: dyes.length,
    };
    return new NextResponse(new Blob([payload]).stream(), {
      headers: {
        ...cache,
        "x-mesh-stats": JSON.stringify(stats),
      },
    });
  } catch {
    return NextResponse.json({ error: "Gear unavailable" }, { status: 500 });
  }
}
