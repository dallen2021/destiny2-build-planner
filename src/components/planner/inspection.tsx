import { useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Link2,
  Pin,
  RotateCcw,
  Tags,
  Undo2,
  X,
} from "lucide-react";
import { ITEM_TAGS, type ItemTag } from "@/lib/destiny/tags";
import { game, itemStates } from "@/lib/planner/gear";
import {
  bonuses,
  selectedOption,
  totals,
  type Draft,
  type Item,
  type Mod,
} from "@/lib/planner/model";
import { GameImage, Icon, Select, useDialog } from "./parts";
import { Comparison, ItemStats } from "./item-stats";
import { SocketBoard } from "./socket-board";
import type { Summary } from "@/lib/planner/catalog";

type Props = {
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
      <GameImage path={item.icon} />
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
          <div className="line-title">
            <h3>Armor energy</h3>
            <span>
              {energy.capacity - free} / {energy.capacity} used · {free} free
            </span>
          </div>
          <div>
            {Array.from({ length: energy.capacity }, (_, i) => (
              <i key={i} className={i < energy.capacity - free ? "paid" : ""} />
            ))}
          </div>
        </div>
      )}
      <ItemStats item={item} mods={mods} totals={totalsAfter} />
      {set && (
        <section>
          <div className="line-title">
            <h3>{set.name}</h3>
            <span>
              {count(current)} → {count(replacement)} pieces
            </span>
          </div>
          {set.perks.map((p) => (
            <div className="set-effect" key={p.requiredCount}>
              <GameImage path={p.icon} />
              <p>
                <strong>
                  {p.requiredCount} · {p.name}{" "}
                  {count(replacement) >= p.requiredCount ? " · Active" : ""}
                </strong>
                <br />
                {p.description}
              </p>
            </div>
          ))}
        </section>
      )}
      {data?.archetype && (
        <p>
          {data.archetype.name} · {data.archetype.description}
        </p>
      )}
      {!inCatalog && (
        <details className="appearance-data" open={armor}>
          <summary>Appearance &amp; source</summary>
          {cosmetic.map((c, i) => (
            <span key={i}>
              <GameImage path={c?.icon} />
              {i ? "Shader" : "Ornament"} · {c?.name ?? "Unavailable"}
            </span>
          ))}
          {item.masterwork && (
            <span>
              <GameImage path={item.masterwork.icon} />
              {item.masterwork.name}
            </span>
          )}
          <small>
            {data?.source ?? "Drop source unavailable"} ·{" "}
            {item.baseArt === item.art || item.id.startsWith("sample-")
              ? "Base artwork"
              : "Definition artwork"}
          </small>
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
  catalog,
}: Props) {
  const dialog = useDialog();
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
    notify("");
  }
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
        if (showTags) tagPanel(false);
        else if (comparing) compare("");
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
              <button className="outline" onClick={() => invert(!flip)}>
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
              <div className="item-identity">
                <div className="identity-stripe">
                  <Icon item={item} />
                  <div>
                    <div className="item-kind">
                      {[item.rarity, name, item.inspector?.ammoType]
                        .filter(Boolean)
                        .join("　/　")}
                    </div>
                    <h1>{item.name}</h1>
                  </div>
                </div>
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
                  {item.power != null && <strong>{item.power} Power</strong>}
                  {catalog ? (
                    <span>#{item.itemHash}</span>
                  ) : (
                    <>
                      <span>{identify(item)}</span>
                      <span>{itemStates(item)}</span>
                    </>
                  )}
                  {inDraft && (
                    <span className="in-draft">
                      <Check size={14} /> In draft
                    </span>
                  )}
                </div>
                {item.flavor && <p className="flavor">{item.flavor}</p>}
              </div>
              <div className="socket-area">
                <SocketBoard item={item} mods={mods} change={change} />
                {catalog && (
                  <p className="quiet">
                    Manifest pool · class, version and drop restrictions may
                    apply. Enhanced variants require separate verification.{" "}
                    {game.version}
                  </p>
                )}
                {used?.length ? <p>Saved in {used.join(", ")}</p> : null}
              </div>
              <Details
                item={item}
                all={all}
                draft={draft}
                mods={mods}
                offset={offset}
              />
            </div>
          )}
        </div>
        <div className="inspect-foot">
          {showTags && (
            <div className="tag-tray" aria-label="Local tags">
              {ITEM_TAGS.map((tag) => (
                <button
                  className="outline"
                  key={tag}
                  aria-pressed={tags?.includes(tag)}
                  disabled={!toggle}
                  onClick={() => toggle?.(tag)}
                >
                  {tag}
                </button>
              ))}
              {!toggle && <span>Tag storage unavailable</span>}
            </div>
          )}
          {message && <span role="status">{message}</span>}
          {catalog ? (
            <>
              <button
                className="outline"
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
              {matching.length > 0 ? (
                <button
                  className="outline"
                  onClick={() => catalog.owned(matching[0])}
                >
                  Inspect match ({matching.length})
                </button>
              ) : (
                <span>No matching copies</span>
              )}
            </>
          ) : (
            <>
              <button
                className="outline"
                aria-expanded={showTags}
                onClick={() => tagPanel(!showTags)}
              >
                <Tags size={17} /> Tags{tags?.length ? " · " + tags.length : ""}
              </button>
              {!weapon && (
                <>
                  <button
                    className="outline"
                    disabled={!!issue && !pinned}
                    onClick={pin}
                  >
                    <Pin size={15} />
                    {pinned ? "Unpin" : "Pin"}
                  </button>
                  <button className="outline" onClick={exclude}>
                    {draft.excluded.includes(item.id) ? "Include" : "Exclude"}
                  </button>
                </>
              )}
            </>
          )}
          <span className="spacer" />
          {mods.length > 0 || undo.length > 0 ? (
            <>
              <button
                className="square subtle"
                disabled={!undo.length}
                title="Undo choice"
                aria-label="Undo choice"
                onClick={() => change(undo[undo.length - 1], true)}
              >
                <Undo2 size={17} />
              </button>
              <button
                className="outline"
                disabled={!mods.length}
                onClick={() => change([])}
              >
                <RotateCcw size={15} /> Reset roll
              </button>
            </>
          ) : null}
          {catalog ? (
            <span className="quiet">Estimated · static effects only</span>
          ) : (
            <>
              {!weapon && !issue && (
                <button className="outline" onClick={tryPiece}>
                  Try this piece
                </button>
              )}
              {issue ? (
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
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
