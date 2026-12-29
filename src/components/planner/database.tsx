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
import { createPortal, flushSync } from "react-dom";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Maximize2,
  PencilRuler,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { Item, Draft, Mod } from "@/lib/planner/model";
import { choice, formatDelta, game } from "@/lib/planner/gear";
import { parseRoll, rollLink } from "@/lib/planner/roll-link";
import {
  ALL,
  artPath,
  copyHas,
  countOwned,
  countText,
  isTheoretical,
  noFilters,
  ownedText,
  rarities,
  SIZES,
  seasonMark,
  sourceNote,
  toggled,
  types,
  unidentified,
  useDetail,
  useDetails,
  usePageSize,
  useResults,
  versionsOf,
  warm,
  type Detail,
  type Filters,
  type Group,
  type Owned,
  type Reach,
  type Row,
} from "./database-data";
import { ammoIcons, weaponIcons } from "./game-icons";
import { Inspector } from "./inspection";
import { Bar, Recoil, statRows, weaponRows } from "./item-stats";
import { champion, ChampionIcon, frameOf } from "./marks";
import { ClassIcon, GameImage, Select, StatIcon } from "./parts";
import { Face, perkColumns, tallest, title } from "./socket-board";
import { EnhancedMark, PerkIcon } from "./perk-icon";
import { AmmoIcon, GlyphFilter, TypeIcon } from "./type-icon";
import { settleStage, still, type Origin } from "./zoom";
import "./database.css";

const elements = ["Kinetic", "Arc", "Solar", "Void", "Stasis", "Strand"];
const slots = ["Helmet", "Gauntlets", "Chest", "Legs", "Class Item"];
const classes = ["Titan", "Hunter", "Warlock"];
const kinds: Record<string, string> = { weapon: "Weapons", armor: "Armor" };
const groups: [Group, string][] = [
  ["kind", "Item kind"],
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
  named,
}: {
  group: Group;
  label: string;
  values: string[];
  filters: Filters;
  pick: (group: Group, value: string) => void;
  // Has an icon, so the button takes the value as its name.
  face?: (value: string) => ReactNode;
  // Writes the name under the icon of the one in use.
  named?: boolean;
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
          {named && filters[group] === value && <small>{value}</small>}
        </button>
      ))}
    </div>
  );
}

// Bungie draws the season mark over the whole icon.
function MarkedIcon({ row, lazy }: { row: Row; lazy?: boolean }) {
  return (
    <span className="tile-icon" data-rarity={row.rarity.toLowerCase()}>
      <GameImage path={row.icon} className="tile-face" lazy={lazy} />
      <GameImage path={row.watermark} className="tile-layer" lazy={lazy} />
    </span>
  );
}
function OwnedMark() {
  return <Check size={13} strokeWidth={3} aria-hidden="true" />;
}
function Kind({ theoretical }: { theoretical?: boolean }) {
  return (
    <strong className="roll-kind" data-theoretical={theoretical || undefined}>
      {theoretical ? (
        <PencilRuler size={15} aria-hidden="true" />
      ) : (
        <BookOpen size={15} aria-hidden="true" />
      )}
      {theoretical ? "Theoretical roll" : "Catalog version"}
    </strong>
  );
}

// Where a row sits among all matches. Only rows near the view are on the page.
const place = (at: number, first: number, count: number) => ({
  style: { "--at": at } as CSSProperties,
  "aria-posinset": first + at + 1,
  "aria-setsize": count,
});
// Only the two rows that change draw again.
const Entry = memo(function Entry({
  row,
  at,
  first,
  count,
  active,
  owned,
  places,
  twin,
}: {
  row: Row;
  at: number;
  // Rows on the pages before this one, and on all of them.
  first: number;
  count: number;
  active: boolean;
  // Such as "2 owned", or "2+ owned" when a sync is not complete.
  owned: string;
  places?: string;
  // The entry beside it has the same name.
  twin: boolean;
}) {
  const mark = seasonMark(row.watermark);
  return (
    <li {...place(at, first, count)}>
      <button
        className="entry"
        data-hash={row.hash}
        data-active={active || undefined}
        tabIndex={active ? 0 : -1}
      >
        <MarkedIcon row={row} lazy />
        <span className="entry-text">
          <strong data-exotic={row.rarity === "Exotic" || undefined}>
            {row.name}
          </strong>
          <small>
            <TypeIcon type={row.type} />
            {row.type}
            {twin && (
              <span className="entry-hash">
                {mark && (
                  <span className="season-mark">
                    <GameImage path={mark} lazy />
                  </span>
                )}
                #{row.hash}
                {!mark && " · No season mark"}
              </span>
            )}
          </small>
        </span>
        {owned && (
          <span className="entry-owned">
            <span>
              <OwnedMark />
              {owned}
            </span>
            {places && <small>{places}</small>}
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

function Ghost({ at }: { at: number }) {
  return (
    <li
      className="entry entry-ghost"
      aria-hidden="true"
      style={{ "--at": at } as CSSProperties}
    >
      <i />
      <span />
    </li>
  );
}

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
          {frame && "plugHash" in frame && (
            <span className="spec frame">
              <PerkIcon plug={frame} />
              {title(frame)}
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
      {detail && <p className="source">{sourceNote(detail)}</p>}
    </>
  );
}
// The perks in use by name, and what they do to the stats. The preview counts
// from the weapon with its frame but no perks, and the page from the catalog
// version, as its table does.
function RollLine({
  item,
  mods = [],
  bare,
}: {
  item: Item;
  mods?: Mod[];
  bare?: boolean;
}) {
  const columns = perkColumns(item, mods).map((c) => c.slot);
  const perks = columns.map((s) => choice(s, mods)).filter((p) => p.plugHash);
  const others = item.sockets
    .filter((s) => !columns.includes(s) && choice(s, mods) !== s)
    .map((s) => choice(s, mods));
  const open = columns.length - perks.length;
  const plain = item.sockets.map((s) =>
    columns.includes(s) ? { ...s, isEnabled: false } : s,
  );
  const base = bare && statRows({ ...item, sockets: plain }, []);
  const changes = statRows(item, mods)
    .map((s, i) => ({ ...s, by: s.value - (base ? base[i].value : s.was) }))
    .filter((s) => s.unsupported || s.by);
  if (!columns.length) return null;
  return (
    <div className="roll-now" role="group" aria-label="Active roll">
      <p>
        {[
          ...[...perks, ...others].map(title),
          open && open + (open > 1 ? " perks" : " perk") + " not picked",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p>
        <small>{bare ? "From base stats" : "From catalog version"}</small>
        {changes.map((s) => (
          <span key={s.hash}>
            {s.name.replace(/ (Direction|Effectiveness)$/, "")}{" "}
            <b
              className={
                s.unsupported ? undefined : s.by > 0 ? "positive" : "negative"
              }
            >
              {s.unsupported ? "unknown" : formatDelta(s.by)}
            </b>
          </span>
        ))}
        {!changes.length && <span>No stat changes</span>}
      </p>
    </div>
  );
}
// The shared page has no place for this line, so it goes in above the stats.
function PageRoll({ item, mods }: { item: Item; mods: Mod[] }) {
  const [side, place] = useState<Element | null>(null);
  const find = useCallback(
    (el: HTMLElement | null) =>
      place(el?.closest("dialog")?.querySelector(".inspect-side") ?? null),
    [],
  );
  return (
    <>
      <span hidden ref={find} />
      {side && createPortal(<RollLine item={item} mods={mods} />, side)}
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
      <div className="show-perks" style={tallest(columns)}>
        {columns.map(({ slot, label, plugs }) => (
          <div key={slot.index}>
            <small>{label}</small>
            <div role="img" aria-label={plugs.map(title).join(", ")}>
              {plugs.map((p) => (
                <span
                  key={p.plugHash}
                  data-original={choice(slot) === p || undefined}
                  data-enhanced={p.enhanced || undefined}
                >
                  <GameImage path={p.icon} />
                  {p.enhanced && <EnhancedMark />}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="show-stats">
        <RollLine item={item} bare />
        {bars.slice(0, 8).map((s) => (
          <div key={s.hash}>
            <StatIcon hash={s.hash} icon={s.icon} />
            <span>{s.name}</span>
            <Bar stat={s} />
            <b>{s.unsupported ? "—" : s.value}</b>
          </div>
        ))}
        {figures.length > 0 && (
          <p>
            {figures.map((s) => (
              <span key={s.hash}>
                {s.name === "Rounds Per Minute"
                  ? "RPM"
                  : s.name.replace(" Direction", "")}{" "}
                {s.name === "Recoil Direction" && !s.unsupported && (
                  <Recoil value={s.value} />
                )}
                <b>{s.unsupported ? "—" : s.value}</b>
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
  owned: string;
  version?: string;
  open: () => void;
}) {
  const { data } = useDetail(row.hash, 40);
  const versions = data ? versionsOf(data).length + 1 : 1;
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
          <Kind />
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
        {owned && (
          <span>
            <OwnedMark /> {owned}
          </span>
        )}
        {versions > 1 && <span>{versions} versions</span>}
        <span>#{row.hash}</span>
        <span>Manifest {version?.split("-")[0]}</span>
        <span>Game data and icons © Bungie</span>
      </p>
    </section>
  );
}

const asRow = ({ item }: Detail): Row => ({
  hash: item.itemHash,
  name: item.name,
  kind: item.kind as Row["kind"],
  icon: item.icon!,
  type: item.family ?? item.slotName,
  slot: item.slotName,
  damage: item.damageType.name ?? undefined,
  rarity: item.rarity!,
  classType: item.classType,
  watermark: item.iconLayers.watermark ?? undefined,
});
// Mounted only while it is open, so the sources are asked for only then.
function Versions({
  detail,
  owned,
  open,
}: {
  detail: Detail;
  owned: (hash: number) => string;
  open: (hash: number) => void;
}) {
  const here = detail.item.itemHash;
  const all = [asRow(detail), ...versionsOf(detail)];
  const found = useDetails(all.map((v) => v.hash));
  const known = found.every((f) => f.data);
  return (
    <>
      <p className="quiet">
        The game data has no season names. Compare the mark on each icon.
      </p>
      <ul role="list">
        {all.map((row, i) => {
          const { data, failed } = found[i];
          const why =
            data && unidentified(data, known ? found.map((f) => f.data) : []);
          const frame = data && row.kind === "weapon" && frameOf(data.item);
          const mine = owned(row.hash);
          return (
            <li key={row.hash}>
              <button
                aria-current={row.hash === here || undefined}
                onClick={() => open(row.hash)}
              >
                <MarkedIcon row={row} />
                <span>
                  <strong>
                    {data
                      ? (data.source ?? "Source not listed")
                      : failed
                        ? "Couldn’t load the source"
                        : "Loading source…"}
                  </strong>
                  {why && <span>Version not identified: {why}</span>}
                  <small>
                    {[
                      row.damage,
                      frame && "plugHash" in frame && title(frame),
                      row.rarity,
                      "#" + row.hash,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  <small>
                    {row.hash === here
                      ? "Open now"
                      : !seasonMark(row.watermark)
                        ? "No season mark"
                        : row.watermark === all[0].watermark
                          ? "Same season mark as the open version"
                          : "Different season mark"}
                  </small>
                  {mine && (
                    <small className="mine">
                      <OwnedMark /> {mine}
                    </small>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
// Says what the item page shows: the catalog version or the player's own picks,
// the copies in the loaded gear, and the other versions.
function PageKind({
  detail,
  theoretical,
  match,
  owned,
  complete,
  open,
}: {
  detail: Detail;
  theoretical: boolean;
  // A loaded copy has the player's picks.
  match: boolean;
  owned: Map<number, Owned>;
  complete?: boolean;
  open: (hash: number) => void;
}) {
  const [shown, show] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const here = detail.item.itemHash;
  const mine = owned.get(here);
  const count = versionsOf(detail).length + 1;
  // `items` can leave out armor of other classes until a caller says otherwise.
  const unsure =
    !mine && complete === undefined && detail.item.kind === "armor";
  return (
    <div
      className="page-kind"
      role="group"
      aria-label="What this page shows"
      data-complete={complete || undefined}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !shown) return;
        // The same key would close the item.
        e.preventDefault();
        e.stopPropagation();
        show(false);
        opener.current?.focus();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <div>
        <span role="status">
          <Kind theoretical={theoretical} />
          <small className="kind-hint" data-match={match || undefined}>
            {match
              ? mine?.sample
                ? "Your picks. A sample copy has these perks."
                : "Your picks. A copy you own has these perks."
              : theoretical
                ? "Your picks. It may not be obtainable."
                : detail.item.kind === "weapon"
                  ? "Not every roll shown can drop."
                  : "From the game data, not a copy."}
          </small>
        </span>
        {!unsure && (
          <small className="kind-owned">
            {mine && <OwnedMark />} {ownedText(mine, complete)}
          </small>
        )}
      </div>
      {count > 1 && (
        <button
          ref={opener}
          className="ghost"
          aria-expanded={shown}
          aria-controls="item-versions"
          onClick={() => {
            // Safari gives no focus to a pressed button.
            opener.current?.focus();
            show(!shown);
          }}
        >
          {count} versions <ChevronDown size={15} aria-hidden="true" />
        </button>
      )}
      {shown && (
        <div
          className="versions"
          id="item-versions"
          role="group"
          aria-label="Item versions"
          tabIndex={-1}
        >
          <Versions
            detail={detail}
            owned={(hash) => {
              const copies = owned.get(hash);
              return copies ? ownedText(copies, complete) : "";
            }}
            open={(hash) => {
              if (hash !== here) return open(hash);
              show(false);
              opener.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}

// Rows drawn above and below the ones in view, and how often that is worked out.
const SPARE = 8;
const STEP = 4;
const ROW = 56;
const rowHeight = (list: HTMLElement) =>
  list.querySelector<HTMLElement>(":scope > li")?.offsetHeight || ROW;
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
  topBar,
  draft,
  gear,
  items,
  identify,
  owned,
  complete,
}: {
  initial: string;
  topBar: (backToResults: () => void) => ReactNode;
  draft: Draft;
  gear: Item[];
  items: Item[];
  identify: (i: Item) => string;
  owned: (i: Item) => void;
  // True only when `items` holds everything the player owns, for every class.
  // Until then the page never says that a copy is not owned.
  complete?: boolean;
}) {
  const [filters, change] = useState<Filters>({ ...noFilters, text: initial });
  // Typing waits for a pause. A click does not.
  const [typing, type] = useState(false);
  const [page, turnTo] = useState(0);
  const [size, resize] = usePageSize();
  const [showMore, more] = useState(false);
  const [picked, pick] = useState<number>();
  const [params, visit] = useState<URLSearchParams>();
  // The choices made since the item opened.
  const [made, make] = useState<Mod[]>();
  const [from, growFrom] = useState<Origin>();
  const [seen, look] = useState<Reach>([0, 2 * SPARE + STEP]);
  // The row with the focus stays on the page wherever the list scrolls to.
  const [held, hold] = useState<number>();
  const roomy = useWide();
  const root = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const finder = useRef<HTMLInputElement>(null);
  // The search box and, on a narrow screen, the filters. They stay in view there.
  const bar = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // The search changed, so the list starts over.
  const restart = useRef(false);
  // The art of the page that just closed, for the stage to pick up.
  const landing = useRef<DOMRect | undefined>(undefined);
  const returning = useRef(false);
  // Keys scroll rows under a pointer that is not moving.
  const byKey = useRef(false);
  // Enter was pressed before the answer came.
  const eager = useRef(false);
  const leaving = useRef(false);
  // Which filter chip was just removed.
  const removed = useRef<{ at: number; byKey: boolean } | undefined>(undefined);
  // A scroll in progress, and where the mouse is over the list meanwhile.
  const rolling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mouse = useRef<[number, number] | undefined>(undefined);
  // A key went to a row that is still on its way.
  const goal = useRef<number | undefined>(undefined);

  const hash = params?.get("item");
  const { result, stale, failed, retry } = useResults(
    filters,
    page,
    size,
    typing ? 70 : 0,
    seen,
  );
  const entry = useDetail(hash);
  const data = entry.data;
  const roll =
    data && params ? parseRoll(params, data.item, data.version) : null;
  const rows = useMemo(() => result?.rows ?? [], [result]);
  const at = Math.max(
    0,
    picked ? rows.findIndex((r) => r?.hash === picked) : 0,
  );
  const active = rows[at];
  const picks = made ?? roll ?? [];
  const theoretical = !!data && isTheoretical(data.item, picks);
  const copies = useMemo(() => countOwned(items, identify), [items, identify]);

  const arrive = useCallback((next: URLSearchParams) => {
    leaving.current = false;
    const art = document.querySelector(".item-screen .art-frame");
    returning.current =
      !next.has("item") &&
      !!document.querySelector(".item-screen[data-catalog]");
    landing.current =
      !next.get("item") && art && matchMedia(wide).matches
        ? art.getBoundingClientRect()
        : undefined;
    make(undefined);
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
    if (hash || !returning.current) return;
    returning.current = false;
    const stage = root.current?.querySelector<HTMLElement>(".item-stage");
    if (stage && landing.current) settleStage(stage, landing.current);
    landing.current = undefined;
    // A page opened from a link has no row to go back to.
    if (document.activeElement === document.body) {
      const row = list.current?.querySelector<HTMLElement>('[tabindex="0"]');
      (row ?? finder.current)?.focus({ preventScroll: true });
    }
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
  // On a narrow screen the page scrolls. A new list begins under the search box,
  // not where the last one was left.
  useLayoutEffect(() => {
    if (!restart.current) return;
    restart.current = false;
    if (matchMedia(wide).matches || !list.current || !bar.current) return;
    const over =
      list.current.getBoundingClientRect().top - bar.current.offsetHeight;
    if (over < 0) scrollBy(0, over);
  }, [filters]);
  // The open filters fill the space under the search box, so that goes to the top.
  const folded = !roomy && showMore;
  useLayoutEffect(() => {
    const below = folded ? bar.current!.getBoundingClientRect().top : 0;
    if (below > 0) scrollBy(0, below);
  }, [folded]);
  const openFirst = useEffectEvent(() => {
    if (!eager.current || !rows[0]) return;
    eager.current = false;
    focusRow(0);
    open(rows[0].hash);
  });
  const arriveAt = useEffectEvent(() => {
    if (goal.current == null || !rows[goal.current]) return;
    if (list.current?.contains(document.activeElement)) focusRow(goal.current);
    goal.current = undefined;
  });
  useEffect(() => arriveAt(), [rows]);

  // Which rows are near the view. The list scrolls by itself beside the stage,
  // and with the page on a narrow screen.
  const survey = useCallback(() => {
    const box = list.current;
    if (!box) return;
    const row = rowHeight(box);
    const own = matchMedia(wide).matches;
    const top = own ? box.scrollTop : -box.getBoundingClientRect().top;
    const view = own ? box.clientHeight : innerHeight;
    const first = Math.max(0, Math.floor(top / row) - SPARE);
    const from = first - (first % STEP);
    const to = from + Math.ceil(view / row) + 2 * SPARE + STEP;
    look((old) => (old[0] === from && old[1] === to ? old : [from, to]));
  }, []);
  const blank = !result?.count || (failed && stale);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    // The rows are drawn in the same frame as the scroll, so none show late.
    const follow = (e: Event) => {
      if (e.target !== box && e.target !== document) return;
      flushSync(survey);
      // Rows running past the mouse are not previewed. The one it ends on is.
      clearTimeout(rolling.current);
      rolling.current = setTimeout(() => {
        rolling.current = undefined;
        if (byKey.current || !mouse.current) return;
        const row = document
          .elementFromPoint?.(...mouse.current)
          ?.closest<HTMLElement>("[data-hash]");
        if (row && box.contains(row)) pick(+row.dataset.hash!);
      }, 100);
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(survey);
    observer?.observe(box);
    if (!observer) survey();
    document.addEventListener("scroll", follow, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", survey);
    return () => {
      clearTimeout(rolling.current);
      rolling.current = undefined;
      observer?.disconnect();
      document.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", survey);
    };
  }, [survey, blank]);
  useEffect(() => {
    if (!stale) openFirst();
  }, [stale, result]);

  function show(next: Filters, typed = false) {
    eager.current = false;
    restart.current = true;
    change(next);
    type(typed);
    turnTo(0);
    pick(undefined);
    rewind();
  }
  function rewind() {
    goal.current = undefined;
    hold(undefined);
    look(([from, to]) => [0, to - from]);
    list.current?.scrollTo?.(0, 0);
  }
  const toggle = (group: Group, value: string) =>
    show(toggled(filters, group, value));
  function turn(next: number) {
    type(false);
    turnTo(next);
    pick(undefined);
    rewind();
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
    const box = list.current;
    const to = Math.max(0, Math.min(rows.length - 1, n));
    const row = rows[to];
    if (!box || !rows.length) return;
    byKey.current = true;
    if (!row) {
      // The server has not sent this row yet. Go there and wait for it.
      goal.current = to;
      const y = to * rowHeight(box);
      if (matchMedia(wide).matches) box.scrollTo?.(0, y);
      else scrollTo(0, y + scrollY + box.getBoundingClientRect().top);
      survey();
      return;
    }
    goal.current = undefined;
    // The row can be far from the ones drawn now.
    flushSync(() => {
      pick(row.hash);
      hold(row.hash);
    });
    const button = box.querySelector<HTMLElement>(`[data-hash="${row.hash}"]`);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView?.({ block: "nearest" });
    flushSync(survey);
  }
  function travel(e: KeyboardEvent<HTMLUListElement>) {
    const row = rowOf(e.target);
    if (!row || e.ctrlKey || e.metaKey || e.altKey) return;
    const height = rowHeight(e.currentTarget);
    const screen = Math.max(
      1,
      Math.floor(Math.min(e.currentTarget.clientHeight, innerHeight) / height) -
        1,
    );
    const now =
      goal.current ??
      rows.findIndex((r) => String(r?.hash) === row.dataset.hash);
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
  // Only the first four perks are used.
  const filtering = chips.length + Math.min(asked.length, 4);
  const gone = (e: MouseEvent<HTMLElement>) => {
    removed.current = {
      at: Array.from(
        root.current!.querySelectorAll<HTMLElement>(".filter-chip"),
      ).indexOf(e.currentTarget),
      byKey: !e.detail,
    };
  };
  // What was typed in the search box stays.
  const clear = (e: MouseEvent<HTMLElement>) => {
    gone(e);
    show({ ...noFilters, text: filters.text });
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
  const everything = size === ALL;
  // Keeps the length of the list steady while its later parts arrive.
  const length =
    result && !result.done && !short
      ? Math.min(size, result.count - page * size)
      : rows.length;
  function shut() {
    more(false);
    opener.current?.focus({ preventScroll: true });
  }
  const filterButton = (
    <button
      className="ghost"
      aria-expanded={showMore}
      aria-controls="more-filters"
      ref={opener}
      onClick={() => more(!showMore)}
    >
      <SlidersHorizontal size={15} aria-hidden="true" /> Filters
      {filtering > 0 && <span className="count">{filtering}</span>}
    </button>
  );
  const quick = (
    <>
      <div className="browser-row">
        <div className="segments" role="group" aria-label="Item kind">
          {[["", "All"], ...Object.entries(kinds)].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={filters.kind === value}
              onClick={() => filters.kind !== value && toggle("kind", value)}
            >
              {label}
            </button>
          ))}
        </div>
        {roomy && filterButton}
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
            named
          />
          <Toggles
            group="ammo"
            label="Ammo"
            values={Object.keys(ammoIcons)}
            filters={filters}
            pick={toggle}
            face={icon(ammoIcons)}
            named
          />
        </div>
      )}
    </>
  );
  const moreFilters = (
    <div className="more-filters">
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
          onChange={(e) => show({ ...filters, perks: e.target.value }, true)}
        />
      </label>
      <p className="quiet" id="roll-help">
        {asked.length > 4 ? (
          <span className="negative">Only the first four perks are used.</span>
        ) : (
          "Up to four, split by commas. They must fit on one roll."
        )}
      </p>
    </div>
  );
  const drawn: number[] = [];
  for (let i = seen[0]; i < Math.min(seen[1], length); i++) drawn.push(i);
  // The row in use and the one with the focus stay, in their place.
  const keep = held ? rows.findIndex((r) => r?.hash === held) : -1;
  for (const i of [at, keep]) if (rows[i] && !drawn.includes(i)) drawn.push(i);
  drawn.sort((a, b) => a - b);
  return (
    <section
      className="database"
      aria-label="Database"
      ref={root}
      data-everything={everything || undefined}
    >
      <GlyphFilter />
      <div className="browser">
        <div className="browser-head">
          <div className="browser-title">
            <h1>Database</h1>
            <span role="status">
              {result && !(failed && stale)
                ? result.count.toLocaleString("en") +
                  (result.count === 1 ? " item" : " items") +
                  " in the catalog"
                : ""}
            </span>
          </div>
          <div
            className="finder-bar"
            ref={bar}
            onKeyDown={(e) => {
              if (e.key === "Escape" && folded && e.target !== finder.current)
                shut();
            }}
          >
            <div className="finder-row">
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
                  onChange={(e) =>
                    show({ ...filters, text: e.target.value }, true)
                  }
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
              {!roomy && filterButton}
            </div>
            {folded && (
              <div
                className="filter-sheet"
                id="more-filters"
                role="group"
                aria-label="Filters"
              >
                {quick}
                {moreFilters}
                <div className="sheet-foot">
                  {filtering > 0 && (
                    <button className="text-link" onClick={clear}>
                      Clear filters
                    </button>
                  )}
                  <button className="primary" onClick={shut}>
                    Show results
                  </button>
                </div>
              </div>
            )}
          </div>
          {/* On a phone the open filters lie over these. */}
          <div className="quick-filters" inert={folded}>
            {quick}
          </div>
          {roomy && showMore && <div id="more-filters">{moreFilters}</div>}
          {filtering > 0 && (
            <div
              className="active-filters"
              role="group"
              aria-label="Active filters"
            >
              <span>
                {filtering + (filtering > 1 ? " filters" : " filter")}
              </span>
              {chips.map(([group, label]) => {
                const value = kinds[filters[group]] ?? filters[group];
                return (
                  <button
                    className="filter-chip"
                    key={group}
                    aria-label={"Remove " + label + ": " + value}
                    onClick={(e) => {
                      gone(e);
                      toggle(group, filters[group]);
                    }}
                  >
                    {value} <X size={12} aria-hidden="true" />
                  </button>
                );
              })}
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
            <button
              className="ghost"
              onClick={(e) => {
                gone(e);
                show({ ...noFilters });
              }}
            >
              Clear search and filters
            </button>
          </div>
        ) : (
          <ul
            className="entries"
            role="list"
            tabIndex={-1}
            aria-label="Items"
            aria-busy={stale || (!result?.done && !failed)}
            ref={list}
            data-stale={(stale && !!result) || undefined}
            style={{ "--rows": result ? length : 14 } as CSSProperties}
            onKeyDown={travel}
            onWheel={() => {
              byKey.current = false;
            }}
            onPointerMove={(e) => {
              if (e.pointerType === "touch") return;
              mouse.current = [e.clientX, e.clientY];
              if (!byKey.current || (!e.movementX && !e.movementY)) return;
              // The mouse takes over from the keys on the row it is on.
              byKey.current = false;
              const row = rowOf(e.target);
              if (row) pick(+row.dataset.hash!);
            }}
            onPointerLeave={() => {
              mouse.current = undefined;
            }}
            onPointerOver={(e) => {
              const row = !byKey.current && rowOf(e.target);
              if (e.pointerType === "touch") return;
              mouse.current = [e.clientX, e.clientY];
              if (row && !rolling.current) pick(+row.dataset.hash!);
            }}
            onFocus={(e) => {
              const row = rowOf(e.target);
              if (!row) return;
              pick(+row.dataset.hash!);
              hold(+row.dataset.hash!);
            }}
            onBlur={() => hold(undefined)}
            onClick={(e) => {
              const row = rowOf(e.target);
              if (row) open(+row.dataset.hash!);
            }}
          >
            {result
              ? drawn.map((i) => {
                  const row = rows[i];
                  const mine = row && copies.get(row.hash);
                  return row ? (
                    <Entry
                      key={row.hash}
                      row={row}
                      at={i}
                      first={page * size}
                      count={result.count}
                      active={row === active}
                      owned={mine ? countText(mine, complete) : ""}
                      places={mine?.places.join(", ")}
                      twin={
                        row.name === rows[i - 1]?.name ||
                        row.name === rows[i + 1]?.name
                      }
                    />
                  ) : (
                    <Ghost key={"row " + i} at={i} />
                  );
                })
              : Array.from({ length: 14 }, (_, i) => <Ghost key={i} at={i} />)}
          </ul>
        )}
        {short && (
          <div className="entries-rest">
            <span role="alert">
              {everything
                ? "Couldn’t load these items."
                : "Couldn’t load the rest of this page."}
            </span>
            <button
              className="ghost"
              onClick={() => {
                if (everything) {
                  // Stay here, and take the focus to a row in view once it is.
                  goal.current = Math.min(
                    seen[0] + SPARE + STEP,
                    rows.length - 1,
                  );
                  list.current?.focus({ preventScroll: true });
                } else focusRow(rows.length - 1);
                retry();
              }}
            >
              Retry
            </button>
          </div>
        )}
        <div className="browser-foot">
          {everything ? (
            <span className="quiet">
              {result && result.count > 1
                ? "All " + result.count.toLocaleString("en") + " on one page"
                : ""}
            </span>
          ) : (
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
          )}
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
                {n === ALL ? "All items" : n + " per page"}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {roomy && active ? (
        <Stage
          row={active}
          owned={
            copies.has(active.hash)
              ? ownedText(copies.get(active.hash), complete)
              : ""
          }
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
            topBar: (
              <>
                {topBar(close)}
                <PageKind
                  detail={data}
                  theoretical={theoretical}
                  match={
                    theoretical && copyHas(items, data.item.itemHash, picks)
                  }
                  owned={copies}
                  complete={complete}
                  open={open}
                />
                {data.item.kind === "weapon" && (
                  <PageRoll item={data.item} mods={picks} />
                )}
              </>
            ),
            open,
            from,
            // PageKind lists them, with their marks and sources.
            versions: [],
            source: sourceNote(data),
            roll,
            owned,
            onRoll: (mods) => {
              make(mods);
              history.replaceState(
                { ...history.state },
                "",
                rollLink(data.item.itemHash!, mods, data.version),
              );
            },
          }}
        />
      )}
    </section>
  );
}
