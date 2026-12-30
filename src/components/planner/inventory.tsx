import {
  useEffect,
  useLayoutEffect,
  useState,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  ChevronsUp,
  CircleCheck,
  Copy,
  LayoutGrid,
  List,
  Pin,
  Search,
  MessageSquareText,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ITEM_TAGS, type ItemTagMap } from "@/lib/destiny/tags";
import { inAccount } from "./marks";
import { usableAlternative } from "@/lib/planner/roll-validation";
import { prepareVaultReview } from "@/lib/destiny/vault-clean";
import {
  reportedStat,
  SLOTS,
  STATS,
  WEAPONS,
  setName,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { game, selectedRoll } from "@/lib/planner/gear";
import { champion, champions, Face, tagOrder, type Champion } from "./marks";
import { pieceTotal } from "./stat-check";
import { GameImage, Select, statesBeyond } from "./parts";
import {
  allClear,
  copyNotes,
  sharedAdvice,
  type CopyNotes,
} from "./vault-notes";
import { ammoTypes, elements } from "./vault-view";

export const slots = [...WEAPONS, ...SLOTS];
export const defaults = {
  query: "",
  filters: [] as string[],
  sort: "default",
  matches: false,
  active: false,
  list: false,
  limit: 80,
  pair: [] as string[],
};
export type Browse = typeof defaults;

const reviewGroups = [
  ["Review", "Worth a look. Nothing protects these."],
  ["Verify", "Data is incomplete. Check in game first."],
  ["Keep", "The signals favor keeping these."],
  ["Protected", "Equipped, locked, saved, tagged or otherwise in use."],
] as const;
// Choices within a group widen the search. Each further group narrows it.
const facetGroups: [string, string[]][] = [
  [
    "Status",
    [
      "Draft",
      "Used",
      "Pinned",
      "Excluded",
      "Duplicates",
      "Masterwork",
      "Locked",
    ],
  ],
  ["Location", ["equipped", "carried", "vault", "account", "postmaster"]],
  ["Rarity", ["Exotic", "Legendary"]],
  ["Element", elements],
  ["Ammo", ammoTypes],
  ["Champion", Object.keys(champions)],
  ["Tier", [5, 4, 3, 2, 1].map((n) => "Tier " + n)],
  ["Tags", [...ITEM_TAGS]],
];
const setPrefix = "Set: ";
const facetLabel = (f: string) =>
  f === "Used"
    ? "In a saved build"
    : f === "Draft"
      ? "In draft"
      : f[0].toUpperCase() + f.slice(1);
// Resolve the OR groups once per query, even when a Vault contains
// hundreds of copies. Different groups are always ANDed together.
function groupFilters(filters: string[]) {
  const groups = new Map<string, string[]>();
  for (const f of filters) {
    const group = reviewGroups.some(([g]) => g === f)
      ? "Review"
      : f.startsWith(setPrefix)
        ? "Set"
        : (facetGroups.find(([, list]) => list.includes(f))?.[0] ?? f);
    const list = groups.get(group);
    if (list) list.push(f);
    else groups.set(group, [f]);
  }
  return Array.from(groups.values());
}
export function meets(filters: string[], facets: Set<string>) {
  return groupFilters(filters).every((group) =>
    group.some((f) => facets.has(f)),
  );
}
// Phones type curly apostrophes; item names use straight ones.
const plain = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'");
export function perkMatch(item: Item, query: string, installedOnly: boolean) {
  if (query.length < 3 || plain(item.name).includes(query)) return;
  for (const s of item.sockets)
    if (s.isVisible && s.isEnabled && plain(s.name).includes(query))
      return { name: s.name, installed: true };
  if (!installedOnly)
    for (const s of item.sockets)
      for (const p of s.reusablePlugs)
        if (usableAlternative(s, p) && plain(p.name).includes(query))
          return { name: p.name, installed: false };
}

// The immutable item owns its static labels. Tags, pins, build membership,
// duplicate counts, owner labels and cleanup advice all follow the current view.
function staticFacets(i: Item) {
  const set = setName(i);
  return [
    i.rarity,
    inAccount(i) ? "account" : i.location,
    set && setPrefix + set,
    i.state.masterworked && "Masterwork",
    i.state.locked && "Locked",
    i.damageType.name,
    i.inspector?.ammoType,
    champion(i),
    i.gearTier && "Tier " + i.gearTier,
  ].filter((f): f is string => !!f);
}

function describe(i: Item, facets: string[]) {
  const fields = [
    i.name,
    // Keep the original spelling and accept compact names such as DARCI.
    i.name.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, ""),
    i.slotName,
    i.family,
    i.className,
    i.itemHash,
    i.inspector?.archetype?.name,
    ...facets,
  ];
  const alternatives: string[] = [];
  for (const s of i.sockets) {
    if (!s.isVisible || !s.isEnabled) continue;
    fields.push(s.name);
    for (const p of s.reusablePlugs)
      if (usableAlternative(s, p)) alternatives.push(p.name);
  }
  const installed = plain(fields.join(" "));
  return {
    installed,
    any: alternatives.length
      ? installed + " " + plain(alternatives.join(" "))
      : installed,
  };
}
const labels = new WeakMap<
  Item,
  { facets: string[]; text?: ReturnType<typeof describe> }
>();

export function gearFilter({
  copyCount,
  browse: { query, filters, active },
  tags,
  draft,
  used,
  selected,
  identify,
  review,
}: {
  copyCount: (i: Item) => number;
  browse: Pick<Browse, "query" | "filters" | "active">;
  tags: ItemTagMap;
  draft: Draft;
  used: Set<string>;
  selected: Set<string>;
  identify: (i: Item) => string;
  review?: (i: Item) => string | undefined;
}) {
  const needle = plain(query.trim());
  if (!needle && !filters.length) return () => true;
  const words = needle ? needle.split(/\s+/) : [];
  const groups = groupFilters(filters);
  const pinned = new Set(draft.pins);
  const excluded = new Set(draft.excluded);
  return (i: Item) => {
    let info = labels.get(i);
    if (!info) labels.set(i, (info = { facets: staticFacets(i) }));
    // A filter-only request need never visit all the reusable plug pools.
    const matches = () => {
      const fields = (info.text ??= describe(i, info.facets));
      return active ? fields.installed : fields.any;
    };
    if (!groups.length && words.every((w) => matches().includes(w)))
      return true;
    const current = [
      review?.(i),
      ...(tags[i.id] ?? []),
      used.has(i.id) && "Used",
      pinned.has(i.id) && "Pinned",
      excluded.has(i.id) && "Excluded",
      selected.has(i.id) && "Draft",
      copyCount(i) > 1 && "Duplicates",
    ];
    for (const group of groups)
      if (!group.some((f) => info.facets.includes(f) || current.includes(f)))
        return false;
    if (!needle) return true;
    const text = matches();
    const extra = plain(
      [inAccount(i) ? "Account" : identify(i), ...current.filter(Boolean)].join(
        " ",
      ),
    );
    return words.every((w) => text.includes(w) || extra.includes(w));
  };
}
// The results are one Tab stop. Arrow keys follow what is on screen, so they
// cross sections and work the same in every layout.
export function moveFocus(
  e: KeyboardEvent<HTMLElement>,
  root: HTMLElement | null,
  selector: string,
) {
  // Typing in the search comes through here too, and measuring is slow.
  if (!/^(Arrow|Home$|End$)/.test(e.key)) return;
  if (!(e.target as Element).matches(selector)) return;
  const all = Array.from(
    root?.querySelectorAll<HTMLButtonElement>(selector) ?? [],
  );
  // Leaves out tiles in a column that a phone hides.
  const visible = all.filter((t) => t.getClientRects().length);
  const tiles = visible.length ? visible : all;
  const index = tiles.indexOf(e.target as HTMLButtonElement);
  if (index < 0) return;
  let next: HTMLButtonElement | undefined;
  if (e.key === "ArrowLeft") next = tiles[index - 1];
  else if (e.key === "ArrowRight") next = tiles[index + 1];
  else if (e.key === "Home") next = tiles[0];
  else if (e.key === "End") next = tiles[tiles.length - 1];
  else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    const down = e.key === "ArrowDown";
    const from = tiles[index].getBoundingClientRect();
    const x = from.left + from.width / 2;
    let best = Infinity;
    for (const tile of tiles) {
      const box = tile.getBoundingClientRect();
      const dy = down ? box.top - from.top : from.top - box.top;
      if (dy < 8) continue;
      const score = dy * 4 + Math.abs(box.left + box.width / 2 - x);
      if (score < best) {
        best = score;
        next = tile;
      }
    }
  } else return;
  e.preventDefault();
  next?.focus();
}
// The stat total, unless a reading is missing.
function totalText(item: Item) {
  const { label, value } = pieceTotal(
    STATS.map((_, i) => reportedStat(item, i)),
  );
  return value === "—"
    ? "No stats"
    : value + (label === "Total" ? "" : " from " + label);
}
const chosenAfter = (filters: string[], v: string) =>
  filters.includes(v) ? filters.filter((f) => f !== v) : [...filters, v];
export function SearchBox({
  value,
  change,
}: {
  value: string;
  change: (query: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function find(e: globalThis.KeyboardEvent) {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target as Element;
      if (
        e.defaultPrevented ||
        at.closest?.("input, textarea, select, [contenteditable], dialog")
      )
        return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    document.addEventListener("keydown", find);
    return () => document.removeEventListener("keydown", find);
  }, []);
  return (
    <label className="finder">
      <Search size={17} aria-hidden="true" />
      <input
        ref={input}
        aria-label="Search gear and perks"
        aria-keyshortcuts="/"
        placeholder="Search gear, perks, sets"
        type="search"
        value={value}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !value) return;
          e.preventDefault();
          e.stopPropagation();
          change("");
        }}
      />
      {!value && <kbd aria-hidden="true">/</kbd>}
    </label>
  );
}
export function FilterToggle({
  open,
  count,
  toggle,
}: {
  open: boolean;
  count: number;
  toggle: () => void;
}) {
  return (
    <button className="ghost" aria-expanded={open} onClick={toggle}>
      <SlidersHorizontal size={16} aria-hidden="true" />
      Filters
      {count > 0 && <span className="count">{count}</span>}
    </button>
  );
}
export function FilterPanel({
  items,
  filters,
  change,
}: {
  items: Item[];
  filters: string[];
  change: (filters: string[]) => void;
}) {
  const sets = useMemo(
    () => Array.from(new Set(items.map(setName).filter(Boolean))).sort(),
    [items],
  );
  const chips = (list: readonly string[]) =>
    list.map((f) => (
      <button
        key={f}
        className="chip"
        aria-pressed={filters.includes(f)}
        onClick={() => change(chosenAfter(filters, f))}
      >
        <GameImage path={game.damage[f]?.icon ?? champions[f as Champion]} />
        {facetLabel(f.replace(setPrefix, ""))}
      </button>
    ));
  return (
    <div className="filter-panel">
      {facetGroups.map(([name, list]) => (
        <div key={name} role="group" aria-label={name}>
          <h3>{name}</h3>
          {chips(list)}
        </div>
      ))}
      {sets.length > 0 && (
        <div role="group" aria-label="Armor set">
          <h3>Armor set</h3>
          {chips(sets.map((s) => setPrefix + s))}
        </div>
      )}
    </div>
  );
}
export function ActiveFilters({
  count,
  browse: { query, filters, active },
  update,
  clear,
  children,
}: {
  count: number;
  browse: Pick<Browse, "query" | "filters" | "active">;
  update: (patch: Partial<Browse>) => void;
  clear: () => void;
  children?: ReactNode;
}) {
  if (!query && !filters.length && !active) return null;
  return (
    <div className="chips">
      <span aria-live="polite">
        {count} {count === 1 ? "result" : "results"}
      </span>
      {filters.map((f) => (
        <button
          key={f}
          className="chip"
          aria-pressed
          aria-label={"Remove filter " + facetLabel(f)}
          onClick={() => update({ filters: chosenAfter(filters, f) })}
        >
          {facetLabel(f)}
          <X size={13} aria-hidden="true" />
        </button>
      ))}
      <label className="toggle">
        <input
          type="checkbox"
          checked={active}
          onChange={() => update({ active: !active })}
        />
        Installed perks only
      </label>
      {children}
      <button className="text-link" onClick={clear}>
        Clear all
      </button>
    </div>
  );
}

function RollNames({ item }: { item: Item }) {
  const roll = selectedRoll(item).slice(-3);
  if (!roll.length) return setName(item);
  return roll.map((p, n) => (
    <span key={p.plugHash + ":" + n}>
      {n > 0 && " · "}
      {p.enhanced && (
        <ChevronsUp className="roll-enhanced" size={14} aria-label="Enhanced" />
      )}
      {p.name}
    </span>
  ));
}

// One copy's side of what differs. Its neighbors list the same labels.
function Notes({
  notes,
  at,
  id,
}: {
  notes: CopyNotes;
  at: number;
  id?: string;
}) {
  if (!notes.rows.length) return null;
  const missing = notes.rows.filter((r) => r.values[at] === null);
  return (
    <dl className="copy-notes" id={id}>
      {notes.rows.map(
        (r, n) =>
          r.values[at] !== null && (
            <div key={n}>
              <dt>{r.label}</dt> <dd>{r.values[at]}</dd>
            </div>
          ),
      )}
      {missing.length > 0 && (
        <div>
          <dt>Unknown</dt> <dd>{missing.map((r) => r.label).join(", ")}</dd>
        </div>
      )}
    </dl>
  );
}

// A shield only ever means protection. Everything else is advice.
function Reasons({
  group,
  reasons,
  count,
}: {
  group: string;
  reasons: string[];
  // How many items below share this advice.
  count?: number;
}) {
  const safe = group === "Protected";
  const Mark = safe ? ShieldCheck : MessageSquareText;
  return (
    <span className="reasons" data-group={group}>
      <b>
        <Mark size={15} aria-hidden="true" />
        {safe
          ? "Protected"
          : "Advice" + (count ? " for these " + count + " items" : "")}
      </b>
      {reasons.map((r) => (
        <span key={r}>{r}</span>
      ))}
    </span>
  );
}

function byDefinition(items: Item[]) {
  const groups = new Map<number, Item[]>();
  for (const i of items) {
    const list = groups.get(i.itemHash);
    if (list) list.push(i);
    else groups.set(i.itemHash, [i]);
  }
  return groups;
}

export function Inventory({
  items,
  selected,
  slot,
  choose,
  inspect,
  open,
  openId,
  peek,
  tags,
  draft,
  used,
  protectedBy,
  incomplete,
  vault,
  browse,
  update,
  identify,
  find,
}: {
  items: Item[];
  selected: Item[];
  slot: string;
  choose: (slot: string) => void;
  inspect: (item: Item, other?: string) => void;
  // Opens the popup. Without it, an item opens its full page.
  open?: (item: Item, from: HTMLElement) => void;
  // The item whose popup is open.
  openId?: string;
  peek: (item?: Item) => void;
  tags: ItemTagMap;
  draft: Draft;
  used: Set<string>;
  protectedBy: Map<string, string[]>;
  incomplete: boolean;
  vault: boolean;
  browse: Browse;
  update: (patch: Partial<Browse>) => void;
  identify: (i: Item) => string;
  find: (query: string) => void;
}) {
  const { query, filters, sort, active, pair } = browse;
  const list = vault || browse.list;
  const [pairing, start] = useState(false);
  const [tip, showTip] = useState("");
  const [filtering, showFilters] = useState(false);
  const [cursor, moveCursor] = useState("");
  const root = useRef<HTMLElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  // Keeps shared advice and focused items clear of the search, whatever it holds.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const search = tools.current!;
    const watch = new ResizeObserver(() =>
      root.current?.style.setProperty("--tools", search.offsetHeight + "px"),
    );
    watch.observe(search);
    return () => watch.disconnect();
  }, []);
  const review = useMemo(
    () => (vault ? prepareVaultReview(items, incomplete) : null),
    [items, vault, incomplete],
  );
  const reports = useMemo(
    () =>
      review
        ? review(tags, protectedBy)
        : new Map<string, { group: string; reasons: string[] }>(),
    [review, tags, protectedBy],
  );
  const copies = useMemo(() => byDefinition(items), [items]);
  const verdict = useMemo(
    () =>
      vault
        ? allClear(
            Array.from(reports.values(), (r) => r.group),
            incomplete,
          )
        : undefined,
    [vault, reports, incomplete],
  );
  const ids = useMemo(() => new Set(selected.map((i) => i.id)), [selected]);
  const needle = plain(query.trim());
  const { found, counts } = useMemo(() => {
    const found =
      !query.trim() && !filters.length
        ? items
        : items.filter(
            gearFilter({
              copyCount: (i) => copies.get(i.itemHash)?.length ?? 0,
              browse: { query, filters, active },
              tags,
              draft,
              used,
              identify,
              selected: ids,
              review: (i) => reports.get(i.id)?.group,
            }),
          );
    const counts = new Map<string, number>();
    for (const i of found)
      counts.set(i.slotName, (counts.get(i.slotName) ?? 0) + 1);
    return { found, counts };
  }, [
    items,
    copies,
    query,
    filters,
    active,
    tags,
    draft,
    used,
    identify,
    ids,
    reports,
  ]);
  const filtered = useMemo(() => {
    const filtered = found.filter((i) => !slot || i.slotName === slot);
    filtered.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "total"
          ? b.statTotal - a.statTotal
          : sort === "tier"
            ? (b.gearTier ?? 0) - (a.gearTier ?? 0)
            : sort === "power"
              ? (b.power ?? 0) - (a.power ?? 0)
              : vault
                ? (copies.get(b.itemHash)?.length ?? 0) -
                    (copies.get(a.itemHash)?.length ?? 0) ||
                  a.name.localeCompare(b.name)
                : Number(ids.has(b.id)) - Number(ids.has(a.id)) ||
                  Number(b.rarity === "Exotic") -
                    Number(a.rarity === "Exotic") ||
                  (b.gearTier ?? 0) - (a.gearTier ?? 0),
    );
    return filtered;
  }, [found, slot, sort, vault, copies, ids]);
  const limit = vault ? browse.limit : browse.limit - 68;
  const shown = filtered.slice(0, limit);
  const section = (i: Item) =>
    vault ? (reports.get(i.id)?.group ?? "Verify") : "";
  const headings = Array.from(new Set(shown.map(section))).sort((a, b) => {
    const order: string[] = reviewGroups.map(([g]) => g);
    return order.indexOf(a) - order.indexOf(b);
  });
  const chosen = pair
    .map((id) => items.find((i) => i.id === id))
    .filter((i): i is Item => !!i);
  function filter(v: string) {
    update({ filters: chosenAfter(filters, v) });
  }
  function clear() {
    update({ query: "", filters: [], active: false });
    choose("");
  }
  function move(e: KeyboardEvent<HTMLElement>) {
    if (e.key === "Escape") {
      peek();
      showTip("");
    } else moveFocus(e, root.current, ".open-gear");
  }
  // Protections belong to each item. Advice that repeats is said once.
  const layout = headings.map((name) => {
    const list = shown.filter((i) => section(i) === name);
    return {
      name,
      parts:
        name === "Keep" || name === "Verify"
          ? sharedAdvice(list, (i) => reports.get(i.id)?.reasons ?? [])
          : [{ items: list, reasons: [] }],
    };
  });
  const stop = shown.some((i) => i.id === cursor)
    ? cursor
    : layout[0]?.parts[0].items[0].id;
  const picking = pairing || chosen.length > 0;
  function tile(i: Item, notes?: ReactNode, said?: boolean) {
    const place = identify(i);
    const stateLabel = statesBeyond(i, place);
    const report = reports.get(i.id);
    const pos = pair.indexOf(i.id);
    const pinned = draft.pins.includes(i.id);
    const marks = [
      ids.has(i.id) && "In draft",
      pinned && "Pinned",
      draft.excluded.includes(i.id) && "Excluded",
      used.has(i.id) && "Saved",
      ...tagOrder(tags[i.id]).map(facetLabel),
    ].filter((m): m is string => !!m);
    const hit = needle ? perkMatch(i, needle, active) : undefined;
    const hitText =
      hit && hit.name + (hit.installed ? " · Installed" : " · Can select");
    const label = [
      i.name,
      place,
      stateLabel,
      i.gearTier ? "Tier " + i.gearTier : "",
      i.power != null && i.power + " Power",
      champion(i),
      ...marks,
      hitText,
      report?.group,
      ...(report?.reasons ?? []),
    ]
      .filter(Boolean)
      .join(" · ");
    const blocked =
      pos < 0 &&
      chosen.length > 0 &&
      (chosen.length >= 2 || chosen[0].slotName !== i.slotName);
    return (
      <article
        key={i.id}
        className="gear-cell"
        data-draft={ids.has(i.id) || undefined}
        data-paired={pos >= 0 || undefined}
        data-excluded={draft.excluded.includes(i.id) || undefined}
      >
        <button
          className="open-gear"
          data-id={i.id}
          aria-label={label}
          aria-describedby={notes ? "notes-" + i.id : undefined}
          aria-haspopup="dialog"
          aria-expanded={open && openId === i.id}
          tabIndex={stop === i.id ? 0 : -1}
          onClick={(e) => {
            showTip("");
            if (open) open(i, e.currentTarget);
            else inspect(i);
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") {
              peek(i);
              showTip(i.id);
            }
          }}
          onPointerLeave={() => {
            peek();
            showTip("");
          }}
          onFocus={(e) => {
            moveCursor(i.id);
            peek(i);
            if (e.target.matches(":focus-visible")) showTip(i.id);
          }}
          onBlur={() => {
            peek();
            showTip("");
          }}
        >
          <span
            className="tile"
            data-rarity={i.rarity?.toLowerCase()}
            data-kind={i.kind}
            data-masterwork={i.state.masterworked || undefined}
            data-crafted={(i.state.crafted && !i.state.enhanced) || undefined}
          >
            <Face
              item={i}
              tags={tags[i.id]}
              pinned={pinned}
              excluded={draft.excluded.includes(i.id)}
              worn={i.isEquipped}
            />
          </span>
          <span className="cell-info">
            {!list && ids.has(i.id) && <em>In draft</em>}
            <strong data-exotic={i.rarity === "Exotic" || undefined}>
              {i.name}
            </strong>
            <small>
              {place}
              {i.kind === "armor" ? " · " + totalText(i) : ""}
              {!list && pinned && <Pin size={11} aria-hidden="true" />}
            </small>
            {hitText && <small className="hit">{hitText}</small>}
            {list && marks.length > 0 && (
              <small className="ice">{marks.join(" · ")}</small>
            )}
          </span>
          {list && !vault && (
            <span className="cell-more">
              <span className="states">{stateLabel}</span>
              <span>
                <RollNames item={i} />
              </span>
            </span>
          )}
          {report && !said && <Reasons {...report} />}
        </button>
        {tip === i.id && !list && (
          <span className="tile-tip" role="tooltip">
            <strong>{i.name}</strong>
            <span className="states">
              {[place, stateLabel, ...marks].filter(Boolean).join(" · ")}
            </span>
            <span>
              <RollNames item={i} />
            </span>
          </span>
        )}
        {picking && (
          <button
            className="pick-copy"
            disabled={blocked}
            aria-pressed={pos >= 0}
            aria-label={"Compare " + i.name + " · " + place}
            onClick={() =>
              update({
                pair:
                  pos >= 0 ? pair.filter((id) => id !== i.id) : [...pair, i.id],
              })
            }
          >
            {pos < 0 ? "+" : pos ? "B" : "A"}
          </button>
        )}
        {notes}
      </article>
    );
  }
  // Vault Clean keeps copies of one item together, with a single way to compare them.
  function clusters(list: Item[], said: boolean): ReactNode[] {
    return Array.from(byDefinition(list), ([hash, group]) => {
      const all = copies.get(hash) ?? group;
      if (all.length < 2) return group.map((i) => tile(i, undefined, said));
      const notes = copyNotes(all, tags);
      const { rows, unknown } = notes;
      const positions = new Map(all.map((i, index) => [i, index]));
      const shown = new Set(group);
      const rest = all.filter((i) => !shown.has(i));
      return (
        <div className="copy-group" key={hash}>
          <div>
            <span>
              <Copy size={13} aria-hidden="true" /> {all.length} copies of{" "}
              {group[0].name}
              {rest.length > 0 && " · " + rest.length + " not in this list"}
            </span>
            <button
              className="text-link"
              aria-label={"Compare copies of " + group[0].name}
              onClick={() =>
                inspect(group[0], all.find((d) => d !== group[0])?.id)
              }
            >
              <ArrowLeftRight size={14} aria-hidden="true" />
              Compare
            </button>
          </div>
          {(!rows.length || unknown.length > 0) && (
            <p className="copy-same">
              {[
                !rows.length && "Nothing visible differs.",
                unknown.length > 0 &&
                  "Unknown on every copy: " + unknown.join(", ") + ".",
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
          )}
          {group.map((i) =>
            tile(
              i,
              rows.length > 0 && (
                <Notes
                  notes={notes}
                  at={positions.get(i)!}
                  id={"notes-" + i.id}
                />
              ),
              said,
            ),
          )}
          {rows.length > 0 &&
            rest.map((i) => (
              <div className="copy-else" key={i.id}>
                <strong>{identify(i)}</strong>
                <small> {reports.get(i.id)?.group} · Not in this list</small>
                <Notes notes={notes} at={positions.get(i)!} />
              </div>
            ))}
        </div>
      );
    });
  }
  return (
    <section
      ref={root}
      className="arsenal"
      data-tray={!vault || undefined}
      data-list={list || undefined}
      data-picking={picking || undefined}
      data-filtering={filtering || undefined}
      aria-label={vault ? "Vault Clean" : "Available gear"}
    >
      {vault && (
        <div className="review">
          <p>
            Vault Clean only recommends what to review. It never changes your
            items. It doesn’t judge perk rolls, so check those yourself.
            {incomplete &&
              " Some gear or protections couldn’t be checked, so suggestions are paused."}
          </p>
          {verdict && (
            <p className="all-clear" role="status">
              <CircleCheck size={17} aria-hidden="true" />
              {verdict}
            </p>
          )}
          <div className="review-groups" role="group" aria-label="Review group">
            {reviewGroups.map(([g, hint]) => (
              <button
                key={g}
                data-group={g}
                onClick={() => filter(g)}
                aria-pressed={filters.includes(g)}
              >
                <b>
                  {
                    Array.from(reports.values()).filter((r) => r.group === g)
                      .length
                  }
                </b>
                <strong>{g}</strong>
                <small>{hint}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="browser-tools" ref={tools}>
        <div className="search-row">
          <SearchBox value={query} change={(query) => update({ query })} />
          <FilterToggle
            open={filtering}
            count={filters.length}
            toggle={() => showFilters(!filtering)}
          />
          <Select
            label="Sort gear"
            value={sort}
            onChange={(sort) => update({ sort })}
          >
            {[
              vault ? "Copies first" : "Recommended",
              "Name",
              "Stat total",
              "Tier",
              "Power",
            ].map((s, i) => (
              <option
                key={s}
                value={["default", "name", "total", "tier", "power"][i]}
              >
                {s}
              </option>
            ))}
          </Select>
          {!vault && (
            <button
              className="square ghost"
              onClick={() => update({ list: !list })}
              aria-label={list ? "Grid view" : "List view"}
              title={list ? "Grid view" : "List view"}
            >
              {list ? <LayoutGrid size={17} /> : <List size={17} />}
            </button>
          )}
          <button
            className="ghost"
            aria-pressed={picking}
            aria-label={picking ? "Stop comparing" : "Compare items"}
            onClick={() => {
              start(!picking);
              update({ pair: [] });
            }}
          >
            <ArrowLeftRight size={16} aria-hidden="true" />
            {picking ? (
              "Stop"
            ) : (
              <span>
                Compare<span className="long"> items</span>
              </span>
            )}
          </button>
        </div>
        {filtering && (
          <FilterPanel
            items={items}
            filters={filters}
            change={(filters) => update({ filters })}
          />
        )}
        <div className="slot-list" role="group" aria-label="Slot">
          <button aria-pressed={!slot} onClick={() => choose("")}>
            All <small>{found.length}</small>
          </button>
          {slots.map((s) => (
            <button
              key={s}
              aria-pressed={slot === s}
              onClick={() => choose(slot === s ? "" : s)}
            >
              {s.replace(" Weapons", "")} <small>{counts.get(s) ?? 0}</small>
            </button>
          ))}
        </div>
        <ActiveFilters
          count={filtered.length}
          browse={browse}
          update={update}
          clear={clear}
        />
      </div>
      {picking && (
        <div className="pair-rail" role="status">
          {chosen.length
            ? chosen.map((i, k) => (
                <button
                  key={i.id}
                  className="chip"
                  aria-label={"Remove " + i.name + " from comparison"}
                  onClick={() =>
                    update({ pair: pair.filter((id) => id !== i.id) })
                  }
                >
                  <b>{k ? "B" : "A"}</b>
                  <span className="clip">
                    {i.name} · {identify(i)}
                  </span>
                  <X size={13} aria-hidden="true" />
                </button>
              ))
            : "Pick two items from the same slot."}
          {chosen.length === 1 && (
            <span>Now pick another from {chosen[0].slotName}.</span>
          )}
          {chosen.length === 2 && (
            <button
              className="primary"
              onClick={() => inspect(chosen[0], chosen[1].id)}
            >
              Compare A and B
            </button>
          )}
        </div>
      )}
      {!shown.length && (
        <div className="blank">
          <h3>No gear matches</h3>
          <p>
            {query
              ? "Nothing you own matches these words and filters."
              : "Nothing you own matches these filters."}
          </p>
          <div>
            <button className="ghost" onClick={clear}>
              Clear all
            </button>
            {query && (
              <button className="ghost" onClick={() => find(query)}>
                Search Database
              </button>
            )}
          </div>
        </div>
      )}
      <div className="slot-sections" onKeyDown={move}>
        {layout.map(({ name, parts }) => (
          <section key={name} className="slot-section">
            {name && (
              <div className="rule">
                <h2>{name}</h2>
                <span>
                  {filtered.filter((i) => section(i) === name).length}
                </span>
              </div>
            )}
            {parts.map(({ items, reasons }) => (
              <div
                key={reasons.join("|")}
                className="gear-matrix"
                data-said={reasons.length > 0 || undefined}
              >
                {reasons.length > 0 && (
                  <Reasons
                    group={name}
                    reasons={reasons}
                    count={items.length}
                  />
                )}
                {vault
                  ? clusters(items, reasons.length > 0)
                  : items.map((i) => tile(i))}
              </div>
            ))}
          </section>
        ))}
      </div>
      {shown.length < filtered.length && (
        <button
          className="ghost more-gear"
          onClick={() => update({ limit: browse.limit + 60 })}
        >
          Show more · {shown.length} of {filtered.length}
        </button>
      )}
    </section>
  );
}
