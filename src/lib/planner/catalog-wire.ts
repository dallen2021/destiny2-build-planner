import type { CatalogIndex, Summary } from "./catalog-search";

type Facets = Omit<Summary, "hash" | "name" | "icon" | "watermark">;
type Row = [
  hash: number,
  label: number,
  facets: number,
  mark: number,
  sockets: number[],
];
export type CompactIndex = {
  format: "rows1";
  version: string;
  pools: string[];
  prefix: string;
  labels: [string, string][];
  facets: Facets[];
  marks: string[];
  rows: Row[];
};

function dictionary<T>() {
  const ids = new Map<string, number>();
  const values: T[] = [];
  function add(value: T) {
    const key = JSON.stringify(value);
    const existing = ids.get(key);
    if (existing !== undefined) return existing;
    ids.set(key, values.length);
    return values.push(value) - 1;
  }
  return { add, values };
}

// Build time only. A row is an edition, even when the label and icon repeat.
// Never sort or deduplicate socket positions.
export function packCatalog({
  version,
  items,
  pools,
}: CatalogIndex): CompactIndex {
  const common = "/common/destiny2_content/icons/";
  const prefix = items.every((i) => i.icon.startsWith(common)) ? common : "";
  const labels = dictionary<[string, string]>();
  const facets = dictionary<Facets>();
  const marks = dictionary<string>();
  const rows = items.map(
    ({ hash, name, icon, watermark, pools: sockets, ...rest }): Row => [
      hash,
      labels.add([name, icon.slice(prefix.length)]),
      facets.add(rest),
      watermark === undefined ? -1 : marks.add(watermark),
      sockets,
    ],
  );
  return {
    format: "rows1",
    version,
    pools,
    prefix,
    labels: labels.values,
    facets: facets.values,
    marks: marks.values,
    rows,
  };
}

// Map directly into search rows without materializing a second full index.
export function mapCatalog<T>(
  index: CatalogIndex | CompactIndex,
  visit: (item: Summary, sockets: number[]) => T,
) {
  if ("items" in index)
    return index.items.map(({ pools, ...item }) => visit(item, pools));
  if (index.format !== "rows1") throw Error("Unknown catalog format");
  const { labels, facets, marks, prefix } = index;
  return index.rows.map(([hash, label, group, mark, sockets]) => {
    const [name, icon] = labels[label];
    const { kind, type, slot, damage, rarity, ammo, classType } = facets[group];
    if (!Array.isArray(sockets) || (mark !== -1 && marks[mark] === undefined))
      throw Error("Incomplete catalog row");
    return visit(
      {
        hash,
        name,
        kind,
        icon: prefix + icon,
        type,
        slot,
        damage,
        rarity,
        ammo,
        classType,
        watermark: mark === -1 ? undefined : marks[mark],
      },
      sockets,
    );
  });
}
