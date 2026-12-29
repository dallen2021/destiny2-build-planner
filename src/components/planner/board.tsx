import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { gearPower } from "@/lib/destiny/power";
import { PowerLink, PowerDialog, SetMarks, MaterialDialog } from "./gear-power";
import { Info } from "./info-popover";
import { Archive, ArrowLeftRight, ChevronDown, Copy, X } from "lucide-react";
import type {
  CharacterSummary,
  CurrencySummary,
} from "@/lib/destiny/inventory";
import type { ItemTagMap } from "@/lib/destiny/tags";
import type { ItemDropTarget } from "@/lib/destiny/item-actions";
import { equippedFonts, order } from "@/lib/planner/gear";
import {
  setName,
  SLOTS,
  STATS,
  WEAPONS,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { DragLayer, vaultId } from "./drag-items";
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
  canPair,
  GroupMark,
  inAccount,
  isGear,
  namedGroups,
  Tile,
  whereabouts,
} from "./marks";
import type { Moves, Snapshot } from "./moves";
import { ClassIcon, GameImage, StatIcon } from "./parts";
import { SlotGlyph, SlotGlyphFilter } from "./planner-view";
import { TilePeek } from "./tile-peek";
import { groupId, groupItems, sortItems } from "./vault-view";
import { SortTools, useView, ViewMenu } from "./view-menu";

const storeOf = (i: Item) =>
  i.location === "vault" || inAccount(i) ? vaultId : (i.characterId ?? "");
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
type Row = {
  name: string;
  slot?: string;
  holds: (i: Item) => boolean;
};
const slotRow = (slot: string): Row => ({
  name: slot.replace(" Weapons", ""),
  slot,
  holds: (i) => isGear(i) && i.slotName === slot,
});
const kindRow = (name: string, kind: Item["kind"]): Row => ({
  name,
  holds: (i) => i.kind === kind,
});
type Section = { name: string; rows: Row[]; closed?: boolean };
const material = (i: Item) => i.kind === "consumable" || i.kind === "currency";
const resource: Row = {
  name: "",
  holds: (i) =>
    material(i) && i.location === "account" && i.bucket.disabled === true,
};
const sections: Section[] = [
  { name: "Weapons", rows: WEAPONS.map(slotRow) },
  { name: "Armor", rows: SLOTS.map(slotRow) },
  {
    name: "General",
    rows: [
      kindRow("Ghosts", "ghost"),
      kindRow("Vehicles", "vehicle"),
      kindRow("Ships", "ship"),
      kindRow("Finishers", "finisher"),
    ],
  },
  {
    name: "Consumables",
    rows: [
      {
        name: "",
        holds: (i) => material(i) && !resource.holds(i),
      },
    ],
    closed: true,
  },
  { name: "Other resources", rows: [resource], closed: true },
  { name: "Modifications", rows: [kindRow("", "mod")], closed: true },
];
// A live account also returns subclasses, emblems, quests and materials.
const onBoard = (i: Item) =>
  i.location === "postmaster" ||
  sections.some((s) => s.rows.some((r) => r.holds(i)));
const every = sections.flatMap((s) => s.rows);
// The items of one store, by row. The Postmaster has none.
type Store = { all: Item[]; mail: Item[]; rows: Map<Row, Item[]> };
const nearlyFull = 20;
const counted = (n: number, what: string) =>
  n + " " + what + (n === 1 ? "" : "s");

type Look = {
  keys: Map<Item, string>;
  // Where each item is, in words.
  places: Map<Item, string>;
  tags: ItemTagMap;
  draft: Draft;
  inDraft: Set<string>;
  used: Set<string>;
  hits?: Set<Item>;
  comparing?: Item;
  openId?: string;
  movingId?: string;
};
type RowsProps = {
  characters: CharacterSummary[];
  stores: Map<string, Store>;
  // Vault groups by row, from the view the user picked.
  groups: Map<Row, VaultGroup[]>;
  look: Look;
  // Only what a search found.
  hidden: boolean;
  closed: string[];
  folded: string[];
  toggle: (section: string) => void;
  // Bungie left something out of this sync, so what isn’t here is unknown.
  incomplete: boolean;
  // What the Postmasters hold, in words.
  mailNote: string;
  // The one Tab stop: a tile or a vault heading.
  stop?: string;
  current: string;
};
type VaultGroup = { id: string; by: string; name: string; items: Item[] };

// Everything under the search. Typing draws only what the search changes.
const Rows = memo(function Rows({
  characters,
  stores,
  groups,
  look,
  hidden,
  closed,
  folded,
  toggle,
  incomplete,
  mailNote,
  stop,
  current,
}: RowsProps) {
  const { hits, comparing, draft } = look;
  const places = [...characters.map((c) => c.id), vaultId];
  const visibleSections = sections.filter(
    ({ rows }) =>
      rows[0] !== resource ||
      places.some((id) => stores.get(id)!.rows.get(resource)!.length),
  );
  const shut = (name: string) => closed.includes(name);
  const shown = (list: Item[]) =>
    hidden ? list.filter((i) => hits!.has(i)) : list;
  function tile(i: Item) {
    const id = look.keys.get(i)!;
    const picked = comparing?.id === i.id;
    const faded = picked
      ? undefined
      : comparing && !canPair(comparing, i)
        ? "Can’t be compared"
        : hits && !hits.has(i)
          ? "Not a match"
          : undefined;
    return (
      <Tile
        key={id}
        id={id}
        item={i}
        place={look.places.get(i)}
        tags={look.tags[i.id]}
        stop={stop === id}
        isOpen={look.openId === id}
        faded={faded}
        draft={look.inDraft.has(i.id)}
        picked={picked}
        pinned={draft.pins.includes(i.id)}
        excluded={draft.excluded.includes(i.id)}
        saved={look.used.has(i.id)}
        moving={look.movingId === i.id}
      />
    );
  }
  function column(id: string, body: ReactNode) {
    return (
      <Column key={id} id={id} current={current}>
        {body}
      </Column>
    );
  }
  function group({ id, by, name, items }: VaultGroup) {
    const list = shown(items);
    if (hidden && !list.length) return null;
    if (!name) return list.map(tile);
    const fold = folded.includes(id);
    // A folded group still says how much of a search it holds, also when the
    // rest is hidden.
    const found = fold && hits ? items.filter((i) => hits.has(i)).length : 0;
    const count = fold ? items.length : list.length;
    const label =
      name + " · " + count + (found ? " · " + found + " found" : "");
    return [
      <h4 key={"group:" + name}>
        <button
          className="tile-family"
          data-group={id}
          data-name={name}
          data-found={found > 0 || undefined}
          data-named={namedGroups.includes(by) || undefined}
          aria-expanded={!fold}
          aria-label={label}
          title={label}
          tabIndex={stop === id ? 0 : -1}
        >
          <GroupMark by={by} name={name} item={items[0]} />
          <small aria-hidden="true">
            <ChevronDown size={16} />
            {found ? found + "/" + count : count}
          </small>
        </button>
      </h4>,
      ...(fold ? [] : list.map(tile)),
    ];
  }
  // A closed section still says how much of a search it holds.
  function found(name: string) {
    if (!hits || !shut(name)) return 0;
    const rows = sections.find((s) => s.name === name)?.rows;
    let count = 0;
    for (const store of stores.values())
      for (const list of rows
        ? rows.map((r) => store.rows.get(r)!)
        : [store.mail])
        for (const i of list) if (hits.has(i)) count++;
    return count;
  }
  const heading = (name: string, note?: string) => (
    <div className="board-row board-heading">
      <h2>
        <button aria-expanded={!shut(name)} onClick={() => toggle(name)}>
          <ChevronDown size={18} aria-hidden="true" />
          {name}
          {note && <small className="mail-note">{note}</small>}
          {found(name) > 0 && <small>{found(name)} found</small>}
        </button>
      </h2>
    </div>
  );
  return (
    <>
      <section aria-label="Postmaster">
        {heading("Postmaster", mailNote)}
        {!shut("Postmaster") && (
          <div className="board-row">
            {characters.map((c) => {
              const { all, mail } = stores.get(c.id)!;
              const engrams = all.filter(isEngram);
              return column(
                c.id,
                <>
                  <p
                    className="mail-count"
                    data-full={mail.length >= postmasterSize - 3 || undefined}
                  >
                    {!incomplete
                      ? mail.length + "/" + postmasterSize
                      : mail.length
                        ? "At least " + mail.length + "/" + postmasterSize
                        : "Contents unknown"}
                    {mail.length >= postmasterSize - 3 && " · Nearly full"}
                  </p>
                  <div
                    className="engrams"
                    role="img"
                    aria-label={
                      (incomplete ? "At least " : "") +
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
                  <div className="tiles">{shown(mail).map(tile)}</div>
                </>,
              );
            })}
            {column(vaultId, null)}
          </div>
        )}
      </section>
      {visibleSections.map(({ name, rows }) => (
        <section key={name} aria-label={name}>
          {heading(name)}
          {!shut(name) &&
            rows.map((row) => {
              const lists = places.map((id) =>
                shown(stores.get(id)!.rows.get(row)!),
              );
              if (hidden && !lists.some((l) => l.length)) return null;
              if (row.name === "Finishers" && !lists.some((l) => l.length))
                return null;
              if (!row.name) {
                const all = lists.flat();
                const account = all.filter(inAccount);
                const vault = all.filter(
                  (i) => i.location === "vault" && !inAccount(i),
                );
                const carried = all.filter(
                  (i) => i.location === "carried" || i.location === "equipped",
                );
                return (
                  <div className="stack-stores" key={name}>
                    {[
                      { title: "Account", list: account },
                      ...(row === resource
                        ? []
                        : [{ title: "Vault", list: vault }]),
                      ...(carried.length
                        ? [{ title: "Carried", list: carried }]
                        : []),
                    ].map(({ title, list }) => (
                      <div
                        key={title}
                        role="group"
                        aria-label={title + " " + name}
                      >
                        <h3>
                          {title} · {list.length}
                        </h3>
                        <div className="tiles">{list.map(tile)}</div>
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <div
                  key={row.name}
                  className="board-row board-slot"
                  role="group"
                  aria-label={row.name || name}
                  data-slot={row.slot}
                >
                  <h3>
                    {row.slot && <SlotGlyph slot={row.slot} />}
                    {row.name}
                  </h3>
                  {places.map((id, n) =>
                    column(
                      id,
                      id === vaultId ? (
                        <div className="tiles">
                          {groups.get(row)!.map(group)}
                        </div>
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
    </>
  );
});
function Column({
  id,
  current,
  children,
}: {
  id: string;
  current: string;
  children: ReactNode;
}) {
  return (
    <div
      className="store"
      data-store={id}
      data-vault={id === vaultId || undefined}
      data-current={id === current || undefined}
    >
      {children}
    </div>
  );
}

export function Board({
  data,
  moves,
  keys,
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
  dismiss,
  openId,
  compare,
  comparing,
  find,
  refuse,
  children,
}: {
  data: Snapshot & {
    manifestMissingDefinitionCount: number;
    vaultSummary?: { itemCount: number; capacity?: number };
  };
  moves: Moves;
  // One key for each tile, from tileKeys.
  keys: Map<Item, string>;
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
  // Closes the popup.
  dismiss: () => void;
  openId?: string;
  // The first item of a comparison. The next tile picked is compared with it.
  comparing?: Item;
  compare: (item?: Item) => void;
  find: (query: string) => void;
  // Says why a drop did nothing. Nothing at all clears it.
  refuse: (refusal?: { name: string; why: string }) => void;
  // The item popup is placed relative to the board.
  children?: ReactNode;
}) {
  const { items, characters } = data;
  const root = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const narrow = useSheet();
  const [view, change] = useView();
  const [filtering, showFilters] = useState(false);
  const [cursor, moveCursor] = useState({ id: "", view: "" });
  const [shut, close] = useState<string[]>(
    sections.filter((s) => s.closed).map((s) => s.name),
  );
  const [mailChoice, chooseMail] = useState<{ state: string; open?: boolean }>({
    state: "",
  });
  // Phones and tablets show one column at a time.
  // They start on the Guardian of the open build and follow it.
  const [shown, setShown] = useState({ guardian, id: guardian });
  const store = shown.guardian === guardian ? shown.id : guardian;
  const show = (id: string) => setShown({ guardian, id });
  const current = characters.some((c) => c.id === store) ? store : vaultId;
  const byKey = useMemo(
    () => new Map(Array.from(keys, ([item, id]) => [id, item])),
    [keys],
  );
  // With an item open, a narrower screen shows the column that item is in.
  const [wasNarrow, turn] = useState(narrow);
  if (wasNarrow !== narrow) {
    turn(narrow);
    const opened = narrow && openId ? byKey.get(openId) : undefined;
    if (opened) show(storeOf(opened));
  }
  const { query, filters, active, matches } = browse;
  const gear = useMemo(() => items.filter(isGear), [items]);
  const drawn = useMemo(() => items.filter(onBoard), [items]);
  const inDraft = useMemo(() => new Set(selected.map((i) => i.id)), [selected]);
  const copies = useMemo(() => {
    const counts = new Map<number, number>();
    for (const i of gear)
      counts.set(i.itemHash, (counts.get(i.itemHash) ?? 0) + 1);
    return counts;
  }, [gear]);
  const places = useMemo(
    () => new Map(drawn.map((i) => [i, whereabouts(i, identify)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- identify reads only the inventory
    [drawn, characters],
  );
  // Typing stays quick while a thousand tiles catch up.
  const lateQuery = useDeferredValue(query);
  const lateFilters = useDeferredValue(filters);
  const searching = !!lateQuery.trim() || lateFilters.length > 0;
  const hits = useMemo(
    () =>
      searching
        ? new Set(
            drawn.filter(
              gearFilter({
                items: gear,
                browse: { query: lateQuery, filters: lateFilters, active },
                tags,
                draft,
                used,
                identify,
                selected: inDraft,
              }),
            ),
          )
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- identify reads only the inventory
    [
      searching,
      drawn,
      gear,
      lateQuery,
      lateFilters,
      active,
      tags,
      draft,
      used,
      inDraft,
      characters,
    ],
  );
  const hidden = searching && matches;
  // Sorted and split once. Every search and every arrow key draws the board
  // again. Tags matter only to what is arranged by them.
  const sortTags = view.sort === "tag" ? tags : undefined;
  const stores = useMemo(() => {
    const map = new Map<string, Store>();
    for (const id of [vaultId, ...characters.map((c) => c.id)])
      map.set(id, {
        all: [],
        mail: [],
        rows: new Map(every.map((r) => [r, []])),
      });
    for (const i of sortItems(items, view.sort, view.reverse, sortTags)) {
      const store = map.get(storeOf(i));
      if (!store) continue;
      store.all.push(i);
      if (i.location === "postmaster") store.mail.push(i);
      else store.rows.get(every.find((r) => r.holds(i))!)?.push(i);
    }
    return map;
  }, [items, characters, view.sort, view.reverse, sortTags]);
  const incomplete = data.partial || data.manifestMissingDefinitionCount > 0;
  const mail = characters.flatMap((c) => stores.get(c.id)!.mail).length;
  const engrams = characters.flatMap((c) =>
    stores.get(c.id)!.all.filter(isEngram),
  ).length;
  // An empty Postmaster stays shut. A choice lasts until that changes, so new
  // items are never hidden by one made about an empty Postmaster.
  const mailState = mail ? "items" : incomplete ? "unknown" : "empty";
  if (mailChoice.state !== mailState) chooseMail({ state: mailState });
  const mailOpen = mailChoice.open ?? mailState !== "empty";
  // A shut one still names the engrams, which show nowhere else.
  const mailNote =
    [
      incomplete
        ? mail
          ? "At least " + counted(mail, "item")
          : "Contents unknown, sync incomplete"
        : mail
          ? counted(mail, "item")
          : "Empty",
      !mailOpen &&
        engrams > 0 &&
        (incomplete ? "at least " : "") + counted(engrams, "engram") + " held",
    ]
      .filter(Boolean)
      .join(" · ") +
    // One column on screen, so say that the count is not only that one's.
    (narrow && (mail || (!mailOpen && engrams)) ? " across all Guardians" : "");
  const closed = useMemo(
    () => (mailOpen ? shut : [...shut, "Postmaster"]),
    [shut, mailOpen],
  );
  const hasSets = useMemo(() => gear.some((i) => setName(i)), [gear]);
  const armorBy = view.armor === "set" && !hasSets ? "class" : view.armor;
  const groupTags =
    view.weapons === "tag" || view.armor === "tag" ? tags : undefined;
  const groups = useMemo(() => {
    const { rows } = stores.get(vaultId)!;
    return new Map(
      every.map((row) => {
        const by = !row.slot
          ? "none"
          : WEAPONS.includes(row.slot)
            ? view.weapons
            : armorBy;
        return [
          row,
          groupItems(rows.get(row)!, by, groupTags).map((g) => ({
            ...g,
            by,
            id: groupId(row.name, by, g.name),
          })),
        ];
      }),
    );
  }, [stores, view.weapons, armorBy, groupTags]);
  const movingId =
    moves.move && moves.move.state !== "settled" ? moves.move.id : undefined;
  const look = useMemo(
    () => ({
      keys,
      places,
      tags,
      draft,
      inDraft,
      used,
      hits,
      comparing,
      openId,
      movingId,
    }),
    [
      keys,
      places,
      tags,
      draft,
      inDraft,
      used,
      hits,
      comparing,
      openId,
      movingId,
    ],
  );
  // One Tab stop: the last one used, or else the first one on screen.
  const reachable = useMemo(() => {
    const here = hidden ? hits! : undefined;
    const ids: { id: string; item?: Item }[] = [];
    const add = (list: Item[]) => {
      for (const item of list)
        if (!here || here.has(item)) ids.push({ id: keys.get(item)!, item });
    };
    for (const id of narrow
      ? [current]
      : [...characters.map((c) => c.id), vaultId]) {
      const { mail, rows } = stores.get(id)!;
      if (!closed.includes("Postmaster")) add(mail);
      for (const s of sections)
        if (!closed.includes(s.name))
          for (const row of s.rows)
            if (!row.name) {
              if (id === (narrow ? current : vaultId)) {
                const batch = Array.from(stores.values()).flatMap(
                  (store) => store.rows.get(row)!,
                );
                add(batch.filter(inAccount));
                add(batch.filter((i) => !inAccount(i)));
              }
            } else if (id !== vaultId) add(rows.get(row)!);
            else
              for (const g of groups.get(row)!) {
                if (g.name && (!here || g.items.some((i) => here.has(i))))
                  ids.push({ id: g.id });
                if (!view.closed.includes(g.id)) add(g.items);
              }
    }
    return ids;
  }, [
    stores,
    groups,
    characters,
    closed,
    view.closed,
    hidden,
    hits,
    narrow,
    current,
    keys,
  ]);
  const lit = ({ item }: { item?: Item }) =>
    !!item &&
    (!comparing || canPair(comparing, item)) &&
    (!hits || hits.has(item));
  // A new search moves the Tab stop to a match. Arrow keys may leave it.
  const sight = [lateQuery, active, comparing?.id, ...lateFilters].join("|");
  const stop = (
    reachable.find(
      (r) => r.id === cursor.id && (cursor.view === sight || lit(r)),
    ) ??
    reachable.find(lit) ??
    reachable[0]
  )?.id;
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

  const cellAt = (target: EventTarget) =>
    (target as Element).closest<HTMLElement>(".tile, .tile-family");
  const toggle = useCallback(
    (name: string) => {
      if (name === "Postmaster")
        chooseMail({ state: mailState, open: !mailOpen });
      else
        close((all) =>
          all.includes(name) ? all.filter((n) => n !== name) : [...all, name],
        );
    },
    [mailState, mailOpen],
  );
  const fold = (id: string) =>
    change({
      closed: view.closed.includes(id)
        ? view.closed.filter((g) => g !== id)
        : [...view.closed, id],
    });
  const column = (id: string, body: ReactNode) => (
    <Column key={id} id={id} current={current}>
      {body}
    </Column>
  );
  const clear = () =>
    update({ query: "", filters: [], active: false, matches: false });
  const [report, setReport] = useState<string>();
  const powers = useMemo(
    () =>
      new Map(characters.map((c) => [c.id, gearPower(items, c, incomplete)])),
    [items, characters, incomplete],
  );
  const accountPower = useMemo(
    () => gearPower(items, undefined, incomplete),
    [items, incomplete],
  );
  const selectedCharacter = characters.find((c) => c.id === report);
  const vaulted = data.vaultSummary?.capacity
    ? data.vaultSummary.itemCount
    : stores
        .get(vaultId)!
        .all.filter((i) => i.location === "vault" && !inAccount(i)).length;
  // Older snapshots report only free space.
  const free = incomplete ? undefined : data.itemSpace?.vault;
  const size =
    data.vaultSummary?.capacity ?? (free == null ? undefined : vaulted + free);
  const doubles = filters.includes("Duplicates");
  const lane = characters.findIndex((c) => c.id === guardian);
  return (
    <section
      ref={root}
      className="board"
      style={{ "--guardians": characters.length } as React.CSSProperties}
      aria-label="Inventory"
      data-filtering={filtering || undefined}
      data-size={view.size}
      onClick={(e) => {
        const from = cellAt(e.target);
        if (from?.dataset.group) fold(from.dataset.group);
        const item = byKey.get(from?.dataset.id ?? "");
        if (from && item) open(item, from);
      }}
      onFocus={(e) => {
        const { id, group } = cellAt(e.target)?.dataset ?? {};
        const at = id ?? group;
        if (at) moveCursor({ id: at, view: sight });
      }}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
        if (e.key === "Escape" && comparing && !openId) compare();
        else moveFocus(e, root.current, ".tile, .tile-family");
      }}
    >
      <SlotGlyphFilter />
      {lane >= 0 && (
        <i
          className="lane"
          data-on={current === guardian || undefined}
          style={{ "--lane": lane } as React.CSSProperties}
          aria-hidden="true"
        />
      )}
      <div className="board-top" ref={top}>
        <div className="search-row">
          <SearchBox value={query} change={(query) => update({ query })} />
          <FilterToggle
            open={filtering}
            count={filters.length}
            toggle={() => showFilters(!filtering)}
          />
          <button
            className="ghost doubles"
            aria-pressed={doubles}
            aria-label="Duplicates"
            title="Items you own more than once"
            onClick={() =>
              update({
                filters: doubles
                  ? filters.filter((f) => f !== "Duplicates")
                  : [...filters, "Duplicates"],
              })
            }
          >
            <Copy size={16} aria-hidden="true" />
            <span className="long">Duplicates</span>
          </button>
          <ViewMenu view={view} change={change} sets={hasSets} />
          <SortTools view={view} change={change} label="Sort gear" />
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
              data-store={c.id}
              aria-pressed={c.id === current}
              onClick={() => show(c.id)}
            >
              <ClassIcon cls={c.classType} />
              {c.className}
            </button>
          ))}
          <button
            data-store={vaultId}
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
              <button
                type="button"
                onClick={() => setReport(c.id)}
                aria-haspopup="dialog"
                aria-label={
                  c.className +
                  " · " +
                  c.light +
                  " Power · View gear and in-game loadouts"
                }
                className="banner"
                data-active={c.id === guardian || undefined}
                title={c.id === guardian ? "Your active Guardian" : undefined}
              >
                <GameImage path={c.emblemBackgroundPath} />
                <ClassIcon cls={c.classType} />
                <strong>{c.className}</strong>
                {c.id === guardian && <span className="sr-only">Active</span>}
                <b aria-label={c.light + " Power"}>{c.light}</b>
              </button>,
            ),
          )}
          {column(
            vaultId,
            <div
              className="banner"
              data-full={(free != null && free <= nearlyFull) || undefined}
            >
              <Archive size={20} aria-hidden="true" />
              <strong>Vault</strong>
              {free != null && free <= nearlyFull && (
                <em>{free ? "Nearly full · " + free + " free" : "Full"}</em>
              )}
              <b aria-label={vaulted + (size ? " of " + size : "") + " items"}>
                {vaulted}
              </b>
              {!!size && (
                <>
                  <small aria-hidden="true">/ {size}</small>
                  <i className="room" aria-hidden="true">
                    <i
                      style={{ transform: "scaleX(" + vaulted / size + ")" }}
                    />
                  </i>
                </>
              )}
            </div>,
          )}
        </div>
      </div>
      <div className="board-row power-links">
        {characters.map((c) =>
          column(
            c.id,
            <PowerLink view={powers.get(c.id)!} open={() => setReport(c.id)} />,
          ),
        )}
        {column(
          vaultId,
          <PowerLink
            view={accountPower}
            account
            open={() => setReport("account")}
          />,
        )}
      </div>
      {report === "materials" ? (
        <MaterialDialog
          items={items}
          characters={characters}
          partial={incomplete}
          close={() => setReport(undefined)}
        />
      ) : report && (selectedCharacter || report === "account") ? (
        <PowerDialog
          character={selectedCharacter}
          characters={characters}
          view={powers.get(report) ?? accountPower}
          items={items}
          close={() => setReport(undefined)}
        />
      ) : null}
      <div className="board-row standings">
        {characters.map((c) => {
          const fonts = incomplete
            ? undefined
            : equippedFonts(stores.get(c.id)!.all);
          const subclass = stores
            .get(c.id)!
            .all.find((i) => i.isEquipped && i.slotName === "Subclass");
          return column(
            c.id,
            <>
              <dl>
                {order.map((n) => {
                  const stat = c.stats.find((s) => s.name === STATS[n]);
                  const font = fonts?.[n];
                  return (
                    <div key={n}>
                      <dt className="sr-only">{STATS[n]}</dt>
                      <dd>
                        <Info
                          label={
                            STATS[n] + " " + (stat?.value ?? "unavailable")
                          }
                          detail={
                            <>
                              <strong>
                                {STATS[n]} ·{" "}
                                {stat ? stat.value + " / 200" : "Unavailable"}
                              </strong>
                              {stat?.description ??
                                (stat
                                  ? "Equipped Guardian stat from the latest sync."
                                  : "No stat reading this sync.")}
                              {stat && font && font.bonus > 0 && (
                                <strong>
                                  With Armor Charge ·{" "}
                                  {Math.min(200, stat.value + font.bonus)} (+
                                  {font.bonus} from {font.count} {STATS[n]} Font
                                  {font.count === 1 ? "" : "s"}, capped at 200)
                                </strong>
                              )}
                            </>
                          }
                        >
                          <StatIcon index={n} />
                          {stat?.value ?? "—"}
                          <small>{STATS[n]}</small>
                        </Info>
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {subclass && (
                <Info
                  className="subclass-mark"
                  label={"Subclass · " + subclass.name}
                  detail={
                    <>
                      <strong>{subclass.name}</strong>Equipped subclass
                      {!subclass.description
                        ? ""
                        : " · " + subclass.description}
                    </>
                  }
                >
                  <GameImage path={subclass.icon} alt={subclass.name} />
                </Info>
              )}
              <SetMarks items={stores.get(c.id)!.all} partial={incomplete} />
            </>,
          );
        })}
        {column(
          vaultId,
          <ul role="list" className="currencies">
            {currencies.map((c) => (
              <li key={c.itemHash}>
                <Info
                  label={c.name + " " + c.quantity}
                  detail={
                    <>
                      <strong>
                        {c.name} · {c.quantity.toLocaleString("en")}
                      </strong>
                      {c.description || "Account currency · Bungie profile"}
                    </>
                  }
                >
                  <GameImage path={c.icon} alt={c.name} />
                  {c.quantity.toLocaleString("en-US")}
                </Info>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="material-link"
                aria-haspopup="dialog"
                onClick={() => setReport("materials")}
              >
                Materials ›
              </button>
            </li>
          </ul>,
        )}
      </div>
      {hits?.size === 0 && (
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
      <Rows
        characters={characters}
        stores={stores}
        groups={groups}
        look={look}
        hidden={hidden}
        closed={closed}
        folded={view.closed}
        toggle={toggle}
        incomplete={incomplete}
        mailNote={mailNote}
        stop={stop}
        current={current}
      />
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
      <TilePeek
        board={root}
        off={!!openId}
        find={(id) => byKey.get(id)}
        copies={(i) => copies.get(i.itemHash) ?? 1}
        tags={(i) => tags[i.id] ?? []}
      />
      <DragLayer
        board={root}
        narrow={narrow}
        characters={characters}
        data={data}
        busy={moves.busy}
        find={(id) => byKey.get(id)}
        picked={() => {
          refuse();
          dismiss();
        }}
        drop={(item: Item, target: ItemDropTarget) => moves.start(item, target)}
        refuse={(name, why) => refuse({ name, why })}
      />
      {children}
    </section>
  );
}
