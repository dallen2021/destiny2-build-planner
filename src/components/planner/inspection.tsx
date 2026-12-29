import { Tier } from "./marks";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Check,
  ImageOff,
  Link2,
  Pin,
  RotateCcw,
  Tags,
  Undo2,
  X,
} from "lucide-react";
import { ITEM_TAGS, type ItemTag } from "@/lib/destiny/tags";
import {
  armorProjection,
  bonuses,
  selectedOption,
  SLOTS,
  totals,
  type armorBaseline,
  type Draft,
  type Item,
  type Mod,
} from "@/lib/planner/model";
import { GameImage, Icon, Select, statesBeyond, useDialog } from "./parts";
import {
  Comparison,
  energyOf,
  ItemStats,
  nameOwners,
  placeOf,
  StatSummary,
} from "./item-stats";
import { addPicks, overlay, sameMods, touched } from "./draft-changes";
import { StatReasons } from "./stat-check";
import { convertRoll, hasEnhanced, useSocketBoard } from "./socket-board";
import { champion, ChampionIcon, ElementIcon } from "./marks";
import { AmmoIcon, GlyphFilter, TypeIcon } from "./type-icon";
import { growPage, type Origin } from "./zoom";
import type { Summary } from "@/lib/planner/catalog";
import type { CharacterSummary } from "@/lib/destiny/inventory";

// Everything a button here can do to one copy.
type Actions = {
  issue: string | null;
  tags: ItemTag[];
  toggle?: (t: ItemTag) => void;
  // Takes the sockets that were touched, not the whole roll.
  swap: (picks: Mod[]) => void;
  pin: () => void;
  // Left out where the optimizer never sees the piece.
  exclude?: () => void;
  tryPiece: () => void;
};
type Props = {
  // Says whether the socket choices shown differ from the draft.
  onPreview?: (pending: boolean) => void;
  item: Item;
  all: Item[];
  draft: Draft;
  // The draft's gear that could be verified. Totals leave the rest out.
  gear: Item[];
  close: () => void;
  identify: (i: Item) => string;
  // Tells two Guardians of one class apart.
  characters?: CharacterSummary[];
  current?: Item;
  compareId?: string;
  // Socket choices already made in the inventory popup.
  start?: Mod[];
  // From the equipped gear. Left out in the catalog.
  baseline?: ReturnType<typeof armorBaseline>;
  used?: string[];
  // Left out in the catalog, where there is no copy to change.
  actions?: (item: Item) => Actions;
  catalog?: {
    topBar: ReactNode;
    source?: string;
    roll: Mod[];
    versions: Summary[];
    open: (hash: number) => void;
    onRoll: (mods: Mod[]) => void;
    owned: (item: Item) => void;
    // Where the page grows from.
    from?: Origin;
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
      {item.kind === "weapon" && item.ornament?.icon && (
        <GameImage
          path={item.ornament.icon}
          className="ornament-symbol"
          alt={item.ornament.name + " installed"}
        />
      )}
      <GameImage
        className="detail-art"
        path={item.art}
        alt={item.name}
        fallback={base}
      />
    </div>
  );
}
function Energy({ item, mods }: { item: Item; mods: Mod[] }) {
  const energy = energyOf(item, mods);
  if (!energy) return null;
  return (
    <div className="energy rise">
      <div className="rule">
        <h3>Armor energy</h3>
        <span>
          {energy.used} of {energy.capacity} used
          {energy.free != null && " · " + energy.free + " free"}
        </span>
      </div>
      <div aria-hidden="true">
        {Array.from({ length: energy.capacity }, (_, i) => (
          <i key={i} className={i < energy.used ? "paid" : ""} />
        ))}
      </div>
      {energy.note && <p className="quiet">{energy.note}</p>}
    </div>
  );
}
const replaced = (gear: Item[], item: Item) => [
  ...gear.filter((i) => i.slotName !== item.slotName),
  item,
];
function Traits({
  item,
  gear: current,
  joins,
}: {
  item: Item;
  gear: Item[];
  // Without a baseline this copy cannot join the draft.
  joins: boolean;
}) {
  const data = item.inspector;
  const set = data?.setBonus;
  const replacement = replaced(current, item);
  const count = (items: Item[]) =>
    bonuses(items).find((b) => b.name === set?.name)?.count ?? 0;
  const named = (plug?: { name: string; icon?: string | null } | null) =>
    plug && !/^Plug \d+$/.test(plug.name) ? plug : null;
  const cosmetic = [
    named(data?.ornament ?? item.ornament),
    named(data?.shader),
  ];
  const masterwork = named(item.masterwork);
  const frame =
    item.kind === "weapon" &&
    item.stats.some((s) => s.intrinsicBonus !== undefined)
      ? item.sockets.find((s) => s.isEnabled && s.category === "intrinsics")
      : undefined;
  const primary =
    frame && item.stats.find((s) => frame.investments?.[s.hash] === 10);
  return (
    <div className="item-traits rise">
      {set && (
        <section>
          <div className="rule">
            <h3>{set.name}</h3>
            {joins && (
              <span>
                {count(current)} → {count(replacement)} pieces
              </span>
            )}
          </div>
          {set.perks.map((p) => {
            const on = joins && count(replacement) >= p.requiredCount;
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
      {item.location !== "catalog" && (
        <details className="fold">
          <summary>Appearance and source</summary>
          <ul className="looks" role="list">
            {cosmetic.map((c, i) => (
              <li key={i}>
                <GameImage path={c?.icon} />
                {i ? "Shader" : "Ornament"} · {c?.name ?? "Unavailable"}
              </li>
            ))}
            {masterwork && (
              <li>
                <GameImage path={masterwork.icon} />
                {masterwork.name}
              </li>
            )}
            {frame && (
              <li>
                <GameImage path={frame.icon} />
                Intrinsic masterwork{primary ? " · " + primary.name : ""}
                {item.state.adept
                  ? " · Adept enhancement " + item.state.enhancementTier
                  : " · Tier " + item.gearTier + " frame"}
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
    </div>
  );
}
function Details({
  item,
  gear: current,
  draft,
  mods,
  baseline,
}: {
  item: Item;
  gear: Item[];
  draft: Draft;
  mods: Mod[];
  baseline?: ReturnType<typeof armorBaseline>;
}) {
  const armor = item.kind === "armor";
  const replacement = replaced(current, item);
  const inCatalog = item.location === "catalog";
  const proof =
    armor && !inCatalog && baseline
      ? armorProjection(baseline, replacement).rows
      : undefined;
  const totalsAfter =
    proof && baseline
      ? totals(
          replacement,
          { ...draft, mods: { ...draft.mods, [item.id]: mods } },
          baseline.offset,
        )
      : undefined;
  return (
    <section className="item-reading rise">
      <ItemStats item={item} mods={mods} totals={totalsAfter} proof={proof} />
      {proof && <StatReasons rows={proof} />}
      {totalsAfter &&
        SLOTS.some((s) => !replacement.some((i) => i.slotName === s)) && (
          <p className="quiet">
            Partial totals. Some armor in your draft isn’t available.
          </p>
        )}
    </section>
  );
}

// A footer button that also says what pressing it leads to.
function FootAction({
  note,
  children,
  ...button
}: ComponentProps<"button"> & { note: string }) {
  const id = useId();
  return (
    <button {...button} aria-describedby={id}>
      <span>
        {children}
        <small id={id}>{note}</small>
      </span>
    </button>
  );
}

export function Inspector({
  item,
  all,
  draft,
  gear,
  close,
  current,
  used,
  actions,
  identify: placed,
  characters = [],
  compareId,
  start,
  baseline,
  onPreview,
  catalog,
}: Props) {
  const identify = nameOwners(placed, characters);
  const dialog = useDialog();
  const tagButton = useRef<HTMLButtonElement>(null);
  const chooser = useRef<HTMLSelectElement>(null);
  const [linked] = useState(catalog?.roll);
  const roll = linked ?? draft.mods[item.id] ?? [];
  const [picks, setPicks] = useState<Mod[]>(start ?? []);
  const mods = overlay(roll, picks, item);
  const [enhanced, enhance] = useState(
    () => !!catalog && hasEnhanced(item, mods),
  );
  const [undo, record] = useState<{ picks: Mod[]; enhanced: boolean }[]>([]);
  const [against, compare] = useState(compareId ?? "");
  const [flip, invert] = useState(false);
  const [onOther, target] = useState(false);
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
  // The copy the footer changes. Swapping sides moves its letter, not the choice.
  const acting = comparing && onOther ? comparing : item;
  const actingMods = acting === item ? mods : (draft.mods[acting.id] ?? []);
  const letter = (acting === item) !== flip ? "A" : "B";
  const { issue, tags, toggle, swap, pin, exclude, tryPiece } =
    actions?.(acting) ?? {};
  const suffix = comparing ? " · " + letter + " · " + acting.name : "";
  const isCurrent = current?.id === item.id;
  const inDraft = current?.id === acting.id;
  const changed = acting === item && !sameMods(roll, mods);
  const pinned = draft.pins.includes(acting.id);
  const excluded = draft.excluded.includes(acting.id);
  const weapon = item.kind === "weapon";
  const name = item.family ?? item.slotName;
  // A sync can also start or end a preview.
  const previewing = !sameMods(roll, mods);
  // In the database the roll stays in the link, so leaving loses nothing.
  const discards = previewing && !catalog;
  const report = useEffectEvent((on: boolean) => onPreview?.(on));
  useEffect(() => report(previewing), [previewing]);
  function show(next: Mod[], better: boolean) {
    setPicks(next);
    enhance(better);
    catalog?.onRoll(overlay(roll, next, item));
    notify("");
  }
  function change(next: Mod[], better = enhanced) {
    record([...undo.slice(-19), { picks, enhanced }]);
    show(addPicks(picks, touched(mods, next, item), roll, item), better);
  }
  function undoChoice() {
    const last = undo.at(-1);
    if (!last) return;
    record(undo.slice(0, -1));
    show(last.picks, last.enhanced);
  }
  function pairWith(id: string) {
    compare(id);
    invert(false);
    target(false);
    tagPanel(false);
  }
  // The buttons that end a comparison go with it. The picker stays.
  function endComparison() {
    pairWith("");
    chooser.current?.focus();
  }
  const { frame, board } = useSocketBoard({
    item,
    mods,
    change,
    enhanced,
    drafted: catalog ? undefined : roll,
    enhance:
      catalog && weapon
        ? (on) => change(convertRoll(item, mods, on), on)
        : undefined,
  });
  const caveat = enhanced
    ? "Theoretical roll. Not every copy can be enhanced."
    : "Not every roll shown can drop.";
  const stuns = champion(item);
  const [from] = useState(catalog?.from);
  const inDatabase = !!catalog;
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // The app navigation precedes Back in tab order. Open on Back so the
    // next Tab reaches item controls, and Shift+Tab reaches the header.
    if (inDatabase) back.current?.focus({ preventScroll: true });
    if (from) growPage(dialog.current!, from);
  }, [from, dialog, inDatabase]);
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
      data-zoomed={!!from || undefined}
      data-catalog={inDatabase || undefined}
      aria-label={"Inspect " + item.name}
      onCancel={(e) => {
        e.preventDefault();
        if (showTags) {
          tagPanel(false);
          tagButton.current?.focus();
        } else if (comparing) endComparison();
        else close();
      }}
    >
      <GlyphFilter />
      {catalog?.topBar}
      <div className="detail-page">
        <div className="inspect-top">
          <button
            ref={back}
            className="back"
            aria-label={discards ? "Discard preview" : "Close item details"}
            onClick={close}
          >
            <ArrowLeft size={19} />
            <span>{discards ? "Discard preview" : "Back"}</span>
          </button>
          <div className="inspect-mode">
            {catalog
              ? "Database" + (weapon ? " · " + caveat : "")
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
              ref={chooser}
              onChange={pairWith}
              label="Comparison gear"
              icon={<ArrowLeftRight size={16} />}
            >
              <option value="">Compare</option>
              {matches.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {placeOf(i, identify)}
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
                onClick={endComparison}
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
              <header className="item-identity rise">
                <Icon item={item} />
                <div>
                  <h1>{item.name}</h1>
                  <div className="specs">
                    {!!item.gearTier && (
                      <span className="spec">
                        <Tier item={item} />
                        Tier {item.gearTier}
                      </span>
                    )}
                    {item.tracker && (
                      <span className="spec tracker-reading">
                        {item.tracker.label} ·{" "}
                        {item.tracker.count.toLocaleString("en")}
                      </span>
                    )}
                    {item.damageType.name && (
                      <span className="spec">
                        <ElementIcon item={item} />
                        {item.damageType.name}
                      </span>
                    )}
                    {item.inspector?.ammoType && (
                      <span className="spec">
                        <AmmoIcon ammo={item.inspector.ammoType} />
                        {item.inspector.ammoType}
                      </span>
                    )}
                    <span className="spec rarity">{item.rarity}</span>
                    {item.power != null && (
                      <b className="spec gold">{item.power} Power</b>
                    )}
                    {catalog ? (
                      <span className="spec">#{item.itemHash}</span>
                    ) : (
                      <span className="spec">
                        {identify(item)}
                        {statesBeyond(item, identify(item)) && (
                          <span className="states">
                            {" · " + statesBeyond(item, identify(item))}
                          </span>
                        )}
                      </span>
                    )}
                    {isCurrent && (
                      <span className="spec in-draft">
                        <Check size={14} aria-hidden="true" /> In draft
                      </span>
                    )}
                  </div>
                  <div className="specs boxed">
                    <span className="spec">
                      <TypeIcon type={item.family} />
                      {name}
                    </span>
                    {frame}
                    {stuns && (
                      <span className="spec">
                        <ChampionIcon type={stuns} />
                        {stuns}
                      </span>
                    )}
                    {catalog && !weapon && item.classType !== 3 && (
                      <span className="spec">{item.className}</span>
                    )}
                  </div>
                  <StatSummary item={item} mods={mods} />
                  {item.flavor && <p className="flavor">{item.flavor}</p>}
                  {catalog?.source && (
                    <p className="source">{catalog.source}</p>
                  )}
                </div>
              </header>
              <div className="socket-area">
                <Energy item={item} mods={mods} />
                {board}
                <Traits
                  item={item}
                  gear={gear}
                  joins={!!catalog || !!baseline}
                />
                {catalog && weapon && (
                  <p className="quiet no-proof">{caveat}</p>
                )}
                {used?.length ? (
                  <p className="quiet">Saved in {used.join(", ")}</p>
                ) : null}
              </div>
              <div className="inspect-side">
                <Details
                  item={item}
                  gear={gear}
                  draft={draft}
                  mods={mods}
                  baseline={baseline}
                />
              </div>
            </div>
          )}
        </div>
        <div className="inspect-foot">
          {comparing && (
            <div className="foot-target" role="group" aria-label="Copy to use">
              {(flip ? [comparing, item] : [item, comparing]).map((i, n) => (
                <button
                  key={i.id}
                  aria-pressed={i === acting}
                  onClick={() => target(i !== item)}
                >
                  <b>{n ? "B" : "A"}</b>
                  <span>
                    {i.name} <small>{placeOf(i, identify)}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {showTags && (
            <div
              className="tag-tray"
              role="group"
              aria-label={"Local tags" + suffix}
            >
              {comparing && (
                <strong className="tag-target">
                  {letter} · {acting.name}
                </strong>
              )}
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
                aria-label={
                  "Tags" + (tags?.length ? " · " + tags.length : "") + suffix
                }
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
                  aria-label={(pinned ? "Unpin" : "Pin") + suffix}
                  onClick={pin}
                >
                  <Pin size={16} />
                  {pinned ? "Unpin" : "Pin"}
                </button>
                <button
                  className="ghost"
                  disabled={!exclude}
                  aria-pressed={excluded}
                  aria-label={(excluded ? "Include" : "Exclude") + suffix}
                  title="Leave this piece out of optimizer results"
                  onClick={exclude}
                >
                  <Ban size={16} />
                  {excluded ? "Include" : "Exclude"}
                </button>
              </>
            )}
            {!comparing && (
              <div
                className="foot-history"
                role="group"
                aria-label="Preview changes"
              >
                <button
                  className="ghost"
                  aria-disabled={!undo.length}
                  aria-label="Undo choice"
                  onClick={undoChoice}
                >
                  <Undo2 size={16} /> Undo
                </button>
                <button
                  className="ghost"
                  aria-disabled={!mods.length && !enhanced}
                  aria-label="Reset roll"
                  onClick={() => (mods.length || enhanced) && change([], false)}
                >
                  <RotateCcw size={16} /> Reset
                </button>
              </div>
            )}
          </div>
          <div className="foot-main">
            <span className="foot-note" role="status">
              {message}
            </span>
            {comparing && inDraft && !changed && !issue && (
              <span className="in-use">{letter} is in your draft</span>
            )}
            {!catalog && !weapon && !issue && (
              <FootAction
                className="ghost"
                title="Optimize with and without this piece"
                aria-label={"Try this piece" + suffix}
                note="Opens the optimizer"
                onClick={tryPiece}
              >
                Try this piece
              </FootAction>
            )}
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
              <FootAction
                className="primary"
                aria-label="Done"
                note={
                  previewing ? "Discards the preview" : "No changes to apply"
                }
                onClick={close}
              >
                Done
              </FootAction>
            ) : (
              <FootAction
                className="primary"
                note="Goes to the Planner"
                aria-label={
                  comparing
                    ? (inDraft
                        ? "Apply preview to " + letter
                        : "Use " + letter + " in draft") +
                      " · " +
                      acting.name
                    : inDraft
                      ? "Apply preview"
                      : "Use in draft"
                }
                disabled={!selectedOption(acting, actingMods)}
                onClick={() => swap?.(acting === item ? picks : [])}
              >
                {inDraft
                  ? "Apply preview" + (comparing ? " to " + letter : "")
                  : "Use " + (comparing ? letter + " " : "") + "in draft"}
              </FootAction>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
