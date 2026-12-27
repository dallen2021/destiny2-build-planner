import {
  useState,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  Copy,
  LayoutGrid,
  List,
  Pin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ITEM_TAGS, type ItemTagMap } from "@/lib/destiny/tags";
import { reviewVault } from "@/lib/destiny/vault-clean";
import {
  SLOTS,
  WEAPONS,
  setName,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { game, selectedRoll } from "@/lib/planner/gear";
import { GameImage, Icon, Select, statesBeyond } from "./parts";

export const slots = [...WEAPONS, ...SLOTS];
export const defaults = {
  query: "",
  filters: [] as string[],
  sort: "default",
  group: "slot",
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
const elements = ["Kinetic", "Arc", "Solar", "Void", "Stasis", "Strand"];
// Choices within a group widen the search. "Status" and "Tags" each narrow it.
const facetGroups: [string, string[], "any" | "all"][] = [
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
    "all",
  ],
  ["Location", ["equipped", "carried", "vault"], "any"],
  ["Rarity", ["Exotic", "Legendary"], "any"],
  ["Element", elements, "any"],
  ["Tags", [...ITEM_TAGS], "all"],
];
const setPrefix = "Set: ";
const facetLabel = (f: string) =>
  f === "Used"
    ? "In a saved build"
    : f === "Draft"
      ? "In draft"
      : f[0].toUpperCase() + f.slice(1);
export function meets(filters: string[], facets: Set<string>) {
  const wide = new Map<string, boolean>();
  for (const f of filters) {
    const has = facets.has(f);
    const group = reviewGroups.some(([g]) => g === f)
      ? "Review"
      : f.startsWith(setPrefix)
        ? "Set"
        : facetGroups.find(
            ([, list, mode]) => mode === "any" && list.includes(f),
          )?.[0];
    if (group) wide.set(group, has || !!wide.get(group));
    else if (!has) return false;
  }
  return Array.from(wide.values()).every(Boolean);
}
// Phones type curly apostrophes; item names use straight ones.
const plain = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'");
export function perkMatch(item: Item, query: string, installedOnly: boolean) {
  if (query.length < 3 || plain(item.name).includes(query)) return;
  for (const s of item.sockets)
    if (plain(s.name).includes(query)) return { name: s.name, installed: true };
  if (!installedOnly)
    for (const s of item.sockets)
      for (const p of s.reusablePlugs)
        if (plain(p.name).includes(query))
          return p.canInsert && p.isEnabled
            ? { name: p.name, installed: false }
            : undefined;
}

export function Inventory({
  items,
  selected,
  slot,
  choose,
  inspect,
  peek,
  tags,
  draft,
  used,
  protectedBy,
  incomplete,
  vault,
  fullscreen,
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
  peek: (item?: Item) => void;
  tags: ItemTagMap;
  draft: Draft;
  used: Set<string>;
  protectedBy: Map<string, string[]>;
  incomplete: boolean;
  vault: boolean;
  fullscreen: boolean;
  browse: Browse;
  update: (patch: Partial<Browse>) => void;
  identify: (i: Item) => string;
  find: (query: string) => void;
}) {
  const { query, filters, sort, active, group, pair } = browse;
  const list = vault || browse.list;
  const [pairing, start] = useState(false);
  const [tip, showTip] = useState("");
  const [filtering, showFilters] = useState(false);
  const [cursor, moveCursor] = useState("");
  const root = useRef<HTMLElement>(null);
  const reports = useMemo(
    () =>
      vault
        ? reviewVault(items, tags, protectedBy, incomplete)
        : new Map<string, { group: string; reasons: string[] }>(),
    [items, tags, protectedBy, vault, incomplete],
  );
  const copies = useMemo(() => {
    const counts = new Map<number, Item[]>();
    for (const i of items)
      counts.set(i.itemHash, [...(counts.get(i.itemHash) ?? []), i]);
    return counts;
  }, [items]);
  const ids = new Set(selected.map((i) => i.id));
  const sets = useMemo(
    () => Array.from(new Set(items.map(setName).filter(Boolean))).sort(),
    [items],
  );
  const needle = plain(query.trim());
  const found = items.filter((i) => {
    const facets = [
      i.rarity,
      i.location,
      reports.get(i.id)?.group,
      setName(i) && setPrefix + setName(i),
      ...(tags[i.id] ?? []),
      used.has(i.id) && "Used",
      draft.pins.includes(i.id) && "Pinned",
      draft.excluded.includes(i.id) && "Excluded",
      i.state.masterworked && "Masterwork",
      i.state.locked && "Locked",
      ids.has(i.id) && "Draft",
      (copies.get(i.itemHash)?.length ?? 0) > 1 && "Duplicates",
      i.damageType.name,
    ].filter((f): f is string => !!f);
    if (!meets(filters, new Set(facets))) return false;
    if (!needle) return true;
    const text = plain(
      [
        i.name,
        i.slotName,
        i.family,
        i.className,
        i.itemHash,
        identify(i),
        ...facets,
        ...i.sockets.flatMap((s) => [
          s.name,
          ...(!active ? s.reusablePlugs.map((p) => p.name) : []),
        ]),
      ].join(" "),
    );
    return needle.split(/\s+/).every((q) => text.includes(q));
  });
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
                Number(b.rarity === "Exotic") - Number(a.rarity === "Exotic") ||
                (b.gearTier ?? 0) - (a.gearTier ?? 0),
  );
  const limit = fullscreen ? browse.limit : browse.limit - 68;
  const shown = filtered.slice(0, limit);
  const section = (i: Item) =>
    !fullscreen
      ? ""
      : vault
        ? (reports.get(i.id)?.group ?? "Verify")
        : group === "owner"
          ? identify(i).split(" · ")[0]
          : group === "slot"
            ? i.slotName
            : "All gear";
  const headings = Array.from(new Set(shown.map(section))).sort((a, b) => {
    const order: string[] = vault ? reviewGroups.map(([g]) => g) : slots;
    return order.indexOf(a) - order.indexOf(b);
  });
  const chosen = pair
    .map((id) => items.find((i) => i.id === id))
    .filter((i): i is Item => !!i);
  function filter(v: string) {
    if (v)
      update({
        filters: filters.includes(v)
          ? filters.filter((f) => f !== v)
          : [...filters, v],
      });
  }
  function clear() {
    update({ query: "", filters: [], active: false });
    choose("");
  }
  // The results are one Tab stop. Arrow keys follow what is on screen, so they
  // cross sections and work the same in the grid and the list.
  function move(e: KeyboardEvent<HTMLElement>) {
    if (e.key === "Escape") {
      peek();
      showTip("");
      return;
    }
    const tiles = Array.from(
      root.current?.querySelectorAll<HTMLButtonElement>(".open-gear") ?? [],
    );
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
  const stop = shown.some((i) => i.id === cursor)
    ? cursor
    : shown.find((i) => section(i) === headings[0])?.id;
  const picking = pairing || chosen.length > 0;
  function tile(i: Item) {
    const report = reports.get(i.id);
    const pos = pair.indexOf(i.id);
    const pinned = draft.pins.includes(i.id);
    const marks = [
      ids.has(i.id) && "In draft",
      pinned && "Pinned",
      draft.excluded.includes(i.id) && "Excluded",
      used.has(i.id) && "Saved",
      ...(tags[i.id] ?? []).map(facetLabel),
    ].filter((m): m is string => !!m);
    const hit = needle ? perkMatch(i, needle, active) : undefined;
    const hitText =
      hit && hit.name + (hit.installed ? " · Installed" : " · Can select");
    const label = [
      i.name,
      identify(i),
      statesBeyond(i, identify(i)),
      ...marks,
      hitText,
      report?.group,
      ...(report?.reasons ?? []),
    ]
      .filter(Boolean)
      .join(" · ");
    const roll = selectedRoll(i).slice(-3);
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
          aria-label={label}
          tabIndex={stop === i.id ? 0 : -1}
          onClick={() => {
            showTip("");
            inspect(i);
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
          <Icon item={i} />
          <span className="cell-info">
            {!list && ids.has(i.id) && <em>In draft</em>}
            <strong data-exotic={i.rarity === "Exotic" || undefined}>
              {i.name}
            </strong>
            <small>
              {identify(i)}
              {i.kind === "armor" ? " · " + i.statTotal : ""}
              {!list && pinned && <Pin size={11} aria-hidden="true" />}
            </small>
            {hitText && <small className="hit">{hitText}</small>}
            {list && marks.length > 0 && (
              <small className="ice">{marks.join(" · ")}</small>
            )}
          </span>
          {list && !vault && (
            <span className="cell-more">
              <span className="states">{statesBeyond(i, identify(i))}</span>
              <span>{roll.map((p) => p.name).join(" · ") || setName(i)}</span>
            </span>
          )}
          {report && (
            <span className="reasons" data-group={report.group}>
              {report.reasons.map((r) => (
                <span key={r}>
                  {report.group === "Protected" && (
                    <ShieldCheck size={13} aria-hidden="true" />
                  )}
                  {r}
                </span>
              ))}
            </span>
          )}
        </button>
        {tip === i.id && !list && (
          <span className="tile-tip" role="tooltip">
            <strong>{i.name}</strong>
            <span className="states">
              {[identify(i), statesBeyond(i, identify(i)), ...marks]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span>{roll.map((p) => p.name).join(" · ") || setName(i)}</span>
          </span>
        )}
        {picking && (
          <button
            className="pick-copy"
            disabled={blocked}
            aria-pressed={pos >= 0}
            aria-label={"Compare " + i.name + " · " + identify(i)}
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
      </article>
    );
  }
  // Vault Clean keeps copies of one item together, with a single way to compare them.
  function clusters(list: Item[]): ReactNode[] {
    const groups = new Map<number, Item[]>();
    for (const i of list)
      groups.set(i.itemHash, [...(groups.get(i.itemHash) ?? []), i]);
    return Array.from(groups, ([hash, group]) => {
      const all = copies.get(hash) ?? group;
      const cells = group.map(tile);
      if (all.length < 2) return cells;
      return (
        <div className="copy-group" key={hash}>
          <div>
            <span>
              <Copy size={13} aria-hidden="true" /> {all.length} copies of{" "}
              {group[0].name}
              {group.length < all.length &&
                " · " + (all.length - group.length) + " not in this list"}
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
          {cells}
        </div>
      );
    });
  }
  const counts = new Map<string, number>();
  for (const i of found)
    counts.set(i.slotName, (counts.get(i.slotName) ?? 0) + 1);
  const chips = (list: readonly string[]) =>
    list.map((f) => (
      <button
        key={f}
        className="chip"
        aria-pressed={filters.includes(f)}
        onClick={() => filter(f)}
      >
        {elements.includes(f) && <GameImage path={game.damage[f]?.icon} />}
        {facetLabel(f.replace(setPrefix, ""))}
      </button>
    ));
  return (
    <section
      ref={root}
      className="arsenal"
      data-tray={!fullscreen || undefined}
      data-list={list || undefined}
      data-picking={picking || undefined}
      data-filtering={filtering || undefined}
      aria-label={vault ? "Vault Clean" : "Available gear"}
    >
      {vault && (
        <div className="review">
          <p>
            Advice only. This app can’t dismantle, move or lock anything.
            {incomplete &&
              " Some protections couldn’t be checked, so suggestions are paused."}
          </p>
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
      <div className="browser-tools">
        <div className="search-row">
          <label className="finder">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Search gear and perks"
              placeholder="Search gear, perks, sets"
              type="search"
              value={query}
              onChange={(e) => update({ query: e.target.value })}
            />
          </label>
          <button
            className="ghost"
            aria-expanded={filtering}
            onClick={() => showFilters(!filtering)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            Filters
            {filters.length > 0 && (
              <span className="count">{filters.length}</span>
            )}
          </button>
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
          {fullscreen && !vault && (
            <Select
              label="Group gear"
              value={group}
              onChange={(group) => update({ group })}
            >
              <option value="slot">By slot</option>
              <option value="owner">By owner</option>
              <option value="all">Ungrouped</option>
            </Select>
          )}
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
        {(query || filters.length > 0 || active) && (
          <div className="chips">
            <span aria-live="polite">
              {filtered.length} {filtered.length === 1 ? "result" : "results"}
            </span>
            {filters.map((f) => (
              <button
                key={f}
                className="chip"
                aria-pressed
                aria-label={"Remove filter " + facetLabel(f)}
                onClick={() => filter(f)}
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
            <button className="text-link" onClick={clear}>
              Clear all
            </button>
          </div>
        )}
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
                Search Armory
              </button>
            )}
          </div>
        </div>
      )}
      <div className="slot-sections" onKeyDown={move}>
        {headings.map((h) => {
          const list = shown.filter((i) => section(i) === h);
          return (
            <section key={h} className="slot-section">
              {h && (
                <div className="rule">
                  <h2>{h}</h2>
                  <span>{filtered.filter((i) => section(i) === h).length}</span>
                </div>
              )}
              <div className="gear-matrix">
                {vault ? clusters(list) : list.map(tile)}
              </div>
            </section>
          );
        })}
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
