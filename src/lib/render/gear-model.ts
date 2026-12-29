import * as THREE from "three";
import { rigGeometry } from "./pose";
import type { GearDye } from "./gear-asset-db";
import { bindDyes, layersFor, selectDyes, type Palette } from "./dye-material";

export async function loadPalette(hash: string, signal: AbortSignal) {
  if (!/^\d{1,10}$/.test(hash) || Number(hash) > 0xffffffff)
    throw new Error("Invalid shader hash");
  const response = await fetch("/api/render/gear/" + hash + "?format=dye1", {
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
export async function loadGear(url: string, signal: AbortSignal) {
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
    diffuse: Plate;
    normal: Plate;
    gearstack: Plate;
    dyeslot: Plate;
  };

  // The slot atlas may occupy a different part of its plate. Align each
  // placement to the matching diffuse rectangle. Codes must not interpolate.
  const compositePlate = async (
    buffer: ArrayBuffer,
    offset: number,
    plate: NonNullable<Plate>,
    kind: "diffuse" | "normal" | "gearstack" | "dyeslot",
    diffuse: Plate,
  ) => {
    const canvas = document.createElement("canvas");
    canvas.width = plate.w;
    canvas.height = plate.h;
    const ctx = canvas.getContext("2d");
    const codes = kind === "dyeslot";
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
    const texture = new THREE.CanvasTexture(canvas);
    resources.add(texture);
    texture.flipY = false;
    if (kind === "diffuse") texture.colorSpace = THREE.SRGBColorSpace;
    if (codes) {
      texture.magFilter = texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
    }
    return texture;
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
    const built: {
      geometry: THREE.BufferGeometry;
      v: number;
      diffuse: Plate;
      normal: Plate;
      gearstack: Plate;
      dyeslot: Plate;
    }[] = [];
    for (const part of header.parts) {
      const positions = new Float32Array(buffer, cursor, part.v * 3);
      cursor += part.v * 3 * 4;
      const normals = new Float32Array(buffer, cursor, part.v * 3);
      cursor += part.v * 3 * 4;
      const uvs = new Float32Array(buffer, cursor, part.v * 2);
      cursor += part.v * 2 * 4;
      const indices = new Uint32Array(buffer, cursor, part.i);
      cursor += part.i * 4;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(positions, 3),
      );
      geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      built.push({
        geometry,
        v: part.v,
        diffuse: part.diffuse,
        normal: part.normal,
        gearstack: part.gearstack,
        dyeslot: part.dyeslot,
      });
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
    const plates = (kind: "diffuse" | "normal" | "gearstack" | "dyeslot") =>
      built.map((part) => {
        const plate = part[kind];
        if (!plate) return Promise.resolve(null);
        const start = cursor;
        for (const p of plate.placements) cursor += p.png;
        return compositePlate(buffer, start, plate, kind, part.diffuse);
      });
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
      if (stack) bindings.push(bindDyes(material, stack, slots[k]));
      model.add(new THREE.Mesh(part.geometry, material));
    });

    function shade(palette: Palette | undefined, applied: number[]) {
      const layers = layersFor(
        selectDyes(header.dyes, palette?.dyes ?? [], applied),
      );
      for (const bind of bindings) bind(layers, palette?.pattern ?? null);
    }
    shade(undefined, []);
    return { model, rigs, dispose, shade };
  } catch (error) {
    dispose();
    throw error;
  }
}
