import { expect, it } from "vitest";
import { extractGearMeshes } from "./tgxm";

const draw = (
  start_index: number,
  index_count: number,
  dye = 0,
  textures?: string[],
) => ({
  start_index,
  index_count,
  primitive_type: 5,
  lod_category: { value: 0, name: "_lod_category_0" },
  gear_dye_change_color_index: dye,
  shader: { static_textures: textures },
});

// Public mobile geometry has a TGXM table with positions and independent
// strips, followed by passes that can span several of the original strips.
function gear(indices: number[], draws: ReturnType<typeof draw>[]) {
  const mesh = {
    vertex_buffers: [{ file_name: "v", stride: 16 }],
    index_buffer: { file_name: "i", value_byte_size: 2 },
    stage_part_list: draws,
    stage_part_vertex_stream_layout_definitions: [
      {
        formats: [
          { stride: 16, elements: [{ semantic: "position", type: "float4" }] },
        ],
      },
    ],
  };
  const files: Record<string, Uint8Array> = {
    "render_metadata.js": new TextEncoder().encode(
      JSON.stringify({ render_model: { render_meshes: [mesh] } }),
    ),
    v: new Uint8Array(
      new Float32Array(
        Array.from({ length: 7 }, (_, i) => [i, 0, 0, i + 10]).flat(),
      ).buffer,
    ),
    i: new Uint8Array(new Uint16Array(indices).buffer),
  };
  const entries = Object.entries(files);
  let at = 16 + entries.length * 272;
  const data = new Uint8Array(
    at + entries.reduce((n, [, f]) => n + f.byteLength, 0),
  );
  const view = new DataView(data.buffer);
  data.set(new TextEncoder().encode("TGXM"));
  view.setUint32(8, 16, true);
  view.setUint32(12, entries.length, true);
  for (const [k, [name, b]] of entries.entries()) {
    const off = 16 + k * 272;
    data.set(new TextEncoder().encode(name), off);
    view.setUint32(off + 256, at, true);
    view.setUint32(off + 264, b.length, true);
    data.set(b, at);
    at += b.length;
  }
  return extractGearMeshes(data.buffer);
}

it("preserves distinct dyes and original skin lanes across a shared edge and a later depth pass", () => {
  const [m] = gear(
    [2, 0, 1, 65535, 1, 0, 4],
    [draw(0, 3, 1), draw(4, 3, 5), draw(0, 7)],
  );
  expect(m.indices).toEqual([0, 1, 2, 3, 4, 5]);
  expect(m.dyeIndex).toEqual([1, 1, 1, 5, 5, 5]);
  expect(m.positions.filter((_, i) => i % 3 === 0)).toEqual([2, 0, 1, 1, 0, 4]);
  expect(Array.from(m.skin.filter((_, i) => i % 8 === 0))).toEqual([
    12, 10, 11, 11, 10, 14,
  ]);
  expect(m.uvs).toHaveLength(12);
});

it("preserves strip winding, new triangles in a longer pass and genuine second draws", () => {
  const [m] = gear(
    [0, 1, 2, 3, 65535, 0, 1, 2],
    [draw(0, 3), draw(0, 8), draw(0, 8)],
  );
  expect(m.indices).toEqual([0, 1, 2, 1, 3, 2, 0, 1, 2]);
  expect(m.dyeIndex).toHaveLength(4);
});
it("uses complete static map triplets only and separates unknown materials", () => {
  const files = [
    "hand_detail_dif",
    "hand_mrc",
    "hand_norm",
    "hand_dif",
    "hand_detail_norm",
  ];
  const meshes = gear(
    [0, 1, 2, 65535, 1, 2, 3, 65535, 4, 5, 6],
    [
      draw(0, 3, 0, files),
      draw(4, 3, 0, ["hand_mrc", "other_dif", "other_norm"]),
      draw(8, 3, 0, files),
      draw(0, 11),
    ],
  );
  expect(meshes).toHaveLength(2);
  expect(meshes[0].staticMaps).toEqual({
    diffuse: "hand_dif",
    normal: "hand_norm",
    mrc: "hand_mrc",
  });
  expect(meshes[0].indices).toHaveLength(6);
  expect(meshes[1].staticMaps).toBeUndefined();
  expect(meshes[1].indices).toHaveLength(3);
});
it("reads a shared level 0–1 strip once and skips its level 2–3 replacement", () => {
  const high = {
    ...draw(0, 4, 2),
    lod_category: { value: 1, name: "_lod_category_01" },
  };
  const low = {
    ...draw(5, 3, 4),
    lod_category: { value: 8, name: "_lod_category_23" },
  };
  const [m] = gear([0, 1, 2, 3, 65535, 4, 5, 6], [high, low, high, low]);
  expect(m.indices).toEqual([0, 1, 2, 1, 3, 2]);
  expect(m.dyeIndex).toEqual([2, 2, 2, 2]);
});

it("keeps the level 0 dye when a shared pass draws the same faces first", () => {
  const shared = {
    ...draw(0, 7, 3),
    lod_category: { value: 3, name: "_lod_category_0123" },
  };
  const [m] = gear([0, 1, 2, 65535, 3, 4, 5], [shared, draw(0, 3, 1)]);
  expect(m.indices).toHaveLength(6);
  expect(m.dyeIndex).toEqual([1, 1, 1, 3, 3, 3]);
});

it("skips lower detail and degenerate lists while preserving valid faces", () => {
  const list = { ...draw(0, 6), primitive_type: 3 };
  const [m] = gear(
    [2, 2, 1, 3, 5, 6, 1, 2, 3],
    [
      list,
      { ...draw(6, 3), lod_category: { value: 4, name: "_lod_category_1" } },
    ],
  );
  expect(m.positions.filter((_, i) => i % 3 === 0)).toEqual([3, 5, 6]);
});
