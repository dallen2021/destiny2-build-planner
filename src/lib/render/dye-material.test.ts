import { describe, it, expect, vi } from "vitest";
import { loadPalette } from "./gear-model";
import {
  MeshStandardMaterial,
  ShaderLib,
  Texture,
  type WebGLRenderer,
} from "three";
import {
  bindDyes,
  bindStaticSurface,
  layersFor,
  selectDyes,
  slotLayers,
} from "./dye-material";
import type { GearDye } from "./gear-asset-db";

function dye(slot: number, investment: number, locked = false): GearDye {
  return {
    slot,
    investment,
    locked,
    primary: [1, 0.4, 0],
    secondary: [4, 0.2, 10],
    emissive: [1, 1, 1],
    metalness: 1,
    roughness: 0,
    cloth: false,
  };
}

function compile(material: MeshStandardMaterial) {
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
    typeof material.onBeforeCompile
  >[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

it("keeps the static metal, roughness and cavity maps out of the shader palette", () => {
  const material = new MeshStandardMaterial();
  const mrc = new Texture();
  bindStaticSurface(material, mrc);
  const shader = compile(material);
  expect(shader.uniforms.staticSurface.value).toBe(mrc);
  expect(shader.fragmentShader).toContain("metalnessFactor = finishMRC.r");
  expect(shader.fragmentShader).toContain(
    "roughnessFactor = clamp(finishMRC.g",
  );
  expect(shader.fragmentShader).toContain("indirectDiffuse *= finishMRC.b");
  expect(shader.fragmentShader).not.toContain("dyeMaterials");
});

it("samples wisp patterns in original UVs and armor channels in mapped UVs", () => {
  const material = new MeshStandardMaterial();
  bindDyes(material, new Texture(), new Texture());
  const shader = compile(material);
  expect(shader.vertexShader).toContain("vPatternUv = uv;");
  expect(shader.fragmentShader).toContain("vec2 uv = vPatternUv * 2.0;");
  expect(shader.fragmentShader).toContain("textureGrad(starPattern, flow");
  expect(shader.fragmentShader).toContain("if (dye.wisp * mask > 0.0)");
  expect(shader.fragmentShader).toContain("texture2D(dyeCodes, vMapUv)");
  expect(shader.fragmentShader).toContain("texture2D(gearChannels, vMapUv)");
});

it("shares phase across pieces and only runs for resolved wisp materials", () => {
  const phase = { value: 0 };
  const pattern = new Texture();
  const ordinary = dye(0, 12);
  const star = { ...ordinary, investment: 13, wisp: true };
  for (const slots of [null, new Texture()]) {
    const material = new MeshStandardMaterial();
    const shade = bindDyes(material, new Texture(), slots, phase);
    const { uniforms } = compile(material);
    expect(uniforms.wispPhase).toBe(phase);
    expect(uniforms.hasStarPattern.value).toBe(false);
    const layers = layersFor(selectDyes([], [ordinary, star], [13]));
    expect(layers.map((l) => l.wisp)).toEqual([0, 1, 0, 0, 0, 0]);
    expect(shade(layers, null)).toBe(false);
    expect(shade(layers, pattern)).toBe(true);
    expect(uniforms.hasStarPattern.value).toBe(true);
    expect(uniforms.starPattern.value).toBe(pattern);
    const locked = layersFor(selectDyes([dye(0, 1, true)], [star], [13]));
    expect(shade(locked, pattern)).toBe(false);
    expect(uniforms.hasStarPattern.value).toBe(false);
    expect(shade(layersFor([ordinary]), null)).toBe(false);
    expect(uniforms.starPattern.value).toBeNull();
  }
});

describe("armor dye selection", () => {
  it("only requests public definition hashes and forwards cancellation", async () => {
    const signal = new AbortController().signal;
    const header = new TextEncoder().encode(
      JSON.stringify({ dyes: [dye(0, 1)], wisp: 0 }),
    );
    const data = new Uint8Array(4 + header.length);
    new DataView(data.buffer).setUint32(0, header.length, true);
    data.set(header, 4);
    const fetch = vi.fn().mockResolvedValue(new Response(data));
    vi.stubGlobal("fetch", fetch);
    try {
      for (const invalid of [
        "-1",
        "../other",
        "4294967296",
        "1000000000000000000",
      ]) {
        await expect(loadPalette(invalid, signal)).rejects.toThrow(
          "Invalid shader hash",
        );
      }
      const result = await loadPalette("4294967295", signal);
      expect(fetch).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledWith(
        "/api/render/gear/4294967295?format=dye1",
        { signal },
      );
      expect(result.dyes).toEqual([dye(0, 1)]);
      expect(result.pattern).toBeNull();
      result.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("maps black/red, green/yellow and cyan/white to separate finishes", () => {
    expect([0, 1, 2, 3, 6, 7].map((code) => slotLayers[code])).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });
  it("uses the exact equipped investment within a slot without losing other slots", () => {
    const owned = [dye(0, 11), dye(1, 12), dye(2, 13, true)];
    const shader = [dye(0, 31), dye(2, 32), dye(0, 41), dye(1, 42)];
    expect(
      selectDyes(owned, shader, [41, 32]).map((d) => d?.investment),
    ).toEqual([41, 42, 13]);
    expect(selectDyes(owned, [], [])).toEqual(owned);
    expect(selectDyes([], shader, [1]).map((d) => d?.investment)).toEqual([
      31, 42, 32,
    ]);
  });
  it("does not substitute a different slot for a missing one or clip HDR tints", () => {
    const layers = layersFor(
      selectDyes([], [{ ...dye(1, 12), wisp: true }], []),
    );
    expect(layers.map((l) => l.valid)).toEqual([0, 0, 1, 1, 0, 0]);
    expect(layers.map((l) => l.wisp)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(layers[2].tint.toArray()).toEqual([1, 0.4, 0]);
    expect(layers[3].tint.toArray()).toEqual([4, 0.2, 10]);
  });
});
