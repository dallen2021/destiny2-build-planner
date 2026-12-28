import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Maximize2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { Item, Draft } from "@/lib/planner/model";
import { choice, game } from "@/lib/planner/gear";
import { parseRoll, rollLink } from "@/lib/planner/roll-link";
import {
  artPath,
  noFilters,
  rarities,
  SIZES,
  toggled,
  types,
  useDetail,
  usePageSize,
  useResults,
  warm,
  type Detail,
  type Filters,
  type Group,
  type Row,
} from "./database-data";
import { ammoIcons, weaponIcons } from "./game-icons";
import { Inspector } from "./inspection";
import { Bar, Recoil, weaponRows } from "./item-stats";
import { champion, ChampionIcon, frameOf } from "./marks";
import { ClassIcon, GameImage, Select } from "./parts";
import { Face, perkColumns, title } from "./socket-board";
import { AmmoIcon, GlyphFilter, TypeIcon } from "./type-icon";
import { settleStage, still, type Origin } from "./zoom";
import "./database.css";

const elements = ["Kinetic", "Arc", "Solar", "Void", "Stasis", "Strand"];
const slots = ["Helmet", "Gauntlets", "Chest", "Legs", "Class Item"];
const classes = ["Titan", "Hunter", "Warlock"];
const groups: [Group, string][] = [
  ["element", "Element"],
  ["ammo", "Ammo"],
  ["type", "Weapon type"],
  ["class", "Class"],
  ["slot", "Armor slot"],
  ["rarity", "Rarity"],
];
const split = (perks: string) =>
  perks
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

function Toggles({
  group,
  label,
  values,
  filters,
  pick,
  face,
}: {
  group: Group;
  label: string;
  values: string[];
  filters: Filters;
  pick: (group: Group, value: string) => void;
  // Has an icon, so the button takes the value as its name.
  face?: (value: string) => ReactNode;
}) {
  return (
    <div className="toggles" role="group" aria-label={label} data-group={group}>
      {values.map((value) => (
        <button
          key={value}
          aria-pressed={filters[group] === value}
          aria-label={face ? value : undefined}
          data-value={value}
          onClick={() => pick(group, value)}
        >
          {face ? face(value) : value}
        </button>
      ))}
    </div>
  );
}

// Two hundred of these can be on the page. Only the two that change draw again.
const Entry = memo(function Entry({
  row,
  active,
  owned,
  twin,
}: {
  row: Row;
  active: boolean;
  owned: number;
  // The entry beside it has the same name, so only the hash tells them apart.
  twin: boolean;
}) {
  return (
    <li>
      <button
        className="entry"
        data-hash={row.hash}
        data-active={active || undefined}
        tabIndex={active ? 0 : -1}
      >
        <span className="tile-icon" data-rarity={row.rarity.toLowerCase()}>
          <GameImage path={row.icon} className="tile-face" lazy />
        </span>
        <span className="entry-text">
          <strong data-exotic={row.rarity === "Exotic" || undefined}>
            {row.name}
          </strong>
          <small>
            <TypeIcon type={row.type} />
            {row.type}
            {twin && <span className="entry-hash">#{row.hash}</span>}
          </small>
        </span>
        {owned > 0 && (
          <span className="entry-owned">
            <Check size={12} strokeWidth={3} aria-hidden="true" />
            {owned} owned
          </span>
        )}
        {row.damage && (
          <GameImage
            path={game.damage[row.damage]?.icon}
            alt={row.damage}
            className="element"
          />
        )}
      </button>
    </li>
  );
});

// Swaps the art only once the next one is decoded, so the frame is never empty.
function StageArt({ row, art }: { row: Row; art?: string | null }) {
  const path = art ?? artPath(row.hash);
  const [layers, stack] = useState<string[]>([]);
  const [failed, fail] = useState("");
  const top = layers.at(-1);
  useEffect(() => {
    if (top === path) return;
    let current = true;
    // A pointer running down the list asks for none of the art it passes.
    const id = setTimeout(async () => {
      const img = new Image();
      img.src = "https://www.bungie.net" + path;
      try {
        await img.decode();
        if (current) stack((old) => [...old.slice(-1), path]);
      } catch {
        if (current) fail(path);
      }
    }, 30);
    return () => {
      current = false;
      clearTimeout(id);
    };
  }, [path, top]);
  const missing = failed === path;
  return (
    <>
      <div className="show-glow" key={row.icon} aria-hidden="true">
        <GameImage path={row.icon} />
      </div>
      <div className="show-art" data-waiting={top !== path || undefined}>
        {!missing &&
          layers.map((layer) => (
            <GameImage
              key={layer}
              path={layer}
              alt={layer === path ? row.name : ""}
            />
          ))}
      </div>
      {missing && (
        <div className="show-missing">
          <span className="tile-icon" data-rarity={row.rarity.toLowerCase()}>
            <GameImage path={row.icon} className="tile-face" />
          </span>
          <span>No large picture for this item</span>
        </div>
      )}
    </>
  );
}
function StageFacts({ row, detail }: { row: Row; detail?: Detail }) {
  const item = detail?.item;
  const frame = item?.kind === "weapon" ? frameOf(item) : undefined;
  const stuns = item && champion(item);
  return (
    <>
      <div className="specs">
        <span className="spec">
          <TypeIcon type={row.type} />
          {row.type}
        </span>
        {row.damage && (
          <span className="spec">
            <GameImage
              path={game.damage[row.damage]?.icon}
              className="element"
            />
            {row.damage}
          </span>
        )}
        {item?.inspector?.ammoType && (
          <span className="spec">
            <AmmoIcon ammo={item.inspector.ammoType} />
            {item.inspector.ammoType}
          </span>
        )}
        <span className="spec rarity">{row.rarity}</span>
      </div>
      {(frame || stuns || row.kind === "armor") && (
        <div className="specs boxed">
          {frame && (
            <span className="spec frame">
              <GameImage path={frame.icon} />
              {title(frame as Item["sockets"][number])}
            </span>
          )}
          {stuns && (
            <span className="spec">
              <ChampionIcon type={stuns} />
              {stuns}
            </span>
          )}
          {row.kind === "armor" && item && item.classType !== 3 && (
            <span className="spec class">
              <ClassIcon cls={item.classType} />
              {item.className}
            </span>
          )}
        </div>
      )}
      <p className="flavor">{item?.flavor}</p>
      {detail?.source && <p className="source">{detail.source}</p>}
    </>
  );
}
function StageRoll({ item }: { item: Item }) {
  if (item.kind === "armor") {
    const perk = item.sockets.find((s) => s.role === "Intrinsic");
    return perk?.name ? (
      <div className="show-perk">
        <Face plug={perk} />
        <div>
          <strong>{perk.name}</strong>
          <p>{perk.description}</p>
        </div>
      </div>
    ) : null;
  }
  const { bars, figures } = weaponRows(item, []);
  // A version without a fixed roll has "No selection" first.
  const columns = perkColumns(item)
    .map((c) => ({ ...c, plugs: c.plugs.filter((p) => p.icon) }))
    .filter((c) => c.plugs.length);
  return (
    <>
      <div className="show-perks">
        {columns.map(({ slot, label, plugs }) => (
          <div key={slot.index}>
            <small>{label}</small>
            <div
              role="img"
              aria-label={plugs.map(title).join(", ")}
              style={{ "--wide": Math.ceil(plugs.length / 5) } as CSSProperties}
            >
              {plugs.map((p) => (
                <span
                  key={p.plugHash}
                  data-original={choice(slot) === p || undefined}
                >
                  <GameImage path={p.icon} />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="show-stats">
        {bars.slice(0, 8).map((s) => (
          <div key={s.hash}>
            <span>{s.name}</span>
            <Bar stat={s} />
            <b>{s.value}</b>
          </div>
        ))}
        {figures.length > 0 && (
          <p>
            {figures.map((s) => (
              <span key={s.hash}>
                {s.name === "Rounds Per Minute"
                  ? "RPM"
                  : s.name.replace(" Direction", "")}{" "}
                {s.name === "Recoil Direction" && <Recoil value={s.value} />}
                <b>{s.value}</b>
              </span>
            ))}
          </p>
        )}
      </div>
    </>
  );
}
function Stage({
  row,
  owned,
  version,
  open,
}: {
  row: Row;
  owned: number;
  version?: string;
  open: () => void;
}) {
  const { data } = useDetail(row.hash, 40);
  const frame = useRef(0);
  const box = useRef<HTMLElement>(null);
  // The art leans a few pixels toward the pointer.
  function lean(e: PointerEvent<HTMLElement>) {
    if (frame.current || e.pointerType === "touch" || still()) return;
    const { clientX, clientY } = e;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const stage = box.current;
      if (!stage) return;
      const x = clientX / innerWidth - 0.5;
      const y = clientY / innerHeight - 0.5;
      stage.style.setProperty("--lean", `${-14 * x}px, ${-10 * y}px`);
    });
  }
  return (
    <section
      className="item-stage"
      ref={box}
      aria-label="Item preview"
      data-rarity={row.rarity.toLowerCase()}
      data-kind={row.kind}
      onPointerMove={lean}
      onClick={open}
    >
      <StageArt row={row} art={data?.item.art} />
      <div className="show-head">
        <div>
          <h2>{row.name}</h2>
          <StageFacts row={row} detail={data} />
        </div>
        <button
          className="ghost show-open"
          aria-label={"Open " + row.name}
          onClick={(e) => {
            e.stopPropagation();
            open();
          }}
        >
          <Maximize2 size={15} aria-hidden="true" /> Open
        </button>
      </div>
      <div className="show-foot">
        {data && <StageRoll item={data.item} key={row.hash} />}
      </div>
      <p className="show-meta">
        {owned > 0 && (
          <span>
            <Check size={13} strokeWidth={3} aria-hidden="true" /> You own{" "}
            {owned}
          </span>
        )}
        {!!data?.versions.length && (
          <span>{data.versions.length + 1} versions</span>
        )}
        <span>#{row.hash}</span>
        <span>Manifest {version?.split("-")[0]}</span>
        <span>Game data and icons © Bungie</span>
      </p>
    </section>
  );
}

const wide = "(min-width: 1001px)";
function useWide() {
  return useSyncExternalStore(
    onWide,
    () => matchMedia(wide).matches,
    () => false,
  );
}
function onWide(listener: () => void) {
  const query = matchMedia(wide);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
export function Database({
  initial,
  draft,
  gear,
  items,
  identify,
  owned,
}: {
  initial: string;
  draft: Draft;
  gear: Item[];
  items: Item[];
  identify: (i: Item) => string;
  owned: (i: Item) => void;
}) {
  const [filters, change] = useState<Filters>({ ...noFilters, text: initial });
  // Typing waits for a pause. A click does not.
  const [typing, type] = useState(false);
  const [page, turnTo] = useState(0);
  const [size, resize] = usePageSize();
  const [showMore, more] = useState(false);
  const [picked, pick] = useState<number>();
  const [params, visit] = useState<URLSearchParams>();
  const [from, growFrom] = useState<Origin>();
  const roomy = useWide();
  const root = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const finder = useRef<HTMLInputElement>(null);
  // The art of the page that just closed, for the stage to pick up.
  const landing = useRef<DOMRect | undefined>(undefined);
  // Keys scroll rows under a pointer that is not moving.
  const byKey = useRef(false);
  // Enter was pressed before the answer came.
  const eager = useRef(false);
  const leaving = useRef(false);
  // Which filter chip was just removed.
  const removed = useRef<{ at: number; byKey: boolean } | undefined>(undefined);

  const hash = params?.get("item");
  const { result, stale, failed, retry } = useResults(
    filters,
    page,
    size,
    typing ? 70 : 0,
  );
  const entry = useDetail(hash);
  const data = entry.data;
  const roll =
    data && params ? parseRoll(params, data.item, data.version) : null;
  const rows = useMemo(() => result?.rows ?? [], [result]);
  const active = rows.find((r) => r.hash === picked) ?? rows[0];
  const at = active ? rows.indexOf(active) : -1;
  const copies = useMemo(() => {
    const count = new Map<number, number>();
    for (const { itemHash } of items)
      if (itemHash) count.set(itemHash, (count.get(itemHash) ?? 0) + 1);
    return count;
  }, [items]);

  const arrive = useCallback((next: URLSearchParams) => {
    leaving.current = false;
    const art = document.querySelector(".item-screen .art-frame");
    landing.current =
      !next.get("item") && art && matchMedia(wide).matches
        ? art.getBoundingClientRect()
        : undefined;
    visit(next);
  }, []);
  useEffect(() => {
    const read = () => arrive(new URLSearchParams(location.search));
    const timer = setTimeout(read, 0);
    window.addEventListener("popstate", read);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", read);
    };
  }, [arrive]);
  useLayoutEffect(() => {
    if (hash || !landing.current) return;
    const stage = root.current?.querySelector<HTMLElement>(".item-stage");
    if (stage) settleStage(stage, landing.current);
    landing.current = undefined;
    // A page opened from a link has no row to go back to.
    if (document.activeElement === document.body)
      list.current
        ?.querySelector<HTMLElement>('[tabindex="0"]')
        ?.focus({ preventScroll: true });
  }, [hash]);
  // The neighbours of the picked row are the likeliest next ones.
  const near = [rows[at - 1], rows[at + 1]].map((r) => r?.hash).join();
  useEffect(() => {
    let held: (() => void)[] = [];
    const id = setTimeout(() => {
      held = near
        .split(",")
        .filter(Boolean)
        .map((h) => warm(+h));
    }, 120);
    return () => {
      clearTimeout(id);
      held.forEach((free) => free());
    };
  }, [near]);
  useEffect(() => {
    function slash(e: globalThis.KeyboardEvent) {
      const target = e.target as Element | null;
      if (
        e.key !== "/" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        target?.closest?.("input, select, textarea, dialog")
      )
        return;
      e.preventDefault();
      finder.current?.focus();
      finder.current?.select();
    }
    document.addEventListener("keydown", slash);
    return () => document.removeEventListener("keydown", slash);
  }, []);

  // The pressed control is gone by now, so focus moves on to the next one. A tap
  // does not go to the search box, which would open the keyboard.
  useLayoutEffect(() => {
    if (!removed.current) return;
    const { at, byKey } = removed.current;
    removed.current = undefined;
    const left = root.current!.querySelectorAll<HTMLElement>(".filter-chip");
    if (left.length) left[Math.min(at, left.length - 1)].focus();
    else if (byKey) finder.current?.focus();
  }, [filters]);
  const openFirst = useEffectEvent(() => {
    if (!eager.current || !rows.length) return;
    eager.current = false;
    focusRow(0);
    open(rows[0].hash);
  });
  useEffect(() => {
    if (!stale) openFirst();
  }, [stale, result]);

  function show(next: Filters, typed = false) {
    eager.current = false;
    change(next);
    type(typed);
    turnTo(0);
    pick(undefined);
    list.current?.scrollTo?.(0, 0);
  }
  const toggle = (group: Group, value: string) =>
    show(toggled(filters, group, value));
  function turn(next: number) {
    type(false);
    turnTo(next);
    pick(undefined);
    list.current?.scrollTo?.(0, 0);
    if (!matchMedia(wide).matches) window.scrollTo(0, 0);
  }
  function open(h: number) {
    const url = rollLink(h, [], game.version);
    const stage = root.current?.querySelector(".item-stage");
    const box = !hash && stage?.getBoundingClientRect();
    growFrom(
      box && box.width
        ? {
            stage: box,
            art:
              active?.hash === h
                ? stage!.querySelector(".show-art")?.getBoundingClientRect()
                : undefined,
          }
        : undefined,
    );
    if (hash) history.replaceState({ ...history.state }, "", url);
    else history.pushState({ ...history.state, armory: true }, "", url);
    arrive(new URLSearchParams(location.search));
  }
  function close() {
    // Going back takes a moment, and a second press must not go back again.
    if (leaving.current) return;
    if (history.state?.armory) {
      leaving.current = true;
      history.back();
    } else {
      history.replaceState({ ...history.state }, "", "/?view=catalog");
      arrive(new URLSearchParams());
    }
  }

  const rowOf = (target: EventTarget) =>
    (target as Element).closest<HTMLElement>("[data-hash]");
  function focusRow(n: number) {
    const row = rows[Math.max(0, Math.min(rows.length - 1, n))];
    const button =
      row &&
      list.current?.querySelector<HTMLElement>(`[data-hash="${row.hash}"]`);
    if (!button) return;
    byKey.current = true;
    pick(row.hash);
    button.focus({ preventScroll: true });
    button.scrollIntoView?.({ block: "nearest" });
  }
  function travel(e: KeyboardEvent<HTMLUListElement>) {
    const row = rowOf(e.target);
    if (!row || e.ctrlKey || e.metaKey || e.altKey) return;
    const height = row.offsetHeight || 1;
    const screen = Math.max(
      1,
      Math.floor(Math.min(e.currentTarget.clientHeight, innerHeight) / height) -
        1,
    );
    const now = rows.findIndex((r) => String(r.hash) === row.dataset.hash);
    const next: Record<string, number> = {
      ArrowDown: now + 1,
      ArrowUp: now - 1,
      PageDown: now + screen,
      PageUp: now - screen,
      Home: 0,
      End: rows.length - 1,
    };
    if (!(e.key in next)) return;
    e.preventDefault();
    focusRow(next[e.key]);
  }

  const asked = split(filters.perks);
  const chips = groups.filter(([group]) => filters[group]);
  const filtering = chips.length + asked.length;
  const hidden = filtering - (filters.element ? 1 : 0) - (filters.ammo ? 1 : 0);
  const gone = (e: MouseEvent<HTMLElement>) => {
    removed.current = {
      at: Array.from(
        root.current!.querySelectorAll<HTMLElement>(".filter-chip"),
      ).indexOf(e.currentTarget),
      byKey: !e.detail,
    };
  };
  const clear = (e: MouseEvent<HTMLElement>) => {
    gone(e);
    show({ ...noFilters });
  };
  const armor = filters.kind === "armor";
  const icon = (paths: Record<string, string>) =>
    function Glyph(value: string) {
      return (
        <span className="type-icon">
          <GameImage path={paths[value]} />
        </span>
      );
    };
  // Part of the page is on hand and the rest failed.
  const short = failed && !stale;
  // Keeps the length of the list steady while its later parts arrive.
  const missing =
    result?.done || short
      ? 0
      : Math.min(size, (result?.count ?? 0) - page * size) - rows.length;
  return (
    <section className="database" aria-label="Database" ref={root}>
      <GlyphFilter />
      <div className="browser">
        <div className="browser-head">
          <div className="browser-title">
            <h1>Database</h1>
            <span role="status">
              {result && !(failed && stale)
                ? result.count.toLocaleString("en") +
                  (result.count === 1 ? " item" : " items")
                : ""}
            </span>
          </div>
          <label className="finder">
            <Search size={16} aria-hidden="true" />
            <input
              ref={finder}
              aria-label="Search Database"
              aria-keyshortcuts="/"
              type="search"
              placeholder="Name, type or hash"
              value={filters.text}
              maxLength={100}
              onChange={(e) => show({ ...filters, text: e.target.value }, true)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  focusRow(at);
                }
                if (e.key === "Escape") eager.current = false;
                if (e.key !== "Enter") return;
                // The same press would go on to the Back button of the page.
                e.preventDefault();
                if (stale) {
                  eager.current = true;
                  type(false);
                } else if (active) {
                  focusRow(at);
                  open(active.hash);
                }
              }}
              onBlur={() => {
                eager.current = false;
              }}
            />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <div className="browser-row">
            <div className="segments" role="group" aria-label="Item kind">
              {[
                ["", "All"],
                ["weapon", "Weapons"],
                ["armor", "Armor"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={filters.kind === value}
                  onClick={() =>
                    filters.kind !== value && toggle("kind", value)
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              className="ghost"
              aria-expanded={showMore}
              aria-controls="more-filters"
              onClick={() => more(!showMore)}
            >
              <SlidersHorizontal size={15} aria-hidden="true" /> Filters
              {hidden > 0 && <span className="count">{hidden}</span>}
            </button>
          </div>
          {armor ? (
            <Toggles
              group="slot"
              label="Armor slot"
              values={slots}
              filters={filters}
              pick={toggle}
            />
          ) : (
            <div className="browser-row">
              <Toggles
                group="element"
                label="Element"
                values={elements}
                filters={filters}
                pick={toggle}
                face={(v) => <GameImage path={game.damage[v]?.icon} />}
              />
              <Toggles
                group="ammo"
                label="Ammo"
                values={Object.keys(ammoIcons)}
                filters={filters}
                pick={toggle}
                face={icon(ammoIcons)}
              />
            </div>
          )}
          {showMore && (
            <div className="more-filters" id="more-filters">
              {!armor && (
                <Toggles
                  group="type"
                  label="Weapon type"
                  values={types}
                  filters={filters}
                  pick={toggle}
                  face={(v) => (
                    <>
                      {icon(weaponIcons)(v)}
                      <small>{v}</small>
                    </>
                  )}
                />
              )}
              {filters.kind !== "weapon" && (
                <>
                  <h3>Class</h3>
                  <Toggles
                    group="class"
                    label="Class"
                    values={classes}
                    filters={filters}
                    pick={toggle}
                  />
                </>
              )}
              {!filters.kind && (
                <>
                  <h3>Armor</h3>
                  <Toggles
                    group="slot"
                    label="Armor slot"
                    values={slots}
                    filters={filters}
                    pick={toggle}
                  />
                </>
              )}
              <h3>Rarity</h3>
              <Toggles
                group="rarity"
                label="Rarity"
                values={rarities}
                filters={filters}
                pick={toggle}
              />
              <label className="finder">
                <Crosshair size={16} aria-hidden="true" />
                <input
                  aria-label="Find roll"
                  aria-describedby="roll-help"
                  type="search"
                  value={filters.perks}
                  maxLength={160}
                  placeholder="Explosive Payload, Firefly"
                  onChange={(e) =>
                    show({ ...filters, perks: e.target.value }, true)
                  }
                />
              </label>
              <p className="quiet" id="roll-help">
                {asked.length > 4 ? (
                  <span className="negative">
                    Only the first four perks are used.
                  </span>
                ) : (
                  "Up to four, split by commas. They must fit on one roll."
                )}
              </p>
            </div>
          )}
          {filtering > 0 && (
            <div className="active-filters">
              {chips.map(([group, label]) => (
                <button
                  className="filter-chip"
                  key={group}
                  aria-label={"Remove " + label + ": " + filters[group]}
                  onClick={(e) => {
                    gone(e);
                    toggle(group, filters[group]);
                  }}
                >
                  {filters[group]} <X size={12} aria-hidden="true" />
                </button>
              ))}
              {asked.slice(0, 4).map((perk, i) => (
                <button
                  className="filter-chip"
                  key={i + perk}
                  aria-label={"Remove perk: " + perk}
                  onClick={(e) => {
                    gone(e);
                    show({
                      ...filters,
                      perks: asked.filter((_, n) => n !== i).join(", "),
                    });
                  }}
                >
                  {perk} <X size={12} aria-hidden="true" />
                </button>
              ))}
              <button className="text-link" onClick={clear}>
                Clear filters
              </button>
            </div>
          )}
        </div>
        {failed && stale ? (
          <div className="blank" role="alert">
            <h3>Couldn’t load the Database</h3>
            <p>Check your connection and try again.</p>
            <button className="ghost" onClick={retry}>
              Retry
            </button>
          </div>
        ) : result && !result.count ? (
          <div className="blank">
            <h3>No matches</h3>
            <p>Check the spelling, or use fewer filters.</p>
            <button className="ghost" onClick={clear}>
              Clear search and filters
            </button>
          </div>
        ) : (
          <ul
            className="entries"
            role="list"
            aria-label="Items"
            aria-busy={stale || (!result?.done && !failed)}
            ref={list}
            data-stale={(stale && !!result) || undefined}
            style={{ "--missing": Math.max(0, missing) } as CSSProperties}
            onKeyDown={travel}
            onWheel={() => {
              byKey.current = false;
            }}
            onPointerMove={(e) => {
              if (e.movementX || e.movementY) byKey.current = false;
            }}
            onPointerOver={(e) => {
              const row = !byKey.current && rowOf(e.target);
              if (row && e.pointerType !== "touch") pick(+row.dataset.hash!);
            }}
            onFocus={(e) => {
              const row = rowOf(e.target);
              if (row) pick(+row.dataset.hash!);
            }}
            onClick={(e) => {
              const row = rowOf(e.target);
              if (row) open(+row.dataset.hash!);
            }}
          >
            {result
              ? rows.map((row, i) => (
                  <Entry
                    key={row.hash}
                    row={row}
                    active={row === active}
                    owned={copies.get(row.hash) ?? 0}
                    twin={
                      row.name === rows[i - 1]?.name ||
                      row.name === rows[i + 1]?.name
                    }
                  />
                ))
              : Array.from({ length: 14 }, (_, i) => (
                  <li key={i} className="entry entry-ghost" aria-hidden="true">
                    <i />
                    <span />
                  </li>
                ))}
            {short && (
              <li className="entries-rest">
                <span role="alert">Couldn’t load the rest of this page.</span>
                <button
                  className="ghost"
                  onClick={() => {
                    focusRow(rows.length - 1);
                    retry();
                  }}
                >
                  Retry
                </button>
              </li>
            )}
          </ul>
        )}
        <div className="browser-foot">
          <nav aria-label="Results pages">
            <button
              className="subtle square"
              aria-label="Previous page"
              disabled={!page}
              onClick={() => turn(page - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span>
              {result?.count
                ? page * size +
                  1 +
                  "–" +
                  (short
                    ? page * size + rows.length
                    : Math.min((page + 1) * size, result.count)) +
                  " of " +
                  result.count.toLocaleString("en")
                : "0 of 0"}
            </span>
            <button
              className="subtle square"
              aria-label="Next page"
              disabled={!result || result.count <= (page + 1) * size}
              onClick={() => turn(page + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </nav>
          <Select
            label="Items per page"
            value={String(size)}
            onChange={(n) => {
              turn(0);
              resize(+n);
            }}
          >
            {SIZES.map((n) => (
              <option key={n} value={n}>
                {n} per page
              </option>
            ))}
          </Select>
        </div>
      </div>
      {roomy && active ? (
        <Stage
          row={active}
          owned={copies.get(active.hash) ?? 0}
          version={result?.version}
          open={() => {
            focusRow(at);
            open(active.hash);
          }}
        />
      ) : (
        <div className="item-stage item-stage-idle" aria-hidden="true" />
      )}
      {hash && !data && (
        <div role="status" className="notice opening">
          {entry.failed ? "Item unavailable" : "Loading item…"}
          {entry.failed && <button onClick={entry.retry}>Retry</button>}
          <button onClick={close}>Close</button>
        </div>
      )}
      {data && roll === null && (
        <div className="notice opening" role="alert">
          Roll unavailable for this manifest version.
          <button onClick={() => open(data.item.itemHash!)}>
            View base item
          </button>
          <button onClick={close}>Close</button>
        </div>
      )}
      {data && roll && (
        <Inspector
          key={data.item.itemHash}
          item={data.item}
          draft={draft}
          gear={gear}
          all={items}
          identify={identify}
          close={close}
          catalog={{
            open,
            from,
            versions: data.versions,
            source: data.source,
            roll,
            owned,
            onRoll: (mods) =>
              history.replaceState(
                { ...history.state },
                "",
                rollLink(data.item.itemHash!, mods, data.version),
              ),
          }}
        />
      )}
    </section>
  );
}
