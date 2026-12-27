import { useState, useMemo, type KeyboardEvent } from "react";
import {
  ArrowLeftRight,
  LayoutGrid,
  List,
  Search,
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
import { itemStates, selectedRoll } from "@/lib/planner/gear";
import { GameImage, Icon, Select } from "./parts";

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
  const filtered = items.filter((i) => {
    if (slot && i.slotName !== slot) return false;
    const facets = [
      i.rarity,
      i.location,
      reports.get(i.id)?.group,
      ...(tags[i.id] ?? []),
      used.has(i.id) && "Used",
      draft.pins.includes(i.id) && "Pinned",
      draft.excluded.includes(i.id) && "Excluded",
      i.state.masterworked && "Masterwork",
      i.state.locked && "Locked",
      ids.has(i.id) && "Draft",
      (copies.get(i.itemHash)?.length ?? 0) > 1 && "Duplicates",
      i.damageType.name,
    ];
    if (!filters.every((f) => facets.includes(f))) return false;
    if (!query.trim()) return true;
    const text = [
      i.name,
      i.slotName,
      i.family,
      i.className,
      i.itemHash,
      setName(i),
      identify(i),
      ...facets,
      ...i.sockets.flatMap((s) => [
        s.name,
        ...(!active ? s.reusablePlugs.map((p) => p.name) : []),
      ]),
    ]
      .join(" ")
      .toLowerCase();
    return query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((q) => text.includes(q));
  });
  filtered.sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : sort === "total"
        ? b.statTotal - a.statTotal
        : sort === "tier"
          ? (b.gearTier ?? 0) - (a.gearTier ?? 0)
          : sort === "power"
            ? (b.power ?? 0) - (a.power ?? 0)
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
    const order = vault ? ["Review", "Verify", "Keep", "Protected"] : slots;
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
  function move(e: KeyboardEvent<HTMLElement>) {
    if (e.key === "Escape") {
      peek();
      showTip("");
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    const tiles = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>(".open-gear"),
    );
    const index = tiles.indexOf(e.target as HTMLButtonElement);
    if (index < 0) return;
    const cols = tiles.findIndex((el) => el.offsetTop !== tiles[0].offsetTop);
    const shift =
      e.key === "ArrowDown" || e.key === "ArrowUp" ? Math.max(1, cols) : 1;
    e.preventDefault();
    tiles[
      index + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -shift : shift)
    ]?.focus();
  }
  const picking = pairing || chosen.length > 0;
  function tile(i: Item) {
    const report = reports.get(i.id);
    const dupes = copies.get(i.itemHash) ?? [];
    const pos = pair.indexOf(i.id);
    const app = [
      ids.has(i.id) && "In draft",
      draft.pins.includes(i.id) && "Pinned",
      draft.excluded.includes(i.id) && "Excluded",
      used.has(i.id) && "Saved",
      ...(tags[i.id] ?? []),
    ]
      .filter(Boolean)
      .join(" · ");
    const label = [i.name, identify(i), itemStates(i), app, report?.group]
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
        className={
          "gear-cell" +
          (ids.has(i.id) ? " drafted" : "") +
          (pos >= 0 ? " paired-gear" : "")
        }
      >
        <button
          className="open-gear"
          aria-label={label}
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
          onFocus={() => {
            peek(i);
            showTip(i.id);
          }}
          onBlur={() => {
            peek();
            showTip("");
          }}
        >
          <Icon item={i} />
          <span className="cell-info">
            <strong>{i.name}</strong>
            <small>
              {identify(i)}
              {i.kind === "armor" ? " · " + i.statTotal + " total" : ""}
            </small>
            {list && (
              <small>
                {itemStates(i)}
                {app ? " · " + app : ""}
              </small>
            )}
          </span>
          {list && (
            <span className="cell-sockets">
              {roll.map((p) => (
                <GameImage key={p.index} path={p.icon} alt={p.name} />
              ))}
            </span>
          )}
          {report && (
            <span className="reasons">{report.reasons.join(" · ")}</span>
          )}
        </button>
        {tip === i.id && !list && (
          <span className="tile-tip" role="tooltip">
            <strong>{i.name}</strong>
            {identify(i)} · {itemStates(i)}
            {app ? " · " + app : ""}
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
        {vault && !picking && dupes.length > 1 && (
          <button
            className="outline"
            onClick={() => inspect(i, dupes.find((d) => d !== i)?.id)}
          >
            Compare copies
          </button>
        )}
      </article>
    );
  }
  return (
    <section
      className={
        "inventory arsenal" +
        (fullscreen ? " full" : " tray") +
        (list ? " as-list" : "") +
        (picking ? " picking" : "")
      }
      aria-label={vault ? "Vault Clean" : "Available gear"}
    >
      {vault && (
        <div className="vault-summary" role="status">
          <p>Advisory only · Nothing will be dismantled or moved.</p>
          {incomplete && (
            <p>
              Some protections are unavailable. Review suggestions are paused.
            </p>
          )}
          {["Review", "Verify", "Keep", "Protected"].map((g) => (
            <button
              key={g}
              onClick={() => filter(g)}
              aria-pressed={filters.includes(g)}
            >
              {g}{" "}
              <strong>
                {
                  Array.from(reports.values()).filter((r) => r.group === g)
                    .length
                }
              </strong>
            </button>
          ))}
        </div>
      )}
      <div className="browser-tools">
        <div className="search-row">
          <h2>
            {fullscreen ? "Gear" : slot || "All gear"}{" "}
            <span aria-live="polite">{filtered.length}</span>
          </h2>
          <label className="finder">
            <Search size={17} />
            <input
              aria-label="Search gear and perks"
              placeholder="Search gear, perks, sets…"
              type="search"
              value={query}
              onChange={(e) => update({ query: e.target.value })}
            />
          </label>
          <Select
            label="Filter gear"
            value=""
            onChange={filter}
            icon={<SlidersHorizontal size={15} />}
          >
            <option value="">Filter</option>
            {[
              ...(vault ? ["Review", "Verify", "Keep", "Protected"] : []),
              "vault",
              "equipped",
              "carried",
              "Draft",
              "Duplicates",
              "Masterwork",
              "Locked",
              "Pinned",
              "Excluded",
              "Exotic",
              "Legendary",
              "Used",
              "Arc",
              "Solar",
              "Void",
              "Stasis",
              "Strand",
              "Kinetic",
              ...ITEM_TAGS,
            ].map((f) => (
              <option key={f} value={f}>
                {ITEM_TAGS.some((t) => t === f) ? "Tag · " : ""}
                {f === "Used"
                  ? "Used in a build"
                  : f[0].toUpperCase() + f.slice(1)}
              </option>
            ))}
          </Select>
          <Select
            label="Sort gear"
            value={sort}
            onChange={(sort) => update({ sort })}
          >
            {["Recommended", "Name", "Stat total", "Tier", "Power"].map(
              (s, i) => (
                <option
                  key={s}
                  value={["default", "name", "total", "tier", "power"][i]}
                >
                  {s}
                </option>
              ),
            )}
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
              className="square subtle"
              onClick={() => update({ list: !list })}
              aria-label={list ? "Grid view" : "List view"}
            >
              {list ? <LayoutGrid size={18} /> : <List size={18} />}
            </button>
          )}
          <button
            className="outline"
            aria-pressed={picking}
            onClick={() => {
              start(!picking);
              update({ pair: [] });
            }}
          >
            <ArrowLeftRight size={16} />
            {picking ? "Cancel" : "Compare gear"}
          </button>
        </div>
        <div className="slot-list">
          <button aria-pressed={!slot} onClick={() => choose("")}>
            All
          </button>
          {slots.map((s) => {
            const example =
              selected.find((i) => i.slotName === s) ??
              items.find((i) => i.slotName === s);
            return (
              <button
                key={s}
                aria-pressed={slot === s}
                onClick={() => choose(slot === s ? "" : s)}
              >
                <GameImage path={example?.icon} />
                {s.replace(" Weapons", "")}
              </button>
            );
          })}
        </div>
        {(query || filters.length > 0 || active) && (
          <div className="chips">
            <label>
              <input
                type="checkbox"
                checked={active}
                onChange={() => update({ active: !active })}
              />{" "}
              Installed perks only
            </label>
            {filters.map((f) => (
              <button key={f} onClick={() => filter(f)}>
                {f}
                <X size={14} />
              </button>
            ))}
            <button className="text-link" onClick={clear}>
              Clear filters
            </button>
          </div>
        )}
      </div>
      {picking && (
        <div className="pair-rail">
          {chosen.length
            ? chosen.map((i, k) => (
                <button
                  key={i.id}
                  onClick={() =>
                    update({ pair: pair.filter((id) => id !== i.id) })
                  }
                >
                  {k ? "B" : "A"} · {i.name} · {identify(i)} <X size={14} />
                </button>
              ))
            : "Choose two items in the same slot using +."}
          {chosen.length === 2 && (
            <button
              className="primary"
              onClick={() => inspect(chosen[0], chosen[1].id)}
            >
              Compare A/B
            </button>
          )}
        </div>
      )}
      {!shown.length && (
        <div className="blank">
          No gear matches your search.{" "}
          <button className="text-link" onClick={clear}>
            Clear filters
          </button>
          <button className="outline" onClick={() => find(query)}>
            Search Armory
          </button>
        </div>
      )}
      {headings.map((h) => (
        <section key={h} className="slot-section">
          {h && (
            <h3>
              {h} <small>{shown.filter((i) => section(i) === h).length}</small>
            </h3>
          )}
          <div className="gear-matrix" onKeyDown={move}>
            {shown.filter((i) => section(i) === h).map(tile)}
          </div>
        </section>
      ))}
      {shown.length < filtered.length && (
        <button
          className="outline more-gear"
          onClick={() => update({ limit: browse.limit + 60 })}
        >
          Show more · {shown.length} / {filtered.length}
        </button>
      )}
    </section>
  );
}
