// All catalog filtering runs here. Keep this module usable in a browser without
// loading the manifest, item inspector or any Node dependencies.
import type { DestinyClassType } from "../destiny/inventory";

export type Summary = {
  hash: number;
  name: string;
  kind: "weapon" | "armor";
  icon: string;
  type: string;
  slot: string;
  damage?: string;
  rarity: string;
  ammo?: string;
  classType: DestinyClassType | null;
  watermark?: string;
};

export type CatalogIndex = {
  version: string;
  // One reference per distinct socket. Equal references at different positions
  // still represent independent sockets, e.g. two identical perk pools.
  items: (Summary & { pools: number[] })[];
  pools: string[];
};

export function catalogQuery(params: URLSearchParams) {
  return {
    query: (params.get("q") ?? "").slice(0, 100),
    perks: (params.get("perks") ?? "")
      .slice(0, 160)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4),
    kind: params.get("kind") ?? "",
  };
}

// Compare each field independently. For example, "darci" finds D.A.R.C.I.
export function fold(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
const fields = [
  "name",
  "type",
  "slot",
  "element",
  "ammo",
  "class",
  "rarity",
  "hash",
] as const;
type Field = (typeof fields)[number];
function terms(query: string) {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const colon = word.indexOf(":");
      const prefix = colon > 0 ? word.slice(0, colon).toLowerCase() : "";
      const field = fields.find((key) => key === prefix);
      return { field, term: fold(field ? word.slice(colon + 1) : word) };
    });
}

// Compile once per fetched index. Results never expose the internal pool IDs.
export function createCatalogSearch(index: CatalogIndex) {
  const rows = index.items.map(({ pools, ...item }) => {
    const keys: Record<Field, string> = {
      name: fold(item.name),
      type: fold(item.type ?? ""),
      slot: fold(item.slot ?? ""),
      element: fold(item.damage ?? ""),
      ammo: fold(item.ammo ?? ""),
      class: ["titan", "hunter", "warlock"][item.classType ?? 3] ?? "",
      rarity: fold(item.rarity ?? ""),
      hash: String(item.hash),
    };
    return {
      item,
      keys,
      text: Object.values(keys).join(" "),
      sockets: pools.map((id) => index.pools[id]),
    };
  });
  const all = rows.map((row) => row.item);
  return function search(
    query: string,
    filters: string[],
    kind: string,
    offset = 0,
    limit?: number,
  ) {
    const page = (items: Summary[]) => ({
      version: index.version,
      count: items.length,
      results: items.slice(
        offset,
        limit === undefined ? undefined : offset + limit,
      ),
    });
    if (!query.trim() && !filters.length)
      return page(kind ? all.filter((i) => i.kind === kind) : all);
    const words = terms(query);
    const exact = fold(query);
    const perks = filters.map(fold);
    const priority: Summary[] = [];
    const rest: Summary[] = [];
    for (const { item, keys, text, sockets } of rows) {
      if (kind && kind !== item.kind) continue;
      if (
        !words.every(
          ({ field, term }) =>
            term && (field ? keys[field] : text).includes(term),
        )
      )
        continue;
      if (perks.length && !matches(sockets, perks)) continue;
      if (exact && (keys.name === exact || keys.hash === exact))
        priority.push(item);
      else rest.push(item);
    }
    return page(priority.concat(rest));
  };
}
// Different requested traits must be able to occupy different sockets.
function matches(sockets: string[], filters: string[]) {
  if (sockets.length < filters.length) return false;
  if (filters.length === 1)
    return !!filters[0] && sockets.some((s) => s.includes(filters[0]));
  const choices: number[][] = [];
  for (const filter of filters) {
    if (!filter) return false;
    const positions: number[] = [];
    for (let i = 0; i < sockets.length; i++)
      if (sockets[i].includes(filter)) positions.push(i);
    if (!positions.length) return false;
    choices.push(positions);
  }
  choices.sort((a, b) => a.length - b.length);
  const assign = (n: number, taken: number[]): boolean =>
    n === choices.length ||
    choices[n].some((i) => !taken.includes(i) && assign(n + 1, [...taken, i]));
  return assign(0, []);
}
