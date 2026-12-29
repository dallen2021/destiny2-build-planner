import * as THREE from "three";
import type { GearDye, Remap } from "./gear-asset-db";

export type Palette = { dyes: GearDye[]; pattern: THREE.Texture | null };

// TGXM mobile slot codes in increasing RGB bit order. Red switches to
// secondary, green selects cloth, cyan selects suit. Blue and magenta
// occur along compressed transitions. No slot map means use the mesh.
export const slotLayers = [0, 1, 2, 3, 4, 1, 4, 5];

export function selectDyes(
  defaults: GearDye[],
  shader: GearDye[],
  applied: number[],
) {
  return [0, 1, 2].map((slot) => {
    const own = defaults.filter((d) => d.slot === slot);
    const options = shader.filter((d) => d.slot === slot);
    return (
      own.find((d) => d.locked) ??
      [...options, ...own].find((d) => applied.includes(d.investment)) ??
      options[0] ??
      own[0]
    );
  });
}

const remap = (values: Remap) => new THREE.Vector4(...values);

export function layersFor(dyes: (GearDye | undefined)[]) {
  return dyes.flatMap((dye) =>
    [0, 1].map((side) => {
      const surface = dye?.surfaces?.[side];
      const tint = side ? dye?.secondary : dye?.primary;
      const metal = surface?.metal ?? dye?.metalness ?? 0;
      return {
        tint: new THREE.Vector3(...(tint ?? [0.5, 0.5, 0.5])),
        worn: new THREE.Vector3(...(surface?.worn ?? tint ?? [0.5, 0.5, 0.5])),
        metal: new THREE.Vector2(surface?.wornMetal ?? metal, metal),
        wear: remap(surface?.wear ?? [1, 0, 0, 1]),
        gloss: remap(surface?.gloss ?? [0, 1, 0, 1]),
        wornGloss: remap(surface?.wornGloss ?? [0, 1, 0, 1]),
        glow: new THREE.Vector3(
          ...(surface?.glow ?? dye?.emissive ?? [1, 1, 1]),
        ),
        wisp: dye?.wisp && side ? 1 : 0,
        valid: tint ? 1 : 0,
      };
    }),
  );
}

// Mobile static draws (gloves, collars) use a separate metalness, roughness
// and cavity texture. It has no wear or dye mask. See the undyed path in
// Glubus/destiny-fashion-lab's scene.wgsl.
export function bindStaticSurface(
  material: THREE.MeshStandardMaterial,
  mrc: THREE.Texture,
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.staticSurface = { value: mrc };
    shader.fragmentShader =
      "uniform sampler2D staticSurface;\n" +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
        vec3 finishMRC = texture2D(staticSurface, vMapUv).rgb;
        float roughnessFactor = clamp(finishMRC.g, 0.0525, 1.0);
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "float metalnessFactor = finishMRC.r;",
        )
        .replace(
          "#include <aomap_fragment>",
          `
          #include <aomap_fragment>
          reflectedLight.indirectDiffuse *= finishMRC.b;
          reflectedLight.indirectSpecular *= finishMRC.b;
        `,
        );
  };
  material.customProgramCacheKey = () => "armor-static-mrc-1";
}

// Destiny 2 gearstack conventions documented by the community in
// lowlines/destiny-tgx-loader (three.tgxmaterial) and
// Glubus/destiny-fashion-lab (scene.wgsl). Mobile materials approximate
// game lighting. The packed channels are data, never sRGB colors.
export function bindDyes(
  material: THREE.MeshStandardMaterial,
  stack: THREE.Texture,
  slots: THREE.Texture | null,
  phase: THREE.IUniform<number> = { value: 0 },
) {
  const surfaces = { value: layersFor([undefined, undefined, undefined]) };
  const pattern = { value: null as THREE.Texture | null };
  const hasPattern = { value: false };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      gearChannels: { value: stack },
      dyeCodes: { value: slots },
      dyeMaterials: surfaces,
      starPattern: pattern,
      hasStarPattern: hasPattern,
      wispPhase: phase,
    });
    shader.vertexShader =
      "attribute float aDyeIndex; varying float vDyeIndex; varying vec2 vPatternUv;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvDyeIndex = aDyeIndex; vPatternUv = uv;",
      );
    shader.fragmentShader =
      `
      varying float vDyeIndex;
      varying vec2 vPatternUv;
      uniform sampler2D gearChannels, dyeCodes, starPattern;
      uniform bool hasStarPattern;
      uniform float wispPhase;
      struct ArmorLayer {
        vec3 tint, worn, glow;
        vec2 metal;
        vec4 wear, gloss, wornGloss;
        float valid, wisp;
      };
      uniform ArmorLayer dyeMaterials[6];
      float mapGear(float value, vec4 bounds) {
        float t = value * bounds.y + bounds.x;
        return clamp(t, min(bounds.z, bounds.z+bounds.w), max(bounds.z, bounds.z+bounds.w));
      }
      // The mobile plate supplies stars and filaments, but no game shader
      // program. Two shears curl the clouds past one another in armor UVs.
      // Integer harmonics and repeat wrapping keep the loop continuous.
      float flowingWisp(vec2 uv, vec2 dx, vec2 dy) {
        float t = 6.2831853 * wispPhase;
        vec2 flow = uv;
        flow.x += 0.074 * sin(6.0 * flow.y + 4.0 * t);
        flow.y += 0.065 * sin(7.0 * flow.x - 3.0 * t);
        flow.x += 0.022 * sin(12.0 * flow.y - 5.0 * t);
        vec2 drift = vec2(1., 2.) * wispPhase;
        float cloud = textureGrad(starPattern, flow + drift, dx, dy).r;
        vec2 counter = (2.0 * uv - flow) * 1.72 + vec2(0.38, 0.61);
        float veil = textureGrad(starPattern, counter - drift.yx, dx * 1.72, dy * 1.72).r;
        return 0.76 * cloud * cloud + 0.25 * veil * veil + 0.18 * cloud * veil;
      }
    ` +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      #include <map_fragment>
      vec4 packedGear = texture2D(gearChannels, vMapUv);
      int layer = int(clamp(floor(vDyeIndex + 0.5), 0.0, 5.0));
      ${
        slots
          ? `
        vec4 code = texture2D(dyeCodes, vMapUv);
        const int table[8] = int[8](${slotLayers.join(",")});
        int bits = int(dot(step(vec3(0.5), code.rgb), vec3(1., 2., 4.)));
        if (code.a > 0.5 && bits != 0) layer = table[bits];
      `
          : ""
      }
      ArmorLayer dye = dyeMaterials[layer];
      float alphaByte = packedGear.a * 255.0;
      float mask = step(40.0, alphaByte) * dye.valid;
      float finish = mapGear(saturate((alphaByte - 48.0) / 207.0), dye.wear);
      vec3 tone = mix(dye.worn, dye.tint, finish);
      // The star layer has an HDR tint. Applying that entire value as a
      // diffuse color clips the chest plate to pink. Keep the highlight
      // energy in the authored wisp pattern instead.
      float peak = max(1.0, max(tone.r, max(tone.g, tone.b)));
      tone = mix(tone, tone / (peak * peak), dye.wisp);
      vec3 base = diffuseColor.rgb;
      vec3 tinted = mix(2.0*base*tone, 1.0-2.0*(1.0-base)*(1.0-tone), step(vec3(0.5),base));
      diffuseColor.rgb = max(vec3(0.), mix(base,tinted,mask));
    `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
      #include <metalnessmap_fragment>
      float coatedMetal = mix(dye.metal.x, dye.metal.y, finish);
      metalnessFactor = saturate(mix(alphaByte / 32.0, coatedMetal, mask));
      float smoothness = mix(mapGear(packedGear.g,dye.wornGloss), mapGear(packedGear.g,dye.gloss),finish);
      roughnessFactor = clamp(1.0-mix(packedGear.g, smoothness, mask),0.055,1.0);
    `,
        )
        .replace(
          "#include <aomap_fragment>",
          `
      #include <aomap_fragment>
      reflectedLight.indirectDiffuse *= packedGear.r;
      reflectedLight.indirectSpecular *= packedGear.r;
    `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
      #include <emissivemap_fragment>
      float lightMask = saturate((packedGear.b * 255.0 - 40.0) / 215.0);
      totalEmissiveRadiance += dye.glow * lightMask;
      if (hasStarPattern) {
        vec2 uv = vPatternUv * 2.0;
        // Take derivatives before the per-pixel branch at dye boundaries.
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        if (dye.wisp * mask > 0.0) {
          totalEmissiveRadiance += dye.tint * flowingWisp(uv, dx, dy);
        }
      }
    `,
        );
  };
  material.customProgramCacheKey = () =>
    slots ? "armor-layer-2" : "armor-vertex-2";
  return (
    layers: ReturnType<typeof layersFor>,
    texture: THREE.Texture | null,
  ) => {
    surfaces.value = layers;
    pattern.value = texture;
    hasPattern.value = !!texture && layers.some((l) => l.valid && l.wisp);
    return hasPattern.value;
  };
}
