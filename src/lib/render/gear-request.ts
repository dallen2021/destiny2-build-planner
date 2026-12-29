export type GearItem = {
  hash: string;
  shader?: string | null;
  dyes?: number[];
};

export function gearUrl(item: GearItem, female: boolean) {
  const params = new URLSearchParams({
    format: "rig1",
    compact: "1",
    body: female ? "1" : "0",
  });
  if (item.shader) params.set("shader", item.shader);
  if (item.dyes?.length) params.set("dyes", item.dyes.join(","));
  return "/api/render/gear/" + item.hash + "?" + params;
}

// Keep appearance out of the geometry cache key. The startup hints must match
// the exact URL the renderer will fetch, including the body and format.
export function gearRequest(url: string) {
  const { pathname, searchParams } = new URL(url, "https://localhost");
  const shader = searchParams.get("shader") ?? "";
  const applied = (searchParams.get("dyes") ?? "")
    .split(",")
    .map(Number)
    .filter(Boolean);
  searchParams.delete("shader");
  searchParams.delete("dyes");
  searchParams.set("materials", "2");
  return { key: pathname + "?" + searchParams, shader, applied };
}

export function paletteUrl(hash: string) {
  return "/api/render/gear/" + hash + "?format=dye1";
}
