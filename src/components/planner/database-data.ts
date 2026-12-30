import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { catalogDetail, catalogSearch } from "@/lib/planner/catalog";
import type { CompactIndex } from "@/lib/planner/catalog-wire";
import {
  catalogQuery,
  createCatalogSearch,
  type CatalogIndex,
} from "@/lib/planner/catalog-search";
import { game } from "@/lib/planner/gear";
import type { Item, Mod } from "@/lib/planner/model";
import { weaponIcons } from "./game-icons";

// Every Database request goes through this file, so another source can take
// over without touching the page.
export type Row = ReturnType<typeof catalogSearch>["results"][number];
export type Detail = NonNullable<ReturnType<typeof catalogDetail>>;
type Chunk = ReturnType<typeof catalogSearch>;
export const CHUNK = 40;
// Every match on one page. Larger than the Database will ever be.
export const ALL = 100_000;
export const SIZES = [ALL, 40, 80, 120, 200];

type Entry<T> = {
  data?: T;
  failed?: boolean;
  abort?: AbortController;
  holds: number;
};
// Keeps the most recent answers. A request runs while something holds its key,
// so two readers share one and a search nobody waits for is cancelled.
export class Store<T> {
  private entries = new Map<string, Entry<T>>();
  private listeners = new Set<() => void>();
  private version = 0;
  constructor(private limit: number) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  revision = () => this.version;
  peek(key: string) {
    return this.entries.get(key)?.data;
  }
  failed(key: string) {
    return !!this.entries.get(key)?.failed;
  }
  has(key: string) {
    return this.entries.has(key);
  }
  get size() {
    return this.entries.size;
  }
  clear() {
    for (const entry of this.entries.values()) entry.abort?.abort();
    this.entries.clear();
  }
  hold(key: string) {
    const entry = this.entries.get(key) ?? { holds: 0 };
    // Moving a key to the end marks it as the newest.
    this.entries.delete(key);
    this.entries.set(key, entry);
    entry.holds++;
    if (!entry.data && !entry.abort) void this.load(key, entry);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      entry.holds--;
      // The next reader often arrives in the same tick.
      setTimeout(() => {
        if (entry.holds || !entry.abort) return;
        entry.abort.abort();
        if (this.entries.get(key) === entry) this.entries.delete(key);
      }, 0);
    };
  }
  private async load(key: string, entry: Entry<T>) {
    const abort = (entry.abort = new AbortController());
    if (entry.failed) {
      entry.failed = false;
      this.changed();
    }
    try {
      const ask = (query: string) =>
        fetch("/api/destiny/catalog?" + query, { signal: abort.signal });
      let res = await ask(key);
      // The site was updated since this page loaded. Take the current answer.
      if (res.status === 409) res = await ask(key.replace(/&version=.*/, ""));
      if (!res.ok) throw Error();
      const data: T = await res.json();
      if (abort.signal.aborted) return;
      entry.data = data;
    } catch {
      if (abort.signal.aborted) return;
      entry.failed = true;
    }
    entry.abort = undefined;
    for (const [old, { holds, abort: busy }] of this.entries) {
      if (this.entries.size <= this.limit) break;
      if (!holds && !busy) this.entries.delete(old);
    }
    this.changed();
  }
  private changed() {
    this.version++;
    this.listeners.forEach((listener) => listener());
  }
}
export const searches = new Store<Chunk>(120);
export const details = new Store<Detail>(80);

// The whole Database, searched in the browser. Until it arrives, or if it never
// does, pages come from the server in parts.
type Search = ReturnType<typeof createCatalogSearch>;
let search: Search | undefined;
let fetching: Promise<void> | undefined;
const waiting = new Set<() => void>();
export function loadIndex() {
  return (fetching ??= (async () => {
    try {
      const res = await fetch(
        "/api/destiny/catalog?index=" +
          encodeURIComponent(game.version) +
          "&format=rows1",
      );
      if (!res.ok) throw Error();
      const index: CatalogIndex | CompactIndex = await res.json();
      if (index.version !== game.version) throw Error();
      search = createCatalogSearch(index, { refine: true });
      waiting.forEach((listener) => listener());
    } catch {
      // The next visit to the Database tries again.
      fetching = undefined;
    }
  })());
}
export function dropIndex() {
  search = fetching = undefined;
}
function useIndex() {
  useEffect(() => void loadIndex(), []);
  return useSyncExternalStore(
    (listener) => {
      waiting.add(listener);
      return () => {
        waiting.delete(listener);
      };
    },
    () => search,
    () => undefined,
  );
}

export const noFilters = {
  text: "",
  perks: "",
  kind: "",
  element: "",
  ammo: "",
  type: "",
  class: "",
  slot: "",
  rarity: "",
};
export type Filters = typeof noFilters;
export type Group = Exclude<keyof Filters, "text" | "perks">;
const tokens = ["element", "ammo", "type", "class", "slot", "rarity"] as const;
const only: Record<string, Group[]> = {
  weapon: ["element", "ammo", "type"],
  armor: ["class", "slot"],
};
// One choice per group. A weapon filter and an armor filter never match the
// same item, so picking one clears the other side.
export function toggled(f: Filters, group: Group, value: string): Filters {
  const next = { ...f, [group]: f[group] === value ? "" : value };
  const kind =
    group === "kind"
      ? next.kind
      : next[group] &&
        Object.keys(only).find((side) => only[side].includes(group));
  if (!kind) return next;
  for (const other of only[kind === "weapon" ? "armor" : "weapon"])
    next[other] = "";
  if (next.kind) next.kind = kind;
  return next;
}
export const types = Object.keys(weaponIcons);
export const rarities = ["Exotic", "Legendary", "Rare", "Uncommon", "Common"];
const fold = (value: string) => value.toLowerCase().replaceAll(" ", "");
// The server matches parts of a word, so "fusion rifle" also finds linear
// fusion rifles, "machine gun" submachine guns and "common" uncommon.
const loose = (value: string, all: string[]) =>
  !!value && all.some((o) => o !== value && fold(o).includes(fold(value)));
type Request = { key: string; keep?: (row: Row) => boolean };
export function request(f: Filters): Request {
  const parts = tokens
    .filter((t) => f[t])
    .map((t) => t + ":" + f[t].toLowerCase().replaceAll(" ", "-"));
  // The server reads the first 100 characters.
  const q = [...parts, f.text.trim()].filter(Boolean).join(" ").slice(0, 100);
  const key = new URLSearchParams({ q, kind: f.kind, perks: f.perks.trim() });
  return {
    key: key.toString(),
    keep:
      loose(f.type, types) || loose(f.rarity, rarities)
        ? (r) =>
            (!f.type || r.type === f.type) &&
            (!f.rarity || r.rarity === f.rarity)
        : undefined,
  };
}
const chunkKey = (key: string, offset: number) => key + "&offset=" + offset;
function range(from: number, to: number) {
  const list = [];
  for (let n = from; n < to; n += CHUNK) list.push(n);
  return list;
}
// Which parts of the answer a page needs. Before the total is known it asks for
// all of them at once. A list of everything asks for the parts in view, which
// `reach` gives as the first and the last row.
export type Reach = readonly [number, number];
const start: Reach = [0, CHUNK];
export function plan(
  { key, keep }: Request,
  page: number,
  size: number,
  reach = start,
) {
  const first = page * size;
  const total =
    searches.peek(chunkKey(key, 0)) ?? searches.peek(chunkKey(key, first));
  if (keep) return total ? range(0, Math.max(1, total.count)) : [0];
  if (size === ALL) {
    if (!total) return [0];
    const from = Math.max(1, Math.floor(reach[0] / CHUNK)) * CHUNK;
    return [0, ...range(from, Math.min(reach[1], total.count))];
  }
  const end = first + size;
  return range(
    first,
    total ? Math.max(first + 1, Math.min(end, total.count)) : end,
  );
}
export type Page = {
  id: string;
  // A list of everything has gaps where the server was not asked yet.
  rows: (Row | undefined)[];
  count: number;
  version: string;
  done: boolean;
};
export function read(
  req: Request,
  page: number,
  size: number,
  reach = start,
): Page | undefined {
  const id = [req.key, page, size].join("|");
  const parts = plan(req, page, size, reach);
  if (size === ALL && !req.keep) {
    const total = searches.peek(chunkKey(req.key, 0));
    if (!total?.results) return;
    const { count, version } = total;
    const rows: Page["rows"] = Array.from({ length: count });
    for (const offset of range(0, count))
      searches
        .peek(chunkKey(req.key, offset))
        ?.results.forEach((row, i) => (rows[offset + i] = row));
    const done = parts.every((o) => searches.peek(chunkKey(req.key, o)));
    return { id, rows, count, version, done };
  }
  const rows: Row[] = [];
  let first: Chunk | undefined;
  let done = true;
  for (const offset of parts) {
    const chunk = searches.peek(chunkKey(req.key, offset));
    if (!chunk) {
      done = false;
      break;
    }
    first ??= chunk;
    rows.push(...chunk.results);
  }
  if (!first || (req.keep && !done)) return;
  if (!req.keep)
    return { id, rows, count: first.count, version: first.version, done };
  const kept = rows.filter(req.keep);
  return {
    id,
    rows: kept.slice(page * size, (page + 1) * size),
    count: kept.length,
    version: first.version,
    done,
  };
}
// Every match for a request, from the browser's own copy.
export function matches(run: Search, { key, keep }: Request) {
  const { query, perks, kind } = catalogQuery(new URLSearchParams(key));
  const found = run(query, perks, kind);
  const rows = keep ? found.results.filter(keep) : found.results;
  return { rows, count: rows.length, version: found.version };
}
const idle = (run: () => void) => {
  if (typeof requestIdleCallback === "undefined") {
    const id = setTimeout(run, 200);
    return () => clearTimeout(id);
  }
  const id = requestIdleCallback(run, { timeout: 600 });
  return () => cancelIdleCallback(id);
};
// The page for these filters, or the last one while the next is on its way.
export function useResults(
  filters: Filters,
  page: number,
  size: number,
  wait: number,
  reach = start,
) {
  const req = useMemo(() => request(filters), [filters]);
  const run = useIndex();
  // A typed letter appears first, then the list follows it.
  const later = useDeferredValue(req);
  const all = useMemo(() => run && matches(run, later), [run, later]);
  const caughtUp = later === req;
  const revision = useSyncExternalStore(
    searches.subscribe,
    searches.revision,
    () => 0,
  );
  const [attempt, again] = useState(0);
  const needed = plan(req, page, size, reach).join();
  const now = useMemo(
    (): Page | undefined =>
      all
        ? !caughtUp
          ? undefined
          : {
              ...all,
              id: [req.key, page, size].join("|"),
              rows: all.rows.slice(page * size, (page + 1) * size),
              done: true,
            }
        : revision >= 0
          ? read(req, page, size, reach)
          : undefined,
    [all, caughtUp, req, page, size, revision, reach],
  );
  const [last, keep] = useState<Page>();
  if (now && now !== last) keep(now);
  const local = !!all;
  useEffect(() => {
    if (local) return;
    let release = () => {};
    const start = () => {
      const held = needed
        .split(",")
        .map((offset) => searches.hold(chunkKey(req.key, +offset)));
      release = () => held.forEach((free) => free());
    };
    const first = chunkKey(req.key, +needed.split(",")[0]);
    if (!wait || searches.has(first)) {
      start();
      return () => release();
    }
    const id = setTimeout(start, wait);
    return () => {
      clearTimeout(id);
      release();
    };
  }, [local, req, needed, wait, attempt]);
  const more =
    !local && !!now?.done && !req.keep && (page + 1) * size < now.count;
  useEffect(() => {
    if (!more) return;
    let held: (() => void)[] = [];
    const cancel = idle(() => {
      held = plan(req, page + 1, size).map((offset) =>
        searches.hold(chunkKey(req.key, offset)),
      );
    });
    return () => {
      cancel();
      held.forEach((free) => free());
    };
  }, [req, page, size, more]);
  return {
    result: now ?? last,
    stale: !now,
    // With part of the page on hand this can be true while stale is not.
    failed:
      !local &&
      needed.split(",").some((o) => searches.failed(chunkKey(req.key, +o))),
    retry: () => {
      void loadIndex();
      again(attempt + 1);
    },
  };
}

// Naming the version lets the browser keep the answer for good.
const detailKey = (hash: number | string) =>
  "hash=" +
  encodeURIComponent(hash) +
  "&version=" +
  encodeURIComponent(game.version);
// Reading waits a moment while the pointer runs down the list.
export function useDetail(hash?: number | string | null, wait = 0) {
  const key = hash == null || hash === "" ? "" : detailKey(hash);
  const data = useSyncExternalStore(
    details.subscribe,
    () => details.peek(key),
    () => undefined,
  );
  const failed = useSyncExternalStore(
    details.subscribe,
    () => details.failed(key),
    () => false,
  );
  const [attempt, again] = useState(0);
  useEffect(() => {
    if (!key) return;
    if (!wait) return details.hold(key);
    let release = () => {};
    const id = setTimeout(() => {
      release = details.hold(key);
    }, wait);
    return () => {
      clearTimeout(id);
      release();
    };
  }, [key, wait, attempt]);
  return { data, failed, retry: () => again(attempt + 1) };
}

// Armor of every slot and class can share one name. Those are other pieces, not
// versions of this one.
export const versionsOf = ({ item, versions }: Detail) =>
  versions.filter(
    (v) =>
      item.kind === "weapon" ||
      (v.slot === item.slotName && v.classType === item.classType),
  );
// This watermark is an empty image, so its icon shows no season mark.
const blankMark =
  "/common/destiny2_content/icons/3543d23d9063fbf7332c7f129a74ada2.png";
export const seasonMark = (watermark?: string | null) =>
  watermark && watermark !== blankMark ? watermark : undefined;
const markOf = ({ item }: Detail) => seasonMark(item.iconLayers.watermark);
const sharesMark = (one: Detail) =>
  versionsOf(one).some((v) => seasonMark(v.watermark) === markOf(one));
// Why a version can't be told from the others. Only two versions with a source
// need `others`, because a summary has the mark but not the source.
export function unidentified(
  one: Detail,
  others: (Detail | undefined)[] = [],
): string | undefined {
  const mark = markOf(one);
  if (!one.source) {
    if (!mark) return "no season mark or source";
    return sharesMark(one)
      ? "no source, and another version has the same season mark"
      : undefined;
  }
  return others.some(
    (o) =>
      o &&
      o.item.itemHash !== one.item.itemHash &&
      markOf(o) === mark &&
      o.source === one.source,
  )
    ? "same season mark and source as another version"
    : undefined;
}
// The data has a season mark for nearly every item but no season name, and a
// source for about half. Nothing here is worked out from order, hash or icon.
export function sourceNote(detail: Detail) {
  const why = unidentified(detail);
  if (why) return "Version not identified: " + why + ".";
  if (!detail.source)
    return "Source not listed. The icon shows the season mark.";
  if (!sharesMark(detail)) return detail.source;
  return (
    detail.source +
    (markOf(detail)
      ? " · Another version has the same season mark."
      : " · Another version has no season mark either.")
  );
}
// Several details at once. The request for one that is on hand is not repeated.
export function useDetails(hashes: number[]) {
  const keys = hashes.map(detailKey).join();
  useSyncExternalStore(details.subscribe, details.revision, () => 0);
  useEffect(() => {
    const held = keys.split(",").map((key) => details.hold(key));
    return () => held.forEach((free) => free());
  }, [keys]);
  return hashes.map((hash) => ({
    data: details.peek(detailKey(hash)),
    failed: details.failed(detailKey(hash)),
  }));
}

// A roll is the player's own once one socket differs from the catalog version.
export const isTheoretical = (item: Item, mods: Mod[]) =>
  mods.some((m) =>
    item.sockets.some((s) => s.index === m.index && s.plugHash !== m.hash),
  );
// True when a loaded copy has these picks or can select them. The inspector's
// footer uses the same rule for "Inspect your copy".
export const copyHas = (items: Item[], hash: number | null, mods: Mod[]) =>
  items.some(
    (i) =>
      i.itemHash === hash &&
      mods.every((m) =>
        i.sockets.some(
          (s) =>
            s.index === m.index &&
            (s.plugHash === m.hash ||
              s.reusablePlugs.some(
                (p) => p.plugHash === m.hash && p.canInsert && p.isEnabled,
              )),
        ),
      ),
  );
export type Owned = { count: number; sample: boolean; places: string[] };
// "Hunter Postmaster" for one Guardian, "2 Hunters" for two of the same class.
function placeText(place: string, copies: Item[]) {
  const owners = new Set(copies.map((i) => i.characterId)).size;
  const worn = copies.filter((i) => i.isEquipped).length;
  return (
    (owners > 1 ? owners + " " + place + "s" : place) +
    (worn ? " (" + (worn < copies.length ? worn + " " : "") + "equipped)" : "")
  );
}
// What the loaded gear holds of each item, and where.
export function countOwned(items: Item[], identify: (i: Item) => string) {
  const found = new Map<number, Item[]>();
  for (const i of items)
    if (i.itemHash)
      found.set(i.itemHash, [...(found.get(i.itemHash) ?? []), i]);
  const owned = new Map<number, Owned>();
  for (const [hash, copies] of found) {
    const sample = copies[0].id.startsWith("sample-");
    const places = new Map<string, Item[]>();
    for (const i of sample ? [] : copies) {
      // Without a Guardian, identify() gives the item's class. That is no place.
      const place = [
        (i.characterId || i.location === "vault") &&
          identify(i).split(" · ")[0],
        i.location === "postmaster" && "Postmaster",
      ]
        .filter(Boolean)
        .join(" ");
      if (place) places.set(place, [...(places.get(place) ?? []), i]);
    }
    owned.set(hash, {
      count: copies.length,
      sample,
      places: Array.from(places, ([place, all]) => placeText(place, all)),
    });
  }
  return owned;
}
// Only a complete sync proves that a copy is missing or that the count is all.
// While `complete` is unknown, this says only what is loaded.
export function countText({ count, sample }: Owned, complete?: boolean) {
  if (sample) return count + " sample";
  if (complete === undefined) return count + " loaded";
  return count + (complete ? "" : "+") + " owned";
}
export function ownedText(owned: Owned | undefined, complete?: boolean) {
  if (!owned) return complete ? "You don’t own this" : "No copy loaded";
  if (owned.sample) return owned.count + " in the sample gear";
  return [
    complete === undefined
      ? countText(owned)
      : "You own " + owned.count + (complete ? "" : "+"),
    owned.places.join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}

// Every screenshot in the manifest snapshot is named after its item, so the art
// can load beside the details instead of after them.
export const artPath = (hash: number) =>
  "/common/destiny2_content/screenshots/" + hash + ".jpg";
export function warm(hash: number) {
  return details.hold(detailKey(hash));
}

// A new name, so that a size saved before the whole list was the default does not
// hide it. What is chosen from now on is kept.
const sizeKey = "d2bp:database:page-size";
const resized = new Set<() => void>();
const onResize = (listener: () => void) => {
  resized.add(listener);
  return () => {
    resized.delete(listener);
  };
};
let unsaved = 0;
function readSize() {
  let saved = unsaved;
  try {
    saved ||= Number(localStorage.getItem(sizeKey));
  } catch {}
  return SIZES.includes(saved) ? saved : ALL;
}
export function usePageSize() {
  const size = useSyncExternalStore(onResize, readSize, () => ALL);
  function resize(n: number) {
    unsaved = 0;
    try {
      localStorage.setItem(sizeKey, n === ALL ? "all" : String(n));
    } catch {
      unsaved = n;
    }
    resized.forEach((listener) => listener());
  }
  return [size, resize] as const;
}
