// Mobile single-pass skin buffers pack each set of influences in 32-byte
// blocks. Position.w is either a rigid joint or a signed block selector.
// Positive selectors hold 8 pairs, negative selectors hold 4 quadruples.
// Preserve the vertex's lane even for a shared final block.
export function readSkin(
  marker: number,
  vertex: number,
  source: Uint8Array | undefined,
  target: Uint8Array,
) {
  const offset = vertex * 8;
  if (!Number.isInteger(marker)) return;
  if (marker >= 0 && marker < 256) {
    target[offset] = marker;
    target[offset + 4] = 255;
    return;
  }
  if (!source || Math.abs(marker) < 2048) return;
  const lanes = marker < 0 ? 4 : 8;
  const start =
    (Math.abs(marker) - 2048) * 32 + (vertex % lanes) * (32 / lanes);
  if (start + 32 / lanes > source.length) return;
  for (let i = 0; i < 16 / lanes; i += 2) {
    const ptr = start + i * 2;
    target[offset + i] = source[ptr];
    target[offset + i + 1] = source[ptr + 1];
    target[offset + i + 4] = source[ptr + 2];
    target[offset + i + 5] = source[ptr + 3];
  }
}

type IndexSet = { geometry?: number[]; textures?: number[] };
export type GearContent = {
  platform?: string;
  geometry?: string[];
  textures?: string[];
  male_index_set?: IndexSet;
  female_index_set?: IndexSet;
};

// The two body meshes overlap in bind space. Select the matching geometry
// before downloading anything. Shared glove/neck containers may appear in both.
export function selectBody(content: GearContent, female: boolean) {
  const primary = female ? content.female_index_set : content.male_index_set;
  const fallback = female ? content.male_index_set : content.female_index_set;
  const set = primary?.geometry?.length ? primary : fallback;
  const select = (files: string[] = [], idx?: number[]) =>
    idx?.length
      ? [...new Set(idx.flatMap((i) => (files[i] ? [files[i]] : [])))]
      : files;
  return {
    geometry: select(content.geometry, set?.geometry),
    textures: select(content.textures, set?.textures),
  };
}
