import { Info } from "./info-popover";
import { useState } from "react";
import {
  armorHashes,
  choice,
  order,
  projectWeapon,
  formatDelta,
} from "@/lib/planner/gear";
import {
  reportedStat,
  selectedOption,
  STATS,
  type Item,
  type Mod,
  type Draft,
} from "@/lib/planner/model";
import { Icon, StatIcon, statesBeyond } from "./parts";
import { PerkIcon } from "./perk-icon";
import { pieceTotal, shownStat, type StatRows } from "./stat-check";
import { PlugButton, usePlugPopover } from "./plug-popover";
import { PlugDescription, pairSockets, title } from "./socket-board";
import { guardianName } from "./moves";
import type {
  CharacterSummary,
  NormalizedPlug,
  NormalizedStat,
} from "@/lib/destiny/inventory";

type Row = NormalizedStat & { unsupported?: boolean };
export function rows(item: Item, mods: Mod[]): Row[] {
  if (item.kind === "weapon")
    return projectWeapon(item, mods, item.location === "catalog");
  const adjusted = selectedOption(item, mods)?.stats;
  return order.flatMap((i): Row[] => {
    const s = item.stats.find(
      (s) => s.hash === armorHashes[i] || s.name === STATS[i],
    );
    if (s && reportedStat(item, i) !== null)
      return [{ ...s, value: adjusted?.[i] ?? s.value }];
    // A copy always has all six, so a missing one is unknown and not zero.
    if (item.location === "catalog") return [];
    return [
      {
        hash: armorHashes[i],
        name: STATS[i],
        icon: s?.icon ?? null,
        value: 0,
        display: "bar",
        sortOrder: i,
        unsupported: true,
      },
    ];
  });
}
const share = (n: number, max: number) =>
  Math.max(0, Math.min(1, Math.round((n * 1000) / max) / 1000));
// Two layers from the same edge. The longer one shows as the gain or loss.
export function Bar({
  stat,
  baseline = stat.value,
  split,
  armorParts,
}: {
  stat: Row;
  baseline?: number;
  armorParts?: ReturnType<typeof bonusOf>;
  // Where the base value ends and the bonuses begin.
  split?: number;
}) {
  const max = stat.maximum;
  if (stat.display === "number" || !max || stat.unsupported) return <span />;
  const value = share(stat.value, max);
  const before = share(baseline, max);
  const segments =
    armorParts &&
    baseline === stat.value &&
    Math.min(
      armorParts.base,
      armorParts.mods,
      armorParts.tuning,
      armorParts.rest,
    ) >= 0
      ? ([
          ["mod", armorParts.base, armorParts.mods],
          ["tuning", armorParts.base + armorParts.mods, armorParts.tuning],
          ["masterwork", stat.value - armorParts.rest, armorParts.rest],
        ] as const)
      : undefined;
  const grow = (n: number) => ({ transform: `scaleX(${n})` });
  return (
    <span className="gauge">
      <i
        className={before > value ? "loss" : "gain"}
        style={grow(Math.max(value, before))}
      />
      <span style={grow(Math.min(value, before))} />
      {segments
        ? segments.map(
            ([source, start, amount]) =>
              amount > 0 && (
                <i
                  key={source}
                  className="bonus"
                  data-source={source}
                  style={{
                    left: share(start, max) * 100 + "%",
                    width:
                      (share(start + amount, max) - share(start, max)) * 100 +
                      "%",
                  }}
                />
              ),
          )
        : split != null &&
          split < stat.value && (
            <i
              className="bonus"
              style={{
                left: share(split, max) * 100 + "%",
                width:
                  Math.max(
                    0,
                    Math.min(value, before) * 100 - share(split, max) * 100,
                  ) + "%",
              }}
            />
          )}
    </span>
  );
}
// How far and to which side a weapon kicks, drawn the way item managers do.
export function Recoil({ value }: { value: number }) {
  const lean = Math.sin(((value + 5) * Math.PI) / 10) * (100 - value);
  const angle = (lean * 0.8 * Math.PI) / 180;
  const half = Math.max(0.05, ((100 - value) / 100) * (Math.PI / 2));
  const point = (a: number) => Math.sin(a) + 1 + " " + (1 - Math.cos(a));
  return (
    <svg className="recoil" viewBox="0 0 2 1" aria-hidden="true">
      <path d="M0 1a1 1 0 0 1 2 0z" />
      <path
        d={
          "M1 1L" +
          point(Math.max(-Math.PI / 2, angle - half)) +
          "A1 1 0 0 1 " +
          point(Math.min(Math.PI / 2, angle + half)) +
          "z"
        }
      />
    </svg>
  );
}
// Every view of one item lists these, in this order and with these numbers.
export function statRows(item: Item, mods: Mod[]) {
  const before = rows(item, []);
  return rows(item, mods).map((s, i) => ({ ...s, was: before[i].value }));
}
// A value nobody sent is a dash and never 0.
const reading = (s?: Row) => (s && !s.unsupported ? s.value : "—");
function Chart({
  stat,
  ...bar
}: {
  stat: Row;
  baseline?: number;
  split?: number;
  armorParts?: ReturnType<typeof bonusOf>;
}) {
  return stat.name === "Recoil Direction" && !stat.unsupported ? (
    <Recoil value={stat.value} />
  ) : (
    <Bar stat={stat} {...bar} />
  );
}
const isFigure = (s: Row) =>
  s.display === "number" || s.name === "Recoil Direction";
// The stats a weapon shows as bars, and those it shows as plain numbers.
export function weaponRows(item: Item, mods: Mod[]) {
  const all = statRows(item, mods);
  return {
    bars: all.filter((s) => !isFigure(s)),
    figures: all.filter(isFigure),
  };
}
// Only explain installed readings. The positive segment starts after penalties.
function contribution(item: Item, s: Row, installed: number) {
  if (s.unsupported || s.value !== installed || !s.sources?.length) return;
  const lines: string[] = [];
  let base = s.value;
  let boost = 0;
  for (const [index, n] of s.sources) {
    const socket = item.sockets.find((k) => k.index === index);
    if (!socket) return;
    base -= n;
    if (n > 0) boost += n;
    const name = /masterwork/.test(socket.category ?? "")
      ? "Masterwork · " + socket.name
      : socket.category === "intrinsics" && s.intrinsicBonus !== undefined
        ? "Intrinsic masterwork · " + socket.name
        : socket.name;
    lines.push(formatDelta(n) + " " + name);
  }
  if (base < 0) return;
  return {
    start: Math.max(0, s.value - boost),
    text: [
      base + (s.capped ? " effective base" : " base"),
      ...lines,
      s.tierBonus && "Includes tier " + s.tierBonus + " on this masterwork.",
      s.intrinsicBonus !== undefined &&
        (item.state.adept
          ? "Adept enhancement " + item.state.enhancementTier
          : "Tier " + item.gearTier + " frame") +
          " · " +
          formatDelta(s.intrinsicBonus) +
          " adjustment before display scaling.",
      s.reported != null &&
        "Bungie reading " + s.reported + " before tier correction.",
      s.capped &&
        "At the cap, each change is measured without that plug. The effective base is the remaining displayed value.",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
function bonusOf(item: Item, s: Row) {
  if (s.base == null) return;
  const mods = item.sockets
    .filter(
      (k) =>
        k.isVisible && k.isEnabled && /^enhancements\./.test(k.category ?? ""),
    )
    .reduce((n, k) => n + (k.investments?.[s.hash] ?? 0), 0);
  const tuning =
    s.sources?.reduce(
      (sum, [i, n]) =>
        sum +
        (/tuning/.test(item.sockets.find((k) => k.index === i)?.category ?? "")
          ? n
          : 0),
      0,
    ) ?? 0;
  return { base: s.base, mods, tuning, rest: s.value - s.base - mods - tuning };
}

export function Delta({ amount }: { amount?: number }) {
  return (
    <small className={amount ? (amount > 0 ? "positive" : "negative") : ""}>
      {amount ? formatDelta(amount) : ""}
    </small>
  );
}
const rate = /^(Rounds Per Minute|Charge Time|Draw Time|Swing Speed)$/;
const units: Record<string, string> = {
  "Rounds Per Minute": "rpm",
  "Charge Time": "ms charge",
  "Draw Time": "ms draw",
  "Swing Speed": "swing speed",
};
// How fast a weapon fires. The popup shows it with the frame, as item managers do.
export function Speed({ item, mods }: { item: Item; mods: Mod[] }) {
  // A second rate counts only where the game gives it a bar.
  return statRows(item, mods)
    .filter((s) => rate.test(s.name) && (s.value || s.unsupported))
    .filter((s, i) => !i || s.maximum != null)
    .map((s) => (
      <small key={s.hash}>
        {reading(s)} {units[s.name]}{" "}
        <Delta amount={s.unsupported ? 0 : s.value - s.was} />
      </small>
    ));
}
// The stat table of the popup and the full page. Comparison lists the same rows.
export function StatTable({
  item,
  mods,
  totals,
  proof,
  compact,
  framed,
}: {
  item: Item;
  mods: Mod[];
  totals?: number[];
  proof?: StatRows;
  // For the popup, which leaves out where the bonuses come from.
  compact?: boolean;
  // Whether the fire rate stands with the frame instead.
  framed?: boolean;
}) {
  const armor = item.kind === "armor";
  const shown = statRows(item, mods).filter(
    (s) => !framed || !rate.test(s.name),
  );
  if (!shown.length) return null;
  const total = pieceTotal(shown.map((s) => (s.unsupported ? null : s.value)));
  const parts = armor
    ? new Map(item.stats.map((s) => [s.hash, bonusOf(item, s)]))
    : undefined;
  const boosted =
    parts &&
    Array.from(parts.values()).some((p) => p && (p.mods || p.tuning || p.rest));
  // "Masterworked: Range" says which bar the masterwork raises.
  const raised = item.masterwork?.name.match(/^Masterworked: (.+)$/)?.[1];
  return (
    <>
      <div className={compact ? "pop-stats" : "measures"}>
        {shown.map((s) => {
          const index = STATS.findIndex((n) => n === s.name);
          const part = parts?.get(s.hash);
          const lifted = !!raised && s.name.startsWith(raised);
          const detail = contribution(item, s, s.was);
          const explain =
            detail?.text ??
            (s.unsupported
              ? "Reading unavailable."
              : s.value !== s.was
                ? "Installed " + s.was + " · Preview " + s.value
                : lifted
                  ? "Raised by the masterwork"
                  : undefined);
          return (
            <Info
              label={s.name + " " + reading(s)}
              detail={
                explain && (
                  <>
                    <strong>
                      {s.name} · {reading(s)}
                    </strong>
                    {explain}
                  </>
                )
              }
              className={"measure" + (armor ? " armor-measure" : "")}
              key={s.hash}
              raised={lifted}
            >
              <StatIcon hash={s.hash} icon={s.icon} />
              <span>{s.name}</span>
              <Chart
                stat={s}
                baseline={s.was}
                split={detail?.start ?? part?.base}
                armorParts={part}
              />
              <b>{reading(s)}</b>
              <Delta amount={s.unsupported ? 0 : s.value - s.was} />
              {armor && totals && (
                <strong>{shownStat(totals[index], proof, index)}</strong>
              )}
              {!compact &&
                part &&
                (part.mods !== 0 || part.rest !== 0 || part.tuning !== 0) && (
                  <small className="split">
                    {part.base} base
                    {part.mods !== 0 && ", " + formatDelta(part.mods) + " mods"}
                    {part.tuning !== 0 &&
                      ", " + formatDelta(part.tuning) + " tuning"}
                    {part.rest !== 0 &&
                      ", " + formatDelta(part.rest) + " masterwork"}
                  </small>
                )}
            </Info>
          );
        })}
      </div>
      {armor && (
        <div className={compact ? "pop-total measure-total" : "measure-total"}>
          <span>
            {total.label}
            {!compact && boosted && " with mods and masterwork"}
          </span>
          <b>{total.value}</b>
        </div>
      )}
    </>
  );
}
export function ItemStats({
  item,
  mods,
  totals,
  proof,
}: {
  item: Item;
  mods: Mod[];
  totals?: number[];
  proof?: StatRows;
}) {
  const armor = item.kind === "armor";
  const shown = rows(item, mods);
  if (!shown.length)
    return (
      <p className="quiet">
        {armor
          ? "Stats differ on every copy, so a definition has none."
          : "No stat values available for this definition."}
      </p>
    );
  return (
    <section className="detail-stats">
      <div className="rule">
        <h3>{armor ? "Armor stats" : "Weapon stats"}</h3>
        {armor && totals ? (
          <span>Piece / Draft</span>
        ) : (
          <span>
            {item.location === "catalog"
              ? "Definition"
              : item.id.startsWith("sample-")
                ? "Sample"
                : "This copy"}
            {mods.length ? " + preview" : ""}
          </span>
        )}
      </div>
      <StatTable item={item} mods={mods} totals={totals} proof={proof} />
      {shown.some((s) => s.unsupported) && (
        <p className="quiet">
          {armor
            ? "— Bungie didn’t send this stat for this copy."
            : "— Value unavailable for this roll. Nonlinear or capped stat."}
        </p>
      )}
    </section>
  );
}
// The six stats in one line, where the table is further down the page.
export function StatSummary({ item, mods }: { item: Item; mods: Mod[] }) {
  const shown = item.kind === "armor" ? rows(item, mods) : [];
  if (!shown.length) return null;
  const total = pieceTotal(shown.map((s) => (s.unsupported ? null : s.value)));
  return (
    <ul className="stat-summary" role="list" aria-label="Stat summary">
      {shown.map((s) => (
        <li key={s.hash} title={s.name}>
          <StatIcon hash={s.hash} icon={s.icon} />
          <span className="sr-only">{s.name} </span>
          <b>{reading(s)}</b>
        </li>
      ))}
      <li>
        {total.label} <b>{total.value}</b>
      </li>
    </ul>
  );
}

// Bungie's count for the copy, plus what planned mods change. The mods in view
// are added up beside it only when every one of them has a cost.
export function energyOf(item: Item, mods: Mod[]) {
  const energy = item.kind === "armor" ? item.inspector?.energy : undefined;
  if (!energy) return;
  const option = selectedOption(item, mods);
  const left = option?.free;
  const used = left == null ? energy.used : energy.capacity - left;
  let listed: number | undefined = 0;
  for (const s of item.sockets) {
    if (!s.isVisible) continue;
    const p = choice(s, mods);
    if (p.cost != null) listed = listed == null ? listed : listed + p.cost;
    else if (
      p.plugHash &&
      /^enhancements\./.test(p.category ?? "") &&
      !/^(Empty|Locked) .+ Socket$/.test(p.name)
    )
      listed = undefined;
  }
  return {
    capacity: energy.capacity,
    used,
    // Bungie can count more than fits. Then nothing is known to be free.
    free: used <= energy.capacity ? energy.capacity - used : undefined,
    note:
      mods.length && !option
        ? "In game now. The planned mods don’t fit or can’t be checked."
        : listed != null && listed !== used
          ? "The mods shown use " + listed + "."
          : undefined,
  };
}

// Two Guardians of one class need more than its name to tell them apart.
export const nameOwners =
  (identify: (i: Item) => string, characters: CharacterSummary[]) =>
  (item: Item) => {
    const place = identify(item);
    const cls = characters.find((c) => c.id === item.characterId)?.className;
    return cls && place.startsWith(cls)
      ? guardianName(characters, item.characterId!) + place.slice(cls.length)
      : place;
  };
// The Guardian who has a copy, or the vault, and when it is still at the
// Postmaster.
export const placeOf = (item: Item, identify: (i: Item) => string) =>
  (item.location === "postmaster" ? "Postmaster · " : "") + identify(item);
// One order for two weapons. A stat only one of them has stays after the stat
// it follows there.
function sharedOrder(one: Row[], two: Row[]) {
  const hashes = one.map((s) => s.hash);
  two.forEach((s, i) => {
    if (!hashes.includes(s.hash))
      hashes.splice(i ? hashes.indexOf(two[i - 1].hash) + 1 : 0, 0, s.hash);
  });
  return hashes;
}

export function Comparison({
  a,
  b,
  mods,
  draft,
  identify,
  flip,
}: {
  a: Item;
  b: Item;
  mods: Mod[];
  draft: Draft;
  identify: (i: Item) => string;
  flip: boolean;
}) {
  const popup = usePlugPopover();
  function plug(item: Item, role: string, p?: NormalizedPlug) {
    if (!p) return <div className="pair-plug">—</div>;
    return (
      <PlugButton
        key={item.id + ":" + p.plugHash}
        className="pair-plug"
        popup={popup}
        detail={() => <PlugDescription item={item} label={role} plug={p} />}
      >
        <PerkIcon plug={p} />
        <span>{title(p)}</span>
      </PlugButton>
    );
  }
  const [changedOnly, showChanged] = useState(false);
  const left = flip ? b : a,
    right = flip ? a : b;
  const modsFor = (i: Item) => (i === a ? mods : (draft.mods[b.id] ?? []));
  const one = rows(left, modsFor(left)),
    two = rows(right, modsFor(right));
  const stats = sharedOrder(one, two).map((hash) => {
    const x = one.find((s) => s.hash === hash),
      y = two.find((s) => s.hash === hash);
    const known = x && y && !x.unsupported && !y.unsupported;
    return { hash, x, y, delta: known ? y.value - x.value : undefined };
  });
  const sockets = pairSockets(left, right, modsFor(left), modsFor(right)).map(
    (s) => ({ ...s, same: s.a?.plugHash === s.b?.plugHash }),
  );
  const listed = stats.filter((s) => !changedOnly || s.delta !== 0);
  const socketRows = sockets.filter((s) => !changedOnly || !s.same);
  return (
    <div className="comparison">
      <div className="pair-head">
        {[left, right].map((item, i) => (
          <section
            key={item.id}
            data-side={i ? "B" : "A"}
            aria-label={
              (i ? "B" : "A") +
              " · " +
              item.name +
              " · " +
              placeOf(item, identify)
            }
          >
            <span className="pair-letter">{i ? "B" : "A"}</span>
            <Icon item={item} />
            <div>
              <small>{placeOf(item, identify)}</small>
              <h2>{item.name}</h2>
              <p>
                {[
                  statesBeyond(item, placeOf(item, identify)),
                  modsFor(item).length > 0 && "Preview",
                  draft.selected[item.slotName] === item.id && "In draft",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </section>
        ))}
      </div>
      <div className="rule">
        <h3>Stats</h3>
        <label className="toggle">
          <input
            type="checkbox"
            checked={changedOnly}
            onChange={() => showChanged(!changedOnly)}
          />
          Differences only
        </label>
      </div>
      <div className="compare-stat compare-key" aria-hidden="true">
        <b>A</b>
        <span />
        <span />
        <span />
        <b>B</b>
        <small>B − A</small>
      </div>
      {listed.map(({ hash, x, y, delta }) => {
        const s = (x ?? y)!;
        return (
          <div
            key={hash}
            className="compare-stat"
            data-better={delta ? (delta > 0 ? "B" : "A") : undefined}
          >
            <b>{reading(x)}</b>
            {x ? <Chart stat={x} /> : <span />}
            <span>
              <StatIcon hash={hash} icon={s.icon} />
              {s.name}
            </span>
            {y ? <Chart stat={y} /> : <span />}
            <b>{reading(y)}</b>
            <small>{delta == null ? "—" : formatDelta(delta)}</small>
          </div>
        );
      })}
      {!listed.length && <p className="quiet">These stats are the same.</p>}
      <p className="quiet">
        Raw difference. A higher number is not always better for your build.
        {listed.some((s) => s.delta == null) && " — Value not available."}
      </p>
      <div className="rule">
        <h3>Perks and mods</h3>
        <span>
          {sockets.filter((s) => !s.same).length} of {sockets.length} differ
        </span>
      </div>
      {socketRows.map((s) => (
        <div key={s.key} className="pair-row" data-same={s.same || undefined}>
          {plug(left, s.role, s.a)}
          <small>
            {s.role}
            {s.same ? " · Same" : ""}
          </small>
          {plug(right, s.role, s.b)}
        </div>
      ))}
      {!socketRows.length && (
        <p className="quiet">These perks and mods are the same.</p>
      )}
    </div>
  );
}
