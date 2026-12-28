import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { catalogDetail, catalogSearch } from "@/lib/planner/catalog";
import {
  catalogQuery,
  createCatalogSearch,
  type CatalogIndex,
} from "@/lib/planner/catalog-search";
import { game } from "@/lib/planner/gear";
import { weaponIcons } from "./game-icons";

// Every Database request goes through this file, so another source can take
// over without touching the page.
export type Row = ReturnType<typeof catalogSearch>["results"][number];
export type Detail = NonNullable<ReturnType<typeof catalogDetail>>;
type Chunk = ReturnType<typeof catalogSearch>;
export const CHUNK = 40;
export const SIZES = [40, 80, 120, 200];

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
        "/api/destiny/catalog?index=" + encodeURIComponent(game.version),
      );
      if (!res.ok) throw Error();
      const index: CatalogIndex = await res.json();
      if (index.version !== game.version) throw Error();
      search = createCatalogSearch(index);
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
// all of them at once.
export function plan({ key, keep }: Request, page: number, size: number) {
  const start = page * size;
  const total =
    searches.peek(chunkKey(key, 0)) ?? searches.peek(chunkKey(key, start));
  if (keep) return total ? range(0, Math.max(1, total.count)) : [0];
  const end = start + size;
  return range(
    start,
    total ? Math.max(start + 1, Math.min(end, total.count)) : end,
  );
}
export type Page = {
  id: string;
  rows: Row[];
  count: number;
  version: string;
  done: boolean;
};
export function read(
  req: Request,
  page: number,
  size: number,
): Page | undefined {
  const id = [req.key, page, size].join("|");
  const rows: Row[] = [];
  let first: Chunk | undefined;
  let done = true;
  for (const offset of plan(req, page, size)) {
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
  const needed = plan(req, page, size).join();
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
          ? read(req, page, size)
          : undefined,
    [all, caughtUp, req, page, size, revision],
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
// Every screenshot in the manifest snapshot is named after its item, so the art
// can load beside the details instead of after them.
export const artPath = (hash: number) =>
  "/common/destiny2_content/screenshots/" + hash + ".jpg";
export function warm(hash: number) {
  return details.hold(detailKey(hash));
}

const sizeKey = "d2bp:database:size";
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
  return SIZES.includes(saved) ? saved : SIZES[0];
}
export function usePageSize() {
  const size = useSyncExternalStore(onResize, readSize, () => SIZES[0]);
  function resize(n: number) {
    unsaved = 0;
    try {
      localStorage.setItem(sizeKey, String(n));
    } catch {
      unsaved = n;
    }
    resized.forEach((listener) => listener());
  }
  return [size, resize] as const;
}
