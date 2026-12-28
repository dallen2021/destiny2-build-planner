import {
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Archive, ArrowLeftRight, ChevronDown, X } from "lucide-react";
import type {
  CharacterSummary,
  CurrencySummary,
} from "@/lib/destiny/inventory";
import type { ItemTagMap } from "@/lib/destiny/tags";
import { order } from "@/lib/planner/gear";
import {
  SLOTS,
  STATS,
  WEAPONS,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import {
  ActiveFilters,
  FilterPanel,
  FilterToggle,
  gearFilter,
  moveFocus,
  SearchBox,
  type Browse,
} from "./inventory";
import { useSheet } from "./item-popup";
import {
  champion,
  canPair,
  frameOf,
  inAccount,
  isGear,
  Tile,
  whereabouts,
} from "./marks";
import { ClassIcon, GameImage, Select, StatIcon } from "./parts";

const vaultId = "vault";
const storeOf = (i: Item) =>
  i.location === "vault" ? vaultId : (i.characterId ?? "");
// Stacks of one material share an ID, so each also counts its place among
// them. Only for what is on screen. Never save it.
export function tileKeys(items: Item[]) {
  const seen = new Map<string, number>();
  return new Map(
    items.map((i) => {
      if (i.itemInstanceId) return [i, i.id];
      const stack = [i.id, i.location].join(":");
      const nth = seen.get(stack) ?? 0;
      seen.set(stack, nth + 1);
      return [i, stack + ":" + nth];
    }),
  );
}
const postmasterSize = 21;
const engramSlots = 10;
const isEngram = (i: Item) => i.kind === "engram" && i.location === "carried";
type Row = { name: string; holds: (i: Item) => boolean };
const slotRow = (slot: string): Row => ({
  name: slot.replace(" Weapons", ""),
  holds: (i) => isGear(i) && i.slotName === slot,
});
const kindRow = (name: string, kind: Item["kind"]): Row => ({
  name,
  holds: (i) => i.kind === kind,
});
const sections: { name: string; rows: Row[]; closed?: boolean }[] = [
  { name: "Weapons", rows: WEAPONS.map(slotRow) },
  { name: "Armor", rows: SLOTS.map(slotRow) },
  {
    name: "General",
    rows: [
      kindRow("Ghosts", "ghost"),
      kindRow("Vehicles", "vehicle"),
      kindRow("Ships", "ship"),
    ],
  },
  { name: "Consumables", rows: [kindRow("", "consumable")], closed: true },
];
// A live account also returns subclasses, emblems, quests and materials.
const onBoard = (i: Item) =>
  i.location === "postmaster" ||
  sections.some((s) => s.rows.some((r) => r.holds(i)));
// Instance IDs grow over time, so the longest and highest one is the newest.
const newer = (a: Item, b: Item) =>
  b.id.length - a.id.length || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0);
const rank = (i: Item) => (i.rarity === "Exotic" ? 1 : 0);
const sorts: Record<string, (a: Item, b: Item) => number> = {
  default: (a, b) =>
    rank(b) - rank(a) ||
    (b.gearTier ?? 0) - (a.gearTier ?? 0) ||
    (b.power ?? 0) - (a.power ?? 0) ||
    a.name.localeCompare(b.name) ||
    newer(a, b),
  newest: newer,
  name: (a, b) => a.name.localeCompare(b.name) || newer(a, b),
  power: (a, b) => (b.power ?? 0) - (a.power ?? 0) || newer(a, b),
  total: (a, b) => b.statTotal - a.statTotal || newer(a, b),
};
const sortNames = [
  ["default", "Rarity and tier"],
  ["newest", "Newest"],
  ["power", "Power"],
  ["name", "Name"],
  ["total", "Stat total"],
];
// The vault is split by weapon type, or by class for armor.
const family = (i: Item) =>
  i.kind === "weapon"
    ? (i.family ?? "Other")
    : i.kind === "armor"
      ? i.className
      : "";

export function Board({
  items,
  keys,
  characters,
  guardian,
  currencies,
  tags,
  draft,
  selected,
  used,
  browse,
  update,
  identify,
  open,
  openId,
  compare,
  comparing,
  find,
  children,
}: {
  items: Item[];
  // One key for each tile, from tileKeys.
  keys: Map<Item, string>;
  characters: CharacterSummary[];
  // Whose build is open.
  guardian: string;
  currencies: CurrencySummary[];
  tags: ItemTagMap;
  draft: Draft;
  selected: Item[];
  used: Set<string>;
  browse: Browse;
  update: (patch: Partial<Browse>) => void;
  identify: (i: Item) => string;
  open: (item: Item, from: HTMLElement) => void;
  openId?: string;
  // The first item of a comparison. The next tile picked is compared with it.
  comparing?: Item;
  compare: (item?: Item) => void;
  find: (query: string) => void;
  // The item popup is placed relative to the board.
  children?: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const narrow = useSheet();
  const [filtering, showFilters] = useState(false);
  const [cursor, moveCursor] = useState({ id: "", view: "" });
  const [closed, close] = useState<string[]>(
    sections.filter((s) => s.closed).map((s) => s.name),
  );
  // Phones and tablets show one column at a time.
  // They start on the Guardian of the open build and follow it.
  const [shown, setShown] = useState({ guardian, id: guardian });
  const store = shown.guardian === guardian ? shown.id : guardian;
  const show = (id: string) => setShown({ guardian, id });
  const current = characters.some((c) => c.id === store) ? store : vaultId;
  // With an item open, a narrower screen shows the column that item is in.
  const [wasNarrow, turn] = useState(narrow);
  if (wasNarrow !== narrow) {
    turn(narrow);
    const opened = narrow && items.find((i) => keys.get(i) === openId);
    if (opened) show(storeOf(opened));
  }
  const { query, filters, sort, active, matches } = browse;
  const searching = !!query.trim() || filters.length > 0;
  const gear = useMemo(() => items.filter(isGear), [items]);
  const drawn = useMemo(() => items.filter(onBoard), [items]);
  const inDraft = useMemo(() => new Set(selected.map((i) => i.id)), [selected]);
  // Typing stays quick while a thousand tiles catch up.
  const lateQuery = useDeferredValue(query);
  const hits = searching
    ? new Set(
        drawn.filter(
          gearFilter({
            items: gear,
            browse: { query: lateQuery, filters, active },
            tags,
            draft,
            used,
            identify,
            selected: inDraft,
          }),
        ),
      )
    : undefined;
  const hidden = searching && matches;
  // Sorted once. Every search and every arrow key draws the board again.
  const stores = useMemo(() => {
    const sorted = [...items].sort(sorts[sort] ?? sorts.default);
    const map = new Map<string, Item[]>([[vaultId, []]]);
    for (const c of characters) map.set(c.id, []);
    for (const i of sorted) map.get(storeOf(i))?.push(i);
    return map;
  }, [items, characters, sort]);
  const places = [...characters.map((c) => c.id), vaultId];
  const held = (id: string) => stores.get(id) ?? [];
  const inStock = (id: string, holds: Row["holds"]) =>
    held(id).filter(
      (i) =>
        i.location !== "postmaster" && holds(i) && (!hidden || hits!.has(i)),
    );
  const waiting = (id: string) =>
    held(id).filter(
      (i) => i.location === "postmaster" && (!hidden || hits!.has(i)),
    );
  const shut = (name: string) => closed.includes(name);
  // One Tab stop: the last tile used, or else the first one on screen.
  const reachable = useMemo(() => {
    const list = (narrow ? [current] : places).flatMap((id) => [
      ...(shut("Postmaster") ? [] : waiting(id)),
      ...sections.flatMap((s) =>
        shut(s.name) ? [] : s.rows.flatMap((r) => inStock(id, r.holds)),
      ),
    ]);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built from the values below
  }, [stores, closed, hidden, hidden && hits, narrow, current]);
  const lit = (i: Item) =>
    (!comparing || canPair(comparing, i)) && (!hits || hits.has(i));
  // A new search moves the Tab stop to a match. Arrow keys may leave it.
  const view = [lateQuery, active, comparing?.id, ...filters].join("|");
  const stop =
    reachable.find(
      (i) => keys.get(i) === cursor.id && (cursor.view === view || lit(i)),
    ) ??
    reachable.find(lit) ??
    reachable[0];
  // Keeps a tile reached by keyboard clear of the header, whatever it holds.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const header = top.current!;
    const watch = new ResizeObserver(() =>
      root.current?.style.setProperty("--top", header.offsetHeight + "px"),
    );
    watch.observe(header);
    return () => watch.disconnect();
  }, []);

  const tileAt = (target: EventTarget) =>
    (target as Element).closest<HTMLElement>(".tile");
  function tile(i: Item) {
    const id = keys.get(i)!;
    const tag = tags[i.id]?.[0];
    const element = i.damageType.name;
    const picked = comparing?.id === i.id;
    const faded = !picked && !lit(i);
    const pinned = draft.pins.includes(i.id);
    const excluded = draft.excluded.includes(i.id);
    const label = [
      picked && "Comparing",
      faded &&
        (comparing && !canPair(comparing, i)
          ? "Can’t be compared"
          : "Not a match"),
      i.name,
      isGear(i) && (i.family ?? i.slotName),
      i.gearTier ? "Tier " + i.gearTier : "",
      isGear(i) && i.power != null && i.power + " Power",
      element,
      champion(i),
      i.kind === "armor" && frameOf(i)?.name,
      i.quantity > 1 && i.quantity + " held",
      whereabouts(i, identify),
      inDraft.has(i.id) && "In build",
      pinned && "Pinned",
      excluded && "Excluded",
      used.has(i.id) && "Saved",
      ...(tags[i.id] ?? []),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <Tile
        key={id}
        id={id}
        item={i}
        label={label}
        tag={tag}
        stop={stop === i}
        isOpen={openId === id}
        faded={faded}
        draft={inDraft.has(i.id)}
        picked={picked}
        pinned={pinned}
        excluded={excluded}
      />
    );
  }
  function column(id: string, body: ReactNode, name = "") {
    return (
      <div
        key={id}
        className={"store " + name}
        data-vault={id === vaultId || undefined}
        data-current={id === current || undefined}
      >
        {body}
      </div>
    );
  }
  function vaultGroups(list: Item[]) {
    const groups = new Map<string, Item[]>();
    for (const i of list)
      groups.set(family(i), [...(groups.get(family(i)) ?? []), i]);
    const names = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b));
    return names.map((name) => {
      const list = groups.get(name)!;
      return [
        name && (
          <div className="tile-family" key={name}>
            {list[0].kind === "armor" && <ClassIcon cls={list[0].classType} />}
            <h4>{name}</h4>
            <small>{list.length}</small>
          </div>
        ),
        ...list.map(tile),
      ];
    });
  }
  function toggle(name: string) {
    close(shut(name) ? closed.filter((n) => n !== name) : [...closed, name]);
  }
  // A closed section still says how much of a search it holds.
  const found = (name: string) => {
    if (!hits || !shut(name)) return 0;
    const rows = sections.find((s) => s.name === name)?.rows;
    return drawn.filter(
      (i) =>
        hits.has(i) &&
        (rows
          ? i.location !== "postmaster" && rows.some((r) => r.holds(i))
          : i.location === "postmaster"),
    ).length;
  };
  const heading = (name: string) => (
    <div className="board-row board-heading">
      <h2>
        <button aria-expanded={!shut(name)} onClick={() => toggle(name)}>
          <ChevronDown size={18} aria-hidden="true" />
          {name}
          {found(name) > 0 && <small>{found(name)} found</small>}
        </button>
      </h2>
    </div>
  );
  const clear = () =>
    update({ query: "", filters: [], active: false, matches: false });
  const vaulted = held(vaultId).filter((i) => !inAccount(i)).length;
  return (
    <section
      ref={root}
      className="board"
      style={{ "--guardians": characters.length } as React.CSSProperties}
      aria-label="Inventory"
      data-filtering={filtering || undefined}
      onClick={(e) => {
        const from = tileAt(e.target);
        const item = items.find((i) => keys.get(i) === from?.dataset.id);
        if (from && item) open(item, from);
      }}
      onFocus={(e) => {
        const id = tileAt(e.target)?.dataset.id;
        if (id) moveCursor({ id, view });
      }}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
        if (e.key === "Escape" && comparing && !openId) compare();
        else moveFocus(e, root.current, ".tile");
      }}
    >
      <div className="board-top" ref={top}>
        <div className="search-row">
          <SearchBox value={query} change={(query) => update({ query })} />
          <FilterToggle
            open={filtering}
            count={filters.length}
            toggle={() => showFilters(!filtering)}
          />
          <Select
            label="Sort gear"
            value={sort in sorts ? sort : "default"}
            onChange={(sort) => update({ sort })}
          >
            {sortNames.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </div>
        {filtering && (
          <FilterPanel
            items={gear}
            filters={filters}
            change={(filters) => update({ filters })}
          />
        )}
        <ActiveFilters
          count={hits?.size ?? drawn.length}
          browse={browse}
          update={update}
          clear={clear}
        >
          <label className="toggle">
            <input
              type="checkbox"
              checked={matches}
              onChange={() => update({ matches: !matches })}
            />
            Hide the rest
          </label>
        </ActiveFilters>
        <div className="store-tabs" role="group" aria-label="Show">
          {characters.map((c) => (
            <button
              key={c.id}
              aria-pressed={c.id === current}
              onClick={() => show(c.id)}
            >
              <ClassIcon cls={c.classType} />
              {c.className}
            </button>
          ))}
          <button
            aria-pressed={current === vaultId}
            onClick={() => show(vaultId)}
          >
            <Archive size={19} aria-hidden="true" />
            Vault
          </button>
        </div>
        <div className="board-row banners">
          {characters.map((c) =>
            column(
              c.id,
              <div className="banner">
                <GameImage path={c.emblemBackgroundPath} />
                <strong>{c.className}</strong>
                <b aria-label={c.light + " Power"}>{c.light}</b>
              </div>,
            ),
          )}
          {column(
            vaultId,
            <div className="banner">
              <Archive size={20} aria-hidden="true" />
              <strong>Vault</strong>
              <b aria-label={vaulted + " items"}>{vaulted}</b>
            </div>,
          )}
        </div>
      </div>
      <div className="board-row standings">
        {characters.map((c) => {
          const subclass = held(c.id).find(
            (i) => i.isEquipped && i.slotName === "Subclass",
          );
          return column(
            c.id,
            <>
              <dl>
                {order.map((n) => {
                  const stat = c.stats.find((s) => s.name === STATS[n]);
                  return (
                    <div key={n} title={STATS[n]}>
                      <dt>
                        <StatIcon index={n} />
                        <span className="sr-only">{STATS[n]}</span>
                      </dt>
                      <dd>{stat?.value ?? "—"}</dd>
                    </div>
                  );
                })}
              </dl>
              {subclass && (
                <span className="subclass-mark" title={subclass.name}>
                  <GameImage path={subclass.icon} alt={subclass.name} />
                </span>
              )}
            </>,
          );
        })}
        {column(
          vaultId,
          <ul role="list" className="currencies">
            {currencies.map((c) => (
              <li key={c.itemHash} title={c.name}>
                <GameImage path={c.icon} alt={c.name} />
                {c.quantity.toLocaleString("en-US")}
              </li>
            ))}
          </ul>,
        )}
      </div>
      {searching && !hits!.size && (
        <div className="blank">
          <h3>No gear matches</h3>
          <p>Nothing you own matches this search.</p>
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
      <section aria-label="Postmaster">
        {heading("Postmaster")}
        {!shut("Postmaster") && (
          <div className="board-row">
            {characters.map((c) => {
              const engrams = held(c.id).filter(isEngram);
              const list = waiting(c.id);
              const count = held(c.id).filter(
                (i) => i.location === "postmaster",
              ).length;
              return column(
                c.id,
                <>
                  <p
                    className="mail-count"
                    data-full={count >= postmasterSize - 3 || undefined}
                  >
                    {count}/{postmasterSize}
                    {count >= postmasterSize - 3 && " · Nearly full"}
                  </p>
                  <div
                    className="engrams"
                    role="img"
                    aria-label={
                      engrams.length +
                      " of " +
                      engramSlots +
                      " engram slots used"
                    }
                  >
                    {Array.from({ length: engramSlots }, (_, n) => (
                      <span key={n} title={engrams[n]?.name}>
                        <GameImage path={engrams[n]?.icon} lazy />
                      </span>
                    ))}
                  </div>
                  <div className="tiles">{list.map(tile)}</div>
                </>,
              );
            })}
            {column(vaultId, null)}
          </div>
        )}
      </section>
      {sections.map(({ name, rows }) => (
        <section key={name} aria-label={name}>
          {heading(name)}
          {!shut(name) &&
            rows.map((row) => {
              const lists = places.map((id) => inStock(id, row.holds));
              if (hidden && !lists.some((l) => l.length)) return null;
              return (
                <div
                  key={row.name}
                  className="board-row board-slot"
                  role="group"
                  aria-label={row.name || name}
                >
                  {row.name && <h3>{row.name}</h3>}
                  {places.map((id, n) =>
                    column(
                      id,
                      id === vaultId ? (
                        <div className="tiles">{vaultGroups(lists[n])}</div>
                      ) : (
                        <>
                          <div className="worn">
                            {lists[n].filter((i) => i.isEquipped).map(tile)}
                          </div>
                          <div className="tiles">
                            {lists[n].filter((i) => !i.isEquipped).map(tile)}
                          </div>
                        </>
                      ),
                    ),
                  )}
                </div>
              );
            })}
        </section>
      ))}
      {comparing && (
        <div className="pair-rail" role="status">
          <ArrowLeftRight size={16} aria-hidden="true" />
          <span>
            Pick another {comparing.kind === "armor" && comparing.className}{" "}
            {comparing.slotName.replace(/ Weapons$/, " weapon")} to compare with{" "}
            {comparing.name}.
          </span>
          <button className="ghost" onClick={() => compare()}>
            <X size={15} aria-hidden="true" />
            Stop
          </button>
        </div>
      )}
      {children}
    </section>
  );
}
