import { useState } from "react";
import {
  armorHashes,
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
import type { NormalizedPlug, NormalizedStat } from "@/lib/destiny/inventory";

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
}: {
  stat: Row;
  baseline?: number;
  // Where the base value ends and the bonuses begin.
  split?: number;
}) {
  const max = stat.maximum;
  if (stat.display === "number" || !max || stat.unsupported) return <span />;
  const value = share(stat.value, max);
  const before = share(baseline, max);
  const grow = (n: number) => ({ transform: `scaleX(${n})` });
  return (
    <span className="gauge">
      <i
        className={before > value ? "loss" : "gain"}
        style={grow(Math.max(value, before))}
      />
      <span style={grow(Math.min(value, before))} />
      {split != null && split < stat.value && (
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
// How far and to which side a weapon kicks. The item popup draws the same arc.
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
const isFigure = (s: Row) =>
  s.display === "number" || s.name === "Recoil Direction";
// The stats a weapon shows as bars, and those it shows as plain numbers.
export function weaponRows(item: Item, mods: Mod[]) {
  const before = rows(item, []);
  const all = rows(item, mods).map((s, i) => ({ ...s, was: before[i].value }));
  return {
    bars: all.filter((s) => !isFigure(s)),
    figures: all.filter(isFigure),
  };
}
// What the mods and the masterwork on an armor piece add to one stat.
function bonusOf(item: Item, s: Row) {
  if (s.base == null) return;
  const mods = item.sockets
    .filter(
      (k) =>
        k.isVisible && k.isEnabled && /^enhancements\./.test(k.category ?? ""),
    )
    .reduce((n, k) => n + (k.investments?.[s.hash] ?? 0), 0);
  return { base: s.base, mods, rest: s.value - s.base - mods };
}

export function Delta({ amount }: { amount?: number }) {
  return (
    <small className={amount ? (amount > 0 ? "positive" : "negative") : ""}>
      {amount ? formatDelta(amount) : ""}
    </small>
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
  const { bars, figures } = weaponRows(item, mods);
  if (!bars.length && !figures.length)
    return (
      <p className="quiet">
        {armor
          ? "Stats differ on every copy, so a definition has none."
          : "No stat values available for this definition."}
      </p>
    );
  const total = pieceTotal(bars.map((s) => (s.unsupported ? null : s.value)));
  const unknown = [...bars, ...figures].some((s) => s.unsupported);
  const parts = armor
    ? new Map(item.stats.map((s) => [s.hash, bonusOf(item, s)]))
    : undefined;
  const boosted =
    parts && Array.from(parts.values()).some((p) => p && (p.mods || p.rest));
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
      <div className="measures">
        {bars.map((s) => {
          const index = STATS.findIndex((n) => n === s.name);
          const part = parts?.get(s.hash);
          return (
            <div
              className={"measure" + (armor ? " armor-measure" : "")}
              key={s.hash}
            >
              <StatIcon hash={s.hash} icon={s.icon} />
              <span>{s.name}</span>
              <Bar stat={s} baseline={s.was} split={part?.base} />
              <b>{s.unsupported ? "—" : s.value}</b>
              <Delta amount={s.unsupported ? 0 : s.value - s.was} />
              {armor && totals && (
                <strong>{shownStat(totals[index], proof, index)}</strong>
              )}
              {part && (part.mods !== 0 || part.rest !== 0) && (
                <small className="split">
                  {part.base} base
                  {part.mods !== 0 && ", " + formatDelta(part.mods) + " mods"}
                  {part.rest !== 0 &&
                    ", " + formatDelta(part.rest) + " masterwork"}
                </small>
              )}
            </div>
          );
        })}
      </div>
      {armor && (
        <div className="measure-total">
          <span>
            {total.label}
            {boosted && " with mods and masterwork"}
          </span>
          <b>{total.value}</b>
        </div>
      )}
      {figures.length > 0 && (
        <dl className="figures">
          {figures.map((s) => (
            <div key={s.hash}>
              <dt>
                <StatIcon hash={s.hash} icon={s.icon} />
                {s.name}
              </dt>
              <dd>
                {s.name === "Recoil Direction" && <Recoil value={s.value} />}
                {s.unsupported ? "—" : s.value}
                <Delta amount={s.unsupported ? 0 : s.value - s.was} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {unknown && (
        <p className="quiet">
          {armor
            ? "— Bungie didn’t send this stat for this copy."
            : "— Value unavailable for this roll. Nonlinear or capped stat."}
        </p>
      )}
    </section>
  );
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
  const hashes = Array.from(new Set([...one, ...two].map((s) => s.hash)));
  const stats = hashes.map((hash) => {
    const x = one.find((s) => s.hash === hash),
      y = two.find((s) => s.hash === hash);
    const known = x && y && !x.unsupported && !y.unsupported;
    return { hash, x, y, delta: known ? y.value - x.value : undefined };
  });
  const sockets = pairSockets(left, right, modsFor(left), modsFor(right)).map(
    (s) => ({ ...s, same: s.a?.plugHash === s.b?.plugHash }),
  );
  const statRows = stats.filter((s) => !changedOnly || s.delta !== 0);
  const socketRows = sockets.filter((s) => !changedOnly || !s.same);
  return (
    <div className="comparison">
      <div className="pair-head">
        {[left, right].map((item, i) => (
          <section key={item.id} data-side={i ? "B" : "A"}>
            <span className="pair-letter">{i ? "B" : "A"}</span>
            <Icon item={item} />
            <div>
              <small>{identify(item)}</small>
              <h2>{item.name}</h2>
              <p>
                {[
                  statesBeyond(item, identify(item)),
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
      {statRows.map(({ hash, x, y, delta }) => {
        const s = (x ?? y)!;
        return (
          <div
            key={hash}
            className="compare-stat"
            data-better={delta ? (delta > 0 ? "B" : "A") : undefined}
          >
            <b>{x && !x.unsupported ? x.value : "—"}</b>
            {x ? <Bar stat={x} /> : <span />}
            <span>
              <StatIcon hash={hash} icon={s.icon} />
              {s.name}
            </span>
            {y ? <Bar stat={y} /> : <span />}
            <b>{y && !y.unsupported ? y.value : "—"}</b>
            <small>{delta == null ? "—" : formatDelta(delta)}</small>
          </div>
        );
      })}
      {!statRows.length && <p className="quiet">These stats are the same.</p>}
      <p className="quiet">
        Raw difference. A higher number is not always better for your build.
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
