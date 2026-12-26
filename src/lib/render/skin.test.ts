import { describe, it, expect } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Matrix4 } from "three";
import { readSkin, selectBody } from "./skin";
import { poseTransforms, rigGeometry } from "./pose";

describe("mobile gear index sets", () => {
  const content = {
    geometry: ["wide", "narrow", "shared"],
    textures: ["all", "one", "two"],
    male_index_set: { geometry: [0, 2, 2], textures: [0, 1] },
    female_index_set: { geometry: [1, 2], textures: [2, 0] },
  };
  it("loads one body and its shared pieces exactly once", () => {
    expect(selectBody(content, false)).toEqual({
      geometry: ["wide", "shared"],
      textures: ["all", "one"],
    });
    expect(selectBody(content, true)).toEqual({
      geometry: ["narrow", "shared"],
      textures: ["two", "all"],
    });
  });
  it("uses common geometry or the only available variant", () => {
    expect(selectBody({ geometry: ["common"] }, true)).toEqual({
      geometry: ["common"],
      textures: [],
    });
    expect(
      selectBody({ ...content, female_index_set: undefined }, true),
    ).toEqual(selectBody(content, false));
  });
});

describe("mobile skinning", () => {
  it("decodes rigid joints and the correct two- and four-joint lanes", () => {
    const src = new Uint8Array(96);
    const skin = new Uint8Array(80);
    readSkin(18, 0, undefined, skin);
    src.set([15, 19, 200, 55], 32 + 4);
    readSkin(2049, 9, src, skin);
    src.set([11, 15, 100, 80, 27, 19, 45, 30], 64 + 16);
    readSkin(-2050, 6, src, skin);
    expect([...skin.slice(0, 8)]).toEqual([18, 0, 0, 0, 255, 0, 0, 0]);
    expect([...skin.slice(72)]).toEqual([15, 19, 0, 0, 200, 55, 0, 0]);
    expect([...skin.slice(48, 56)]).toEqual([11, 15, 27, 19, 100, 80, 45, 30]);
  });
  it("leaves unknown or truncated influences in the original pose", () => {
    const skin = new Uint8Array(8);
    for (const marker of [-1, 2.5, 300, NaN, Infinity, 2048, -2049]) {
      readSkin(marker, 0, new Uint8Array(3), skin);
    }
    expect([...skin]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
  it("weights positions, preserves the torso and restores without drift", () => {
    const geometry = new BufferGeometry();
    const bind = [0.3, 0.397, 1.147, 0, 0, 1.3, 0.2, 0.3, 1.34];
    geometry.setAttribute("position", new Float32BufferAttribute(bind, 3));
    geometry.setAttribute(
      "normal",
      new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3),
    );
    const verts = geometry.getAttribute("position");
    const apply = rigGeometry(
      geometry,
      new Uint8Array([
        21, 0, 0, 0, 255, 0, 0, 0, 11, 0, 0, 0, 255, 0, 0, 0, 15, 11, 0, 0, 51,
        204, 0, 0,
      ]),
    );
    apply(new Map([[15, new Matrix4().makeTranslation(1, 0, 0)]]));
    expect(verts.getX(2)).toBeCloseTo(0.4);
    apply(poseTransforms("relaxed"));
    expect(verts.getZ(0)).toBeLessThan(1.03);
    expect(verts.getZ(1)).toBeCloseTo(1.3);
    const relaxed = verts.array.slice();
    apply(poseTransforms("ready"));
    expect(verts.getZ(0)).toBeGreaterThan(1.18);
    apply(poseTransforms("relaxed", true));
    expect([...verts.array].every(Number.isFinite)).toBe(true);
    apply(poseTransforms("relaxed"));
    expect(verts.array).toEqual(relaxed);
    apply(poseTransforms("original"));
    expect(verts.array).toEqual(new Float32Array(bind));
    expect(geometry.getAttribute("normal").getX(0)).toBeCloseTo(1);
  });
});
