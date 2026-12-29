import { paletteUrl } from "./gear-request";
import * as THREE from "three";
import { rigGeometry } from "./pose";
import type { GearDye } from "./gear-asset-db";
import {
  bindDyes,
  bindStaticSurface,
  layersFor,
  selectDyes,
  type Palette,
} from "./dye-material";

export async function loadPalette(hash: string, signal: AbortSignal) {
  if (!/^\d{1,10}$/.test(hash) || Number(hash) > 0xffffffff)
    throw new Error("Invalid shader hash");
  const response = await fetch(paletteUrl(hash), {
    signal,
  });
  if (!response.ok) throw new Error("Shader unavailable");
  const bytes = await response.arrayBuffer();
  const n = new DataView(bytes).getUint32(0, true);
  const { dyes, wisp } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(bytes, 4, n)),
  ) as {
    dyes: GearDye[];
    wisp: number;
  };
  let pattern: THREE.Texture<ImageBitmap> | null = null;
  if (wisp) {
    try {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(bytes, 4 + n, wisp)]),
        { premultiplyAlpha: "none", colorSpaceConversion: "none" },
      );
      pattern = new THREE.Texture(bitmap);
      pattern.wrapS = pattern.wrapT = THREE.RepeatWrapping;
      pattern.flipY = false;
      pattern.needsUpdate = true;
    } catch {
      // Color and surface data still work without emission detail.
    }
  }
  return {
    dyes,
    pattern,
    dispose: () => {
      pattern?.image.close();
      pattern?.dispose();
    },
  };
}
export async function loadGear(
  url: string,
  signal: AbortSignal,
  phase?: THREE.IUniform<number>,
) {
  const model = new THREE.Group();
  const resources = new Set<{ dispose: () => void }>();
  const rigs: ReturnType<typeof rigGeometry>[] = [];
  const dispose = () => resources.forEach((r) => r.dispose());
  type Plate = {
    w: number;
    h: number;
    placements: { x: number; y: number; w: number; h: number; png: number }[];
  } | null;
  type PartHeader = {
    v: number;
    i: number;
    short?: boolean;
    atlas?: number;
    staticSurface?: boolean;
    diffuse: Plate;
    normal: Plate;
    gearstack: Plate;
    dyeslot: Plate;
  };

  // Most mobile armor maps are single images in half-empty square plates.
  // Upload those bitmaps directly. Canvas compositing premultiplies RGB by
  // alpha, which destroys packed material channels when alpha is small.
  const singleImage = (part: PartHeader, uv: Float32Array) => {
    const d = part.diffuse;
    if (!d || d.placements.length !== 1) return false;
    const { x, y, w, h } = d.placements[0];
    if (!(w > 0 && h > 0)) return false;
    for (const p of [part.normal, part.gearstack]) {
      if (!p) continue;
      if (p.placements.length !== 1) return false;
      const r = p.placements[0];
      if (
        x * p.w !== r.x * d.w ||
        y * p.h !== r.y * d.h ||
        w * p.w !== r.w * d.w ||
        h * p.h !== r.h * d.h
      )
        return false;
    }
    if (part.dyeslot && part.dyeslot.placements.length !== 1) return false;
    for (let i = 0; i < uv.length; i += 2) {
      const u = uv[i] * d.w,
        v = uv[i + 1] * d.h;
      if (u < x || v < y || u > x + w || v > y + h) return false;
    }
    return true;
  };
  // A slot map can have different dimensions and placement from the
  // diffuse image. Both must sample the same material at a given UV.
  const compositePlate = async (
    buffer: ArrayBuffer,
    offset: number,
    plate: NonNullable<Plate>,
    kind: "diffuse" | "normal" | "gearstack" | "dyeslot",
    diffuse: Plate,
    direct: boolean,
  ) => {
    const codes = kind === "dyeslot";
    const prepare = (texture: THREE.Texture) => {
      resources.add(texture);
      texture.flipY = false;
      if (kind === "diffuse") texture.colorSpace = THREE.SRGBColorSpace;
      if (codes) {
        // Filter each bit mask at its native resolution, then threshold
        // in the shader. Never average the actual dye indices or mip them.
        texture.magFilter = texture.minFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
      }
      texture.needsUpdate = true;
      return texture;
    };
    if (direct && diffuse) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(buffer, offset, plate.placements[0].png);
      const bmp = await createImageBitmap(new Blob([bytes]), {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      }).catch(() => null);
      if (bmp) {
        resources.add({ dispose: () => bmp.close() });
        const t = prepare(new THREE.Texture(bmp));
        const { x, y, w, h } = diffuse.placements[0];
        t.repeat.set(diffuse.w / w, diffuse.h / h);
        t.offset.set(-x / w, -y / h);
        return t;
      }
      // Falling back to a full plate for a single failed channel would
      // misalign it with the other maps. Keep the other channels usable.
      return null;
    }
    const canvas = document.createElement("canvas");
    canvas.width = plate.w;
    canvas.height = plate.h;
    const ctx = canvas.getContext("2d");
    if (ctx && codes) ctx.imageSmoothingEnabled = false;
    for (const [i, pl] of plate.placements.entries()) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(buffer, offset, pl.png);
      offset += pl.png;
      if (!ctx) continue;
      const target =
        codes &&
        diffuse &&
        diffuse.placements.length === plate.placements.length
          ? diffuse.placements[i]
          : null;
      try {
        const bmp = await createImageBitmap(new Blob([bytes]), {
          colorSpaceConversion: "none",
        });
        if (target && diffuse) {
          const sx = plate.w / diffuse.w,
            sy = plate.h / diffuse.h;
          ctx.drawImage(
            bmp,
            target.x * sx,
            target.y * sy,
            target.w * sx,
            target.h * sy,
          );
        } else ctx.drawImage(bmp, pl.x, pl.y, pl.w, pl.h);
        bmp.close();
      } catch {
        // Keep the remaining placements when an image can't be decoded.
      }
    }
    signal.throwIfAborted();
    return prepare(new THREE.CanvasTexture(canvas));
  };
  try {
    const fallbackMaterial = new THREE.MeshStandardMaterial({
      color: 0x242627,
      metalness: 0.25,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    resources.add(fallbackMaterial);
    const response = await fetch(url, { signal });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes("octet-stream"))
      throw new Error("Unavailable gear");
    const buffer = await response.arrayBuffer();
    const dv = new DataView(buffer);
    const jsonLength = dv.getUint32(0, true);
    const header = JSON.parse(
      new TextDecoder().decode(new Uint8Array(buffer, 4, jsonLength)),
    ) as {
      skin?: boolean;
      dyes: GearDye[];
      parts: PartHeader[];
    };
    // Geometry section (4-byte aligned) first.
    let cursor = (4 + jsonLength + 3) & ~3;
    const built: (PartHeader & {
      geometry: THREE.BufferGeometry;
      direct: boolean;
    })[] = [];
    for (const part of header.parts) {
      const positions = new Float32Array(buffer, cursor, part.v * 3);
      cursor += part.v * 3 * 4;
      const normals = new Float32Array(buffer, cursor, part.v * 3);
      cursor += part.v * 3 * 4;
      const uvs = new Float32Array(buffer, cursor, part.v * 2);
      cursor += part.v * 2 * 4;
      const Index = part.short ? Uint16Array : Uint32Array;
      const indices = new Index(buffer, cursor, part.i);
      cursor = (cursor + indices.byteLength + 3) & ~3;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(positions, 3),
      );
      geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      const shared = part.atlas === undefined ? undefined : built[part.atlas];
      if (part.atlas !== undefined && (!shared || shared.atlas !== undefined))
        throw new Error("Invalid atlas reference");
      const direct = singleImage(shared ?? part, uvs);
      if (shared && !direct) shared.direct = false;
      built.push({ ...part, geometry, direct });
      resources.add(geometry);
    }

    // Per-vertex dye indices (u8) follow geometry; upload as a float attr.
    for (const part of built) {
      const dyeBytes = new Uint8Array(buffer, cursor, part.v);
      cursor += part.v;
      if (header.skin) {
        const influences = new Uint8Array(buffer, cursor, part.v * 8);
        cursor += part.v * 8;
        rigs.push(rigGeometry(part.geometry, influences));
      }
      const aDyeIndex = new Float32Array(part.v);
      for (let n = 0; n < part.v; n += 1) aDyeIndex[n] = dyeBytes[n];
      part.geometry.setAttribute(
        "aDyeIndex",
        new THREE.BufferAttribute(aDyeIndex, 1),
      );
    }

    // Reserve offsets synchronously in wire order. Decode independent plates
    // concurrently, still drawing placements within each in authored order.
    const plates = (kind: "diffuse" | "normal" | "gearstack" | "dyeslot") => {
      const row: Promise<THREE.Texture | null>[] = [];
      for (const part of built) {
        if (part.atlas !== undefined) {
          row.push(row[part.atlas]);
          continue;
        }
        const plate = part[kind];
        if (!plate) {
          row.push(Promise.resolve(null));
          continue;
        }
        const start = cursor;
        for (const p of plate.placements) cursor += p.png;
        row.push(
          compositePlate(buffer, start, plate, kind, part.diffuse, part.direct),
        );
      }
      return row;
    };
    const jobs = [
      plates("diffuse"),
      plates("normal"),
      plates("gearstack"),
      plates("dyeslot"),
    ];
    const complete = await Promise.allSettled(jobs.flat());
    const error = complete.find((r) => r.status === "rejected");
    if (error) throw error.reason;
    const [colors, normals, stacks, slots] = await Promise.all(
      jobs.map((row) => Promise.all(row)),
    );
    signal.throwIfAborted();
    const bindings: ReturnType<typeof bindDyes>[] = [];
    built.forEach((part, k) => {
      const diffuse = colors[k];
      if (!diffuse) {
        model.add(new THREE.Mesh(part.geometry, fallbackMaterial));
        return;
      }
      const material = new THREE.MeshStandardMaterial({
        map: diffuse,
        normalMap: normals[k] ?? null,
        metalness: 0.5,
        roughness: 0.5,
        envMapIntensity: 0.4,
        side: THREE.DoubleSide,
      });
      resources.add(material);
      const stack = stacks[k];
      if (stack && part.staticSurface) bindStaticSurface(material, stack);
      else if (stack) bindings.push(bindDyes(material, stack, slots[k], phase));
      model.add(new THREE.Mesh(part.geometry, material));
    });

    function shade(palette: Palette | undefined, applied: number[]) {
      const layers = layersFor(
        selectDyes(header.dyes, palette?.dyes ?? [], applied),
      );
      let animated = false;
      for (const bind of bindings) {
        if (bind(layers, palette?.pattern ?? null)) animated = true;
      }
      return animated;
    }
    shade(undefined, []);
    return { model, rigs, dispose, shade };
  } catch (error) {
    dispose();
    throw error;
  }
}
