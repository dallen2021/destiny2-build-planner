import { NextRequest, NextResponse } from "next/server";

import {
  getGearAsset,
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
const textureCache = new Map<string, Map<string, Uint8Array>>();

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

async function loadTextureIndex(textureFiles: string[]): Promise<Map<string, Uint8Array>> {
  const index = new Map<string, Uint8Array>();
  await Promise.all(
    textureFiles.map(async (file) => {
      let entries = textureCache.get(file);
      if (!entries) {
        const response = await fetch(cdnUrl("textures", file));
        if (!response.ok) return;
        entries = readContainerFiles(await response.arrayBuffer());
        if (textureCache.size >= 64) textureCache.delete(textureCache.keys().next().value!);
        textureCache.set(file, entries);
      }
      for (const [name, bytes] of entries) {
        if (!index.has(name)) index.set(name, bytes);
      }
    }),
  );
  return index;
}

type Placement = { x: number; y: number; w: number; h: number; png: Uint8Array };
type Plate = { w: number; h: number; placements: Placement[] };
type Part = {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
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
    const content = await getGearAsset(
      Number(itemHash),
      request.nextUrl.searchParams.get("body") === "1",
    );
    const geometryFiles = content?.geometry ?? [];
    const textureFiles = content?.textures ?? [];
    if (geometryFiles.length === 0) {
      return NextResponse.json({ error: "no geometry for this item" }, { status: 404 });
    }

    const meshes: GearMesh[] = [];
    for (const file of geometryFiles) {
      const geometryResponse = await fetch(cdnUrl("geometry", file));
      if (!geometryResponse.ok) continue;
      try {
        meshes.push(...extractGearMeshes(await geometryResponse.arrayBuffer()));
      } catch {
        // skip a container we can't parse; keep going for the rest
      }
    }
    if (meshes.length === 0) {
      return NextResponse.json({ error: "no renderable meshes" }, { status: 404 });
    }

    // Resolve plate placements (diffuse + normal) to their PNG bytes.
    const needsTextures = meshes.some(
      (m) =>
        (m.diffusePlate?.placements.length ?? 0) > 0 || (m.normalPlate?.placements.length ?? 0) > 0,
    );
    const textureIndex = needsTextures
      ? await loadTextureIndex(textureFiles)
      : new Map<string, Uint8Array>();

    const resolvePlate = (plate: GearMesh["diffusePlate"]): Plate => {
      const placements: Placement[] = [];
      for (const p of plate?.placements ?? []) {
        const png = textureIndex.get(p.name);
        if (png) placements.push({ x: p.x, y: p.y, w: p.w, h: p.h, png });
      }
      return { w: plate?.width ?? 0, h: plate?.height ?? 0, placements };
    };

    const parts: Part[] = meshes.map((mesh) => ({
      positions: new Float32Array(mesh.positions),
      normals: new Float32Array(mesh.normals),
      uvs: new Float32Array(mesh.uvs),
      indices: new Uint32Array(mesh.indices),
      diffuse: resolvePlate(mesh.diffusePlate),
      normal: resolvePlate(mesh.normalPlate),
      gearstack: resolvePlate(mesh.gearstackPlate),
      dyeslot: resolvePlate(mesh.dyeslotPlate),
      dyeIndex: new Uint8Array(mesh.dyeIndex),
      skin: rigged ? mesh.skin : new Uint8Array(0),
    }));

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

    // Prefer the equipped shader's dyes (what the player sees); fall
    // back to the item's own default dyes. Best-effort — never block the render.
    let dyes: GearDye[] = [];
    try {
      dyes = await getItemDyes(shaderHash ? Number(shaderHash) : Number(itemHash));
      if (dyes.length === 0 && shaderHash) {
        dyes = await getItemDyes(Number(itemHash));
      }
      // Narrow the shader's many dye sets to the ones this piece actually applies
      // (matched by investment_hash). Keep the full list if nothing matches so we
      // never blank out the dyes (e.g. when we fell back to item defaults).
      if (appliedDyes.size > 0) {
        const filtered = dyes.filter((d) => appliedDyes.has(d.investment));
        if (filtered.length > 0) dyes = filtered;
      }
    } catch {
      dyes = [];
    }

    // The shader's detail-diffuse ("wisp") texture gates where the emissive glow
    // lands — ship it once so only the nebula wisps glow, not the whole slot.
    let wispPng: Uint8Array | null = null;
    if (shaderHash) {
      try {
        const detail = await getShaderDetail(Number(shaderHash));
        if (detail) {
          for (const file of detail.textures) {
            const res = await fetch(cdnUrl("textures", file));
            if (!res.ok) continue;
            const png = readContainerFiles(await res.arrayBuffer()).get(detail.name);
            if (png) {
              wispPng = png;
              break;
            }
          }
        }
      } catch {
        wispPng = null;
      }
    }

    // JSON header describes structure; geometry then diffuse PNGs then normal PNGs.
    const header = {
      dyes,
      wisp: wispPng?.byteLength ?? null,
      skin: rigged,
      parts: parts.map((part) => ({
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
        part.indices.byteLength;
      dyeBytes += part.dyeIndex.byteLength + part.skin.byteLength;
      for (const pl of part.diffuse.placements) pngBytes += pl.png.byteLength;
      for (const pl of part.normal.placements) pngBytes += pl.png.byteLength;
      for (const pl of part.gearstack.placements) pngBytes += pl.png.byteLength;
      for (const pl of part.dyeslot.placements) pngBytes += pl.png.byteLength;
    }

    const wispBytes = wispPng?.byteLength ?? 0;
    const payload = new Uint8Array(geomStart + geomBytes + dyeBytes + pngBytes + wispBytes);
    new DataView(payload.buffer).setUint32(0, jsonBytes.byteLength, true);
    payload.set(jsonBytes, 4);

    let cursor = geomStart;
    const writeTyped = (arr: Float32Array | Uint32Array) => {
      payload.set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), cursor);
      cursor += arr.byteLength;
    };
    for (const part of parts) {
      writeTyped(part.positions);
      writeTyped(part.normals);
      writeTyped(part.uvs);
      writeTyped(part.indices);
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
      textured: parts.filter((p) => p.diffuse.placements.length > 0).length,
      dyes: dyes.length,
    };
    return new NextResponse(new Blob([payload]).stream(), {
      headers: {
        "content-type": "application/octet-stream",
        "x-mesh-stats": JSON.stringify(stats),
        "Cache-Control": "public, max-age=21600, stale-while-revalidate=86400",
        "Vercel-CDN-Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return NextResponse.json({ error: "Gear unavailable" }, { status: 500 });
  }
}
