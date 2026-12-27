import { useState, useRef } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Check,
  ImageOff,
  Link2,
  Pin,
  RotateCcw,
  Sparkles,
  Tags,
  Undo2,
  X,
} from "lucide-react";
import { ITEM_TAGS, type ItemTag } from "@/lib/destiny/tags";
import { game } from "@/lib/planner/gear";
import {
  bonuses,
  selectedOption,
  totals,
  type Draft,
  type Item,
  type Mod,
} from "@/lib/planner/model";
import { GameImage, Icon, Select, statesBeyond, useDialog } from "./parts";
import { Comparison, ItemStats } from "./item-stats";
import { useSocketBoard } from "./socket-board";
import type { Summary } from "@/lib/planner/catalog";

type Props = {
  // Says whether the socket choices shown differ from the draft.
  onPreview?: (pending: boolean) => void;
  item: Item;
  all: Item[];
  draft: Draft;
  close: () => void;
  identify: (i: Item) => string;
  current?: Item;
  compareId?: string;
  issue?: string | null;
  offset?: number[];
  used?: string[];
  tags?: ItemTag[];
  toggle?: (t: ItemTag) => void;
  swap?: (mods: Mod[]) => void;
  pin?: () => void;
  exclude?: () => void;
  tryPiece?: () => void;
  catalog?: {
    roll: Mod[];
    versions: Summary[];
    open: (hash: number) => void;
    onRoll: (mods: Mod[]) => void;
    owned: (item: Item) => void;
  };
};
function Art({ item }: { item: Item }) {
  const missing = (
    <div className="no-art">
      <GameImage path={item.icon} fallback={<ImageOff size={28} />} />
      <span>Large image unavailable</span>
    </div>
  );
  const base =
    item.baseArt && item.art !== item.baseArt ? (
      <GameImage
        className="detail-art"
        path={item.baseArt}
        fallback={missing}
      />
    ) : (
      missing
    );
  return (
    <div className="art-frame">
      <GameImage
        className="detail-art"
        path={item.art}
        alt={item.name}
        fallback={base}
      />
    </div>
  );
}
function Details({
  item,
  all,
  draft,
  mods,
  offset,
}: {
  item: Item;
  all: Item[];
  draft: Draft;
  mods: Mod[];
  offset: number[];
}) {
  const data = item.inspector;
  const armor = item.kind === "armor";
  const set = data?.setBonus;
  const current = all.filter((i) => draft.selected[i.slotName] === i.id);
  const replacement = [
    ...current.filter((i) => i.slotName !== item.slotName),
    item,
  ];
  const count = (items: Item[]) =>
    bonuses(items).find((b) => b.name === set?.name)?.count ?? 0;
  const cosmetic = [data?.ornament ?? item.ornament, data?.shader];
  const free = selectedOption(item, mods)?.free;
  const energy = data?.energy;
  const inCatalog = item.location === "catalog";
  const totalsAfter =
    armor && !inCatalog && offset.length
      ? totals(
          replacement,
          { ...draft, mods: { ...draft.mods, [item.id]: mods } },
          offset,
        )
      : undefined;
  return (
    <section className="item-reading">
      {armor && energy && free != null && (
        <div className="energy">
          <div className="rule">
            <h3>Armor energy</h3>
            <span>
              {energy.capacity - free} of {energy.capacity} used · {free} free
            </span>
          </div>
          <div aria-hidden="true">
            {Array.from({ length: energy.capacity }, (_, i) => (
              <i key={i} className={i < energy.capacity - free ? "paid" : ""} />
            ))}
          </div>
        </div>
      )}
      <ItemStats item={item} mods={mods} totals={totalsAfter} />
      {set && (
        <section>
          <div className="rule">
            <h3>{set.name}</h3>
            <span>
              {count(current)} → {count(replacement)} pieces
            </span>
          </div>
          {set.perks.map((p) => {
            const on = count(replacement) >= p.requiredCount;
            return (
              <div
                className="set-effect"
                key={p.requiredCount}
                data-on={on || undefined}
              >
                <GameImage path={p.icon} />
                <p>
                  <strong>
                    {p.requiredCount} pieces · {p.name}
                    {on ? " · Active" : ""}
                  </strong>
                  {p.description}
                </p>
              </div>
            );
          })}
        </section>
      )}
      {data?.archetype && (
        <section>
          <div className="rule">
            <h3>Archetype</h3>
            <span>{data.archetype.name}</span>
          </div>
          <p className="quiet">{data.archetype.description}</p>
        </section>
      )}
      {!inCatalog && (
        <details className="fold">
          <summary>Appearance and source</summary>
          <ul className="looks" role="list">
            {cosmetic.map((c, i) => (
              <li key={i}>
                <GameImage path={c?.icon} />
                {i ? "Shader" : "Ornament"} · {c?.name ?? "Unavailable"}
              </li>
            ))}
            {item.masterwork && (
              <li>
                <GameImage path={item.masterwork.icon} />
                {item.masterwork.name}
              </li>
            )}
          </ul>
          <p className="quiet">
            {data?.source ?? "Drop source unavailable"} ·{" "}
            {item.baseArt === item.art || item.id.startsWith("sample-")
              ? "Base artwork"
              : "Definition artwork"}
          </p>
        </details>
      )}
    </section>
  );
}

export function Inspector({
  item,
  all,
  draft,
  close,
  current,
  issue,
  used,
  tags,
  toggle,
  swap,
  pin,
  exclude,
  tryPiece,
  identify,
  compareId,
  offset = [],
  onPreview,
  catalog,
}: Props) {
  const dialog = useDialog();
  const tagButton = useRef<HTMLButtonElement>(null);
  const [initial] = useState(catalog?.roll ?? draft.mods[item.id] ?? []);
  const [mods, setMods] = useState(initial);
  const [undo, record] = useState<Mod[][]>([]);
  const [against, compare] = useState(compareId ?? "");
  const [flip, invert] = useState(false);
  const [showTags, tagPanel] = useState(false);
  const [message, notify] = useState("");
  const comparing = all.find((i) => i.id === against);
  const matches = all
    .filter((i) => i.slotName === item.slotName && i.id !== item.id)
    .sort(
      (a, b) =>
        Number(b.itemHash === item.itemHash) -
        Number(a.itemHash === item.itemHash),
    );
  const inDraft = current?.id === item.id;
  const changed = JSON.stringify(initial) !== JSON.stringify(mods);
  const pinned = draft.pins.includes(item.id);
  const weapon = item.kind === "weapon";
  const name = item.family ?? item.slotName;
  function change(next: Mod[], back = false) {
    record(back ? undo.slice(0, -1) : [...undo.slice(-19), mods]);
    setMods(next);
    catalog?.onRoll(next);
    onPreview?.(JSON.stringify(initial) !== JSON.stringify(next));
    notify("");
  }
  const { board, effect } = useSocketBoard({ item, mods, change });
  const copies = all.filter((i) => i.itemHash === item.itemHash);
  const matching = copies.filter((i) =>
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
  return (
    <dialog
      ref={dialog}
      className={
        "item-screen" +
        (item.rarity === "Exotic" ? " gold-item" : "") +
        (comparing ? " paired" : "")
      }
      aria-label={"Inspect " + item.name}
      onCancel={(e) => {
        e.preventDefault();
        if (showTags) {
          tagPanel(false);
          tagButton.current?.focus();
        } else if (comparing) compare("");
        else close();
      }}
    >
      <div className="detail-page">
        <div className="inspect-top">
          <button
            className="back"
            aria-label="Close item details"
            onClick={close}
          >
            <ArrowLeft size={19} />
            <span>Back</span>
          </button>
          <div className="inspect-mode">
            {catalog
              ? "Armory · Catalog preview"
              : comparing
                ? "Compare gear"
                : item.id.startsWith("sample-")
                  ? "Sample gear"
                  : "Inventory"}
          </div>
          {catalog && !!catalog.versions.length && (
            <Select
              value={String(item.itemHash)}
              label="Item version"
              onChange={(v) => catalog.open(+v)}
            >
              {[item, ...catalog.versions].map((v) => {
                const h = "hash" in v ? v.hash : v.itemHash;
                return (
                  <option key={h} value={h}>
                    Version · {h}
                  </option>
                );
              })}
            </Select>
          )}
          {!catalog && matches.length > 0 && (
            <Select
              value={against}
              onChange={(id) => {
                compare(id);
                invert(false);
              }}
              label="Comparison gear"
              icon={<ArrowLeftRight size={16} />}
            >
              <option value="">Compare</option>
              {matches.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {identify(i)}
                </option>
              ))}
            </Select>
          )}
          {comparing && (
            <>
              <button className="ghost" onClick={() => invert(!flip)}>
                Swap A/B
              </button>
              <button
                className="square subtle"
                aria-label="End comparison"
                onClick={() => compare("")}
              >
                <X size={19} />
              </button>
            </>
          )}
        </div>
        <div className="detail-scroll" key={against}>
          {comparing ? (
            <Comparison
              a={item}
              b={comparing}
              mods={mods}
              draft={draft}
              identify={identify}
              flip={flip}
            />
          ) : (
            <div className="inspect-layout">
              <Art item={item} />
              <header className="item-identity">
                <Icon item={item} />
                <div>
                  <p className="item-kind">
                    {[item.rarity, name, item.inspector?.ammoType]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <h1>{item.name}</h1>
                  <div className="state-line">
                    {item.damageType.name && (
                      <span>
                        <GameImage
                          path={
                            item.damageType.icon ??
                            game.damage[item.damageType.name]?.icon
                          }
                        />
                        {item.damageType.name}
                      </span>
                    )}
                    {item.power != null && <b>{item.power} Power</b>}
                    {catalog ? (
                      <span>#{item.itemHash}</span>
                    ) : (
                      <>
                        <span>{identify(item)}</span>
                        {statesBeyond(item, identify(item)) && (
                          <span className="states">
                            {statesBeyond(item, identify(item))}
                          </span>
                        )}
                      </>
                    )}
                    {inDraft && (
                      <span className="in-draft">
                        <Check size={14} aria-hidden="true" /> In draft
                      </span>
                    )}
                  </div>
                  {item.flavor && <p className="flavor">{item.flavor}</p>}
                </div>
              </header>
              <div className="socket-area">
                {board}
                {catalog && (
                  <p className="quiet">
                    Choices come from the public manifest. They do not prove
                    that a roll can drop: class, version and activity rules may
                    apply. Enhanced variants need separate verification.{" "}
                    {game.version}
                  </p>
                )}
                {used?.length ? (
                  <p className="quiet">Saved in {used.join(", ")}</p>
                ) : null}
              </div>
              <div className="inspect-side">
                {effect}
                <Details
                  item={item}
                  all={all}
                  draft={draft}
                  mods={mods}
                  offset={offset}
                />
              </div>
            </div>
          )}
        </div>
        <div className="inspect-foot">
          {showTags && (
            <div className="tag-tray" role="group" aria-label="Local tags">
              {ITEM_TAGS.map((tag) => (
                <button
                  className="chip"
                  key={tag}
                  aria-pressed={!!tags?.includes(tag)}
                  disabled={!toggle}
                  onClick={() => toggle?.(tag)}
                >
                  {tag}
                </button>
              ))}
              <span className="quiet">
                {toggle
                  ? "Stored on this device only."
                  : "Tag storage unavailable"}
              </span>
            </div>
          )}
          <div className="foot-tools">
            {catalog ? (
              <button
                className="ghost"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(location.href);
                    notify("Roll link copied");
                  } catch {
                    notify("Copy the roll URL from your address bar");
                  }
                }}
              >
                <Link2 size={16} /> Share roll
              </button>
            ) : (
              <button
                ref={tagButton}
                className="ghost"
                aria-expanded={showTags}
                onClick={() => tagPanel(!showTags)}
              >
                <Tags size={16} /> Tags{tags?.length ? " · " + tags.length : ""}
              </button>
            )}
            {!catalog && !weapon && (
              <>
                <button
                  className="ghost"
                  disabled={!!issue && !pinned}
                  aria-pressed={pinned}
                  onClick={pin}
                >
                  <Pin size={16} />
                  {pinned ? "Unpin" : "Pin"}
                </button>
                <button
                  className="ghost"
                  aria-pressed={draft.excluded.includes(item.id)}
                  title="Leave this piece out of optimizer results"
                  onClick={exclude}
                >
                  <Ban size={16} />
                  {draft.excluded.includes(item.id) ? "Include" : "Exclude"}
                </button>
              </>
            )}
            <button
              className="ghost"
              aria-disabled={!undo.length}
              aria-label="Undo choice"
              onClick={() => undo.length && change(undo[undo.length - 1], true)}
            >
              <Undo2 size={16} /> Undo
            </button>
            <button
              className="ghost"
              aria-disabled={!mods.length}
              aria-label="Reset roll"
              onClick={() => mods.length && change([])}
            >
              <RotateCcw size={16} /> Reset
            </button>
            {!catalog && !weapon && !issue && (
              <button
                className="ghost"
                title="Optimize with and without this piece"
                aria-label="Try this piece"
                onClick={tryPiece}
              >
                <Sparkles size={16} /> Try
              </button>
            )}
          </div>
          <div className="foot-main">
            <span className="foot-note" role="status">
              {message}
            </span>
            {catalog ? (
              matching.length > 0 ? (
                <button
                  className="primary"
                  onClick={() => catalog.owned(matching[0])}
                >
                  Inspect your copy ({matching.length})
                </button>
              ) : (
                <span>You have no matching copy</span>
              )
            ) : issue ? (
              <span>{issue}</span>
            ) : inDraft && !changed ? (
              <button className="primary" onClick={close}>
                Done
              </button>
            ) : (
              <button
                className="primary"
                disabled={!selectedOption(item, mods)}
                onClick={() => swap?.(mods)}
              >
                {inDraft ? "Apply preview" : "Use in draft"}
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
