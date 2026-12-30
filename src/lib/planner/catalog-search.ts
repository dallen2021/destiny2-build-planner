// All catalog filtering runs here. Keep this module usable in a browser without
// loading the manifest, item inspector or any Node dependencies.
import { mapCatalog, type CompactIndex } from "./catalog-wire";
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

// Build text keys once when the browser or server receives the index.
export function createCatalogSearch(
  index: CatalogIndex | CompactIndex,
  { refine = false } = {},
) {
  const { pools, version } = index;
  // Thousands of items share only a handful of labels per facet.
  const labels = new Map<string, string>();
  function label(value?: string) {
    if (!value) return "";
    let text = labels.get(value);
    if (text === undefined) {
      text = fold(value);
      labels.set(value, text);
    }
    return text;
  }
  const rows = mapCatalog(index, (item, sockets) => {
    const keys: Record<Field, string> = {
      name: fold(item.name),
      type: label(item.type),
      slot: label(item.slot),
      element: label(item.damage),
      ammo: label(item.ammo),
      class: ["titan", "hunter", "warlock"][item.classType ?? 3] ?? "",
      rarity: label(item.rarity),
      hash: String(item.hash),
    };
    return { item, sockets, keys, text: Object.values(keys).join(" ") };
  });

  function group(source: typeof rows) {
    return { rows: source, items: source.map((row) => row.item) };
  }
  const all = group(rows),
    weapons = group(rows.filter((r) => r.item.kind === "weapon")),
    armor = group(rows.filter((r) => r.item.kind === "armor"));
  // Only the browser opts in. Keep a single unsorted match set, including
  // off-page rows. Exact-name promotion depends on the current query.
  let previous:
    | {
        words: ReturnType<typeof terms>;
        perks: string[];
        kind: string;
        rows: typeof rows;
      }
    | undefined;

  return function search(
    query: string,
    filters: string[],
    kind: string,
    offset = 0,
    limit?: number,
  ) {
    const page = (items: Summary[]) => ({
      version,
      count: items.length,
      results: items.slice(
        offset,
        limit === undefined ? undefined : offset + limit,
      ),
    });
    const source = !kind
      ? all
      : kind === "weapon"
        ? weapons
        : kind === "armor"
          ? armor
          : undefined;
    if (!source) return page([]);
    if (!query.trim() && !filters.length) {
      previous = undefined;
      return page(source.items);
    }
    const words = terms(query);
    const exact = fold(query);
    const perks = filters.map(fold);
    if (perks.includes("") || words.some((w) => !w.term)) return page([]);
    // Compare parsed terms. Typing a colon can turn plain text into a
    // field filter, and shortening a word can bring back discarded rows.
    const prior = previous;
    const narrower =
      prior &&
      prior.kind === kind &&
      prior.words.every((old) =>
        words.some((w) => w.field === old.field && w.term.includes(old.term)),
      ) &&
      prior.perks.every((p, i) => perks[i]?.includes(p));
    const samePerks =
      narrower &&
      prior.perks.length === perks.length &&
      prior.perks.every((p, i) => p === perks[i]);
    const tests = samePerks
      ? []
      : perks.map((term) => poolMatcher(pools, term));
    const found: typeof rows | undefined = refine ? [] : undefined;
    const priority: Summary[] = [];
    const rest: Summary[] = [];
    for (const row of narrower ? prior.rows : source.rows) {
      const { item, keys, text, sockets } = row;
      if (
        !words.every(({ field, term }) =>
          (field ? keys[field] : text).includes(term),
        )
      )
        continue;
      if (tests.length && !matches(sockets, tests)) continue;
      found?.push(row);
      if (exact && (keys.name === exact || keys.hash === exact))
        priority.push(item);
      else rest.push(item);
    }
    if (found) previous = { kind, words, perks, rows: found };
    return page(priority.length ? priority.concat(rest) : rest);
  };
}

// Check a shared pool only on its first visit for this term and query.
// 0 is untested, 1 is absent and 2 is present. Socket positions stay distinct.
function poolMatcher(pools: string[], term: string) {
  const memo = new Uint8Array(pools.length);
  return (id: number) => {
    if (!memo[id]) memo[id] = pools[id].includes(term) ? 2 : 1;
    return memo[id] === 2;
  };
}

// Different requested traits must be able to occupy different sockets.
function matches(sockets: number[], filters: ((id: number) => boolean)[]) {
  if (sockets.length < filters.length) return false;
  if (filters.length === 1) return sockets.some(filters[0]);
  const choices: number[][] = [];
  for (const filter of filters) {
    const positions: number[] = [];
    for (let i = 0; i < sockets.length; i++)
      if (filter(sockets[i])) positions.push(i);
    if (!positions.length) return false;
    choices.push(positions);
  }
  choices.sort((a, b) => a.length - b.length);
  const assign = (n: number, taken: number[]): boolean =>
    n === choices.length ||
    choices[n].some((i) => !taken.includes(i) && assign(n + 1, [...taken, i]));
  return assign(0, []);
}
