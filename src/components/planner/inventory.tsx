import { useState } from "react";
import {
  Archive,
  Check,
  ChevronsRight,
  LockKeyhole,
  Pin,
  PinOff,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ITEM_TAGS, type ItemTag, type ItemTagMap } from "@/lib/destiny/tags";
import { evaluateVaultItems } from "@/lib/destiny/vault-clean";
import {
  SLOTS,
  WEAPONS,
  STATS,
  modLabel,
  selectedOption,
  setName,
  values,
  type Draft,
  type Item,
} from "@/lib/planner/model";
import { Icon, Select, StatIcon } from "./parts";

export const slots = [...SLOTS, ...WEAPONS];
const labels = [
  "Helmet",
  "Gauntlets",
  "Chest",
  "Legs",
  "Class item",
  "Kinetic",
  "Energy",
  "Power",
];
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
  vault = false,
  fullscreen = false,
}: {
  items: Item[];
  selected: Item[];
  slot: string;
  choose: (s: string) => void;
  inspect: (item: Item) => void;
  peek: (item?: Item) => void;
  tags: ItemTagMap;
  draft: Draft;
  used: Set<string>;
  vault?: boolean;
  fullscreen?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState("default");
  const [expanded, expand] = useState(false);
  const equipped = new Set(selected.map((i) => i.id));
  const recs = new Map(
    (vault ? evaluateVaultItems(items, tags) : []).map((r) => [r.itemId, r]),
  );
  const status = (item: Item) =>
    used.has(item.id) || equipped.has(item.id)
      ? "save"
      : recs.get(item.id)?.action;
  const filtered = items.filter(
    (i) =>
      (!slot || i.slotName === slot) &&
      (!vault || i.location === "vault") &&
      (!filter ||
        (filter === "Used"
          ? used.has(i.id)
          : filter === "Pinned"
            ? draft.pins.includes(i.id)
            : filter === "Excluded"
              ? draft.excluded.includes(i.id)
              : [
                  i.rarity,
                  i.location,
                  status(i),
                  ...(tags[i.id] ?? []),
                ].includes(filter))) &&
      [
        i.name,
        i.slotName,
        setName(i),
        i.damageType.name,
        ...(tags[i.id] ?? []),
        ...i.sockets.flatMap((s) => [
          s.name,
          ...s.reusablePlugs.map((p) => p.name),
        ]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  filtered.sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : sort === "total"
        ? b.statTotal - a.statTotal
        : sort === "tier"
          ? (b.gearTier ?? 0) - (a.gearTier ?? 0)
          : Number(equipped.has(b.id)) - Number(equipped.has(a.id)) ||
            Number(b.rarity === "Exotic") - Number(a.rarity === "Exotic") ||
            (b.gearTier ?? 0) - (a.gearTier ?? 0),
  );
  const shown = expanded ? filtered : filtered.slice(0, fullscreen ? 60 : 10);
  return (
    <section
      className="inventory"
      aria-label={vault ? "Vault Clean" : "Available gear"}
    >
      <div className="inv-heading">
        <h2>
          {vault ? "Vault Clean" : fullscreen ? "Inventory" : "Gear inventory"}{" "}
          <span>{filtered.length}</span>
        </h2>
        <div className="filters">
          <label className="finder">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search gear, perks…"
              aria-label="Search gear and perks"
            />
          </label>
          <Select
            label="Filter gear"
            value={filter}
            onChange={setFilter}
            icon={<SlidersHorizontal size={15} />}
          >
            <option value="">Filter</option>
            {vault ? (
              <>
                <option value="save">Protected / keep</option>
                <option value="review">Review</option>
                <option value="delete-candidate">Check manually</option>
              </>
            ) : (
              <>
                <option value="vault">Vault</option>
                <option value="equipped">Equipped</option>
                <option value="carried">Carried</option>
                <option value="Pinned">Pinned</option>
                <option value="Excluded">Excluded</option>
              </>
            )}
            <option value="Exotic">Exotic</option>
            <option value="Legendary">Legendary</option>
            <option value="Used">Used in a build</option>
            {ITEM_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                Tag · {tag}
              </option>
            ))}
          </Select>
          <Select label="Sort gear" value={sort} onChange={setSort}>
            <option value="default">Recommended</option>
            <option value="name">Name</option>
            <option value="total">Stat total</option>
            <option value="tier">Tier</option>
          </Select>
        </div>
      </div>
      {vault && (
        <p className="muted">
          Advisory only. Equipped, locked and saved items stay protected, as do
          Peak, Keep and Build tags. Review suggestions in-game.
        </p>
      )}
      <div className="slot-tabs">
        {["", ...slots].map((s, i) => (
          <button
            aria-pressed={slot === s}
            key={s}
            onClick={() => {
              choose(s);
              expand(false);
            }}
          >
            {i ? labels[i - 1] : "All gear"}
          </button>
        ))}
      </div>
      <div className="inventory-grid">
        {shown.map((item) => {
          const active = equipped.has(item.id);
          const rec = recs.get(item.id);
          return (
            <button
              className={"candidate" + (active ? " current" : "")}
              key={item.id}
              onClick={() => inspect(item)}
              onMouseEnter={() => peek(item)}
              onMouseLeave={() => peek()}
              onFocus={() => peek(item)}
              onBlur={() => peek()}
              title={item.name + " · " + item.location}
            >
              <Icon item={item} />
              <span className="candidate-body">
                <b className={item.rarity === "Exotic" ? "gold" : ""}>
                  {item.name}
                </b>
                <small>
                  {item.rarity} ·{" "}
                  {item.kind === "armor"
                    ? item.statTotal + " stats"
                    : (item.damageType.name ?? item.slotName)}
                </small>
                <small className={active ? "positive" : ""}>
                  {active ? (
                    <>
                      <Check size={12} /> In build
                    </>
                  ) : (
                    <>
                      <Archive size={12} />
                      {item.location}
                    </>
                  )}
                  {item.state.locked && <LockKeyhole size={11} />}
                  {draft.pins.includes(item.id) && <Pin size={12} />}
                  {draft.excluded.includes(item.id) && " · Excluded"}
                  {(tags[item.id] ?? []).length > 0 &&
                    " · " + tags[item.id].join(", ")}
                </small>
              </span>
              {vault && (
                <span className="advice">
                  {used.has(item.id) || active
                    ? "Protected by build"
                    : rec?.reasons[0]}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!shown.length && (
        <div className="blank">
          No matching gear.{" "}
          <button
            className="text-link"
            onClick={() => {
              setFilter("");
              setQuery("");
              choose("");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {filtered.length > shown.length && (
        <button className="outline show-more" onClick={() => expand(true)}>
          Show all {filtered.length} items
        </button>
      )}
    </section>
  );
}

export function Inspector({
  item,
  current,
  issue,
  tags,
  toggle,
  draft,
  swap,
  pin,
  exclude,
  tryPiece,
  used,
  all,
}: {
  item: Item;
  current?: Item;
  issue: string | null;
  tags: ItemTag[];
  toggle: (tag: ItemTag) => void;
  draft: Draft;
  swap: () => void;
  pin: () => void;
  exclude: () => void;
  tryPiece: () => void;
  used: string[];
  all: Item[];
}) {
  const isArmor = item.kind === "armor";
  const selected = current?.id === item.id;
  const [compareId, compare] = useState(selected ? "" : (current?.id ?? ""));
  const other = all.find((i) => i.id === compareId);
  const pinned = draft.pins.includes(item.id);
  const banned = draft.excluded.includes(item.id);
  const set = item.inspector?.setBonus;
  const option = selectedOption(item, draft.mods[item.id]);
  const currentStats = other
    ? (selectedOption(other, draft.mods[other.id])?.stats ?? values(other))
    : [];
  const sameSlot = all.filter(
    (i) => i.slotName === item.slotName && i.id !== item.id,
  );
  const stats = isArmor
    ? STATS.map((name, i) => ({
        name,
        value: option?.stats[i] ?? values(item)[i],
      }))
    : item.stats;
  return (
    <>
      <div className="item-title">
        <Icon item={item} />
        <div>
          <h3>{item.name}</h3>
          <small>
            {item.rarity} · {item.slotName} · {item.location}
            {item.gearTier ? " · Tier " + item.gearTier : ""}
          </small>
          {used.length > 0 && <small>Saved in {used.join(", ")}</small>}
        </div>
      </div>
      <div className="buttons left">
        {!selected && (
          <button className="primary" disabled={!!issue} onClick={swap}>
            Use in draft
          </button>
        )}
        {isArmor && (
          <>
            <button className="outline" onClick={tryPiece}>
              <ChevronsRight size={15} />
              Try this piece
            </button>
            <button
              className="outline"
              disabled={!pinned && !!issue}
              onClick={pin}
            >
              {pinned ? <PinOff size={14} /> : <Pin size={14} />}
              {pinned ? "Unpin" : "Pin"}
            </button>
            <button className="subtle" onClick={exclude}>
              {banned ? "Include" : "Exclude"}
            </button>
          </>
        )}
        {selected && !isArmor && <span className="positive">In draft</span>}
      </div>
      {issue && !selected && <p className="gold">{issue}</p>}
      {isArmor && (
        <p className="muted">
          Try this piece searches for the strongest sets with and without this
          copy. Pins and exclusions still apply.
        </p>
      )}
      {sameSlot.length > 0 && (
        <div className="pref-row">
          <span>Compare to</span>
          <Select label="Comparison gear" value={compareId} onChange={compare}>
            <option value="">None</option>
            {sameSlot.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {i.location} · {i.id.slice(-4)}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div className="inspect-stats">
        {stats.map((s, i) => {
          const prev = isArmor
            ? currentStats[i]
            : other?.stats.find((v) => v.name === s.name)?.value;
          return (
            <div key={s.name + i}>
              {isArmor && <StatIcon index={i} />}
              {s.name}
              <strong>{s.value}</strong>
              {prev != null && (
                <span
                  className={
                    s.value > prev
                      ? "positive"
                      : s.value === prev
                        ? "muted"
                        : "negative"
                  }
                >
                  {s.value > prev ? "+" : ""}
                  {s.value - prev}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {item.inspector?.shader && <p>Shader · {item.inspector.shader.name}</p>}
      {item.inspector?.ornament && (
        <p>Ornament · {item.inspector.ornament.name}</p>
      )}
      {item.inspector?.archetype && (
        <p>
          {item.inspector.archetype.name} ·{" "}
          {item.inspector.archetype.primaryStat} /{" "}
          {item.inspector.archetype.secondaryStat}
        </p>
      )}
      {option?.free != null && (
        <p>
          {option.free} / {item.inspector?.energy?.capacity} energy free
        </p>
      )}
      {set && (
        <details>
          <summary>{set.name} set bonuses</summary>
          {set.perks.map((p) => (
            <p key={p.requiredCount}>
              {p.requiredCount} pieces · {p.name} — {p.description}
            </p>
          ))}
        </details>
      )}
      {[item, ...(other ? [other] : [])].map((it) => (
        <details key={it.id} open={!isArmor}>
          <summary>
            {it.name} ·{" "}
            {isArmor ? "Mods and appearance" : "Perks and alternatives"}
          </summary>
          {it.sockets
            .filter((s) => s.isVisible)
            .map((s) => {
              const change = draft.mods[it.id]?.find(
                (m) => m.index === s.index,
              );
              const choices = s.reusablePlugs
                .filter(
                  (p) =>
                    p.plugHash !== s.plugHash &&
                    p.isEnabled &&
                    (isArmor ? p.canInsert : true),
                )
                .map((p) => p.name);
              return (
                <div
                  key={s.index}
                  className="plug-line"
                  title={s.description ?? ""}
                >
                  <strong>{change ? modLabel(it, change) : s.name}</strong>
                  {choices.length > 0 && (
                    <small>Alternatives · {choices.join(", ")}</small>
                  )}
                </div>
              );
            })}
        </details>
      ))}
      <h4>Personal tags</h4>
      <div className="tags">
        {ITEM_TAGS.map((t) => (
          <button
            key={t}
            aria-pressed={tags.includes(t)}
            onClick={() => toggle(t)}
          >
            {t}
            {tags.includes(t) && <X size={12} />}
          </button>
        ))}
      </div>
    </>
  );
}
