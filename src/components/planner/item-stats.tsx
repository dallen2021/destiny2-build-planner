import { useState } from "react";
import {
  armorHashes,
  order,
  game,
  projectWeapon,
  formatDelta,
} from "@/lib/planner/gear";
import {
  selectedOption,
  STATS,
  type Item,
  type Mod,
  type Draft,
} from "@/lib/planner/model";
import { Icon, StatIcon, GameImage, statesBeyond } from "./parts";
import { shownStat, type StatRows } from "./stat-check";
import { PlugButton, usePlugPopover } from "./plug-popover";
import { PlugDescription, pairSockets } from "./socket-board";
import type { NormalizedPlug, NormalizedStat } from "@/lib/destiny/inventory";

type Row = NormalizedStat & { unsupported?: boolean };
export function rows(item: Item, mods: Mod[]): Row[] {
  if (item.kind === "weapon")
    return projectWeapon(item, mods, item.location === "catalog");
  const adjusted = selectedOption(item, mods)?.stats;
  return order.flatMap((i) => {
    const s = item.stats.find(
      (s) => s.hash === armorHashes[i] || s.name === STATS[i],
    );
    return s ? [{ ...s, value: adjusted?.[i] ?? s.value }] : [];
  });
}
function Bar({ stat, baseline }: { stat: Row; baseline?: number }) {
  const max = stat.maximum;
  if (stat.display === "number" || !max || stat.unsupported) return <span />;
  const value = Math.max(0, Math.min(100, (stat.value * 100) / max));
  const before =
    baseline == null
      ? value
      : Math.max(0, Math.min(100, (baseline * 100) / max));
  return (
    <span className="gauge">
      <span style={{ width: Math.min(value, before) + "%" }} />
      <i
        className={before > value ? "loss" : "gain"}
        style={{ width: Math.abs(value - before) + "%" }}
      />
    </span>
  );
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
  const before = rows(item, []),
    after = rows(item, mods);
  const armor = item.kind === "armor";
  if (!after.length)
    return (
      <p className="quiet">
        No {armor ? "armor roll" : "stat values"} available for this definition.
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
                : "Instance"}
            {mods.length ? " + preview" : ""}
          </span>
        )}
      </div>
      {after.map((s, i) => {
        const diff = s.value - before[i].value;
        const index = STATS.findIndex((n) => n === s.name);
        return (
          <div
            className={"measure" + (armor ? " armor-measure" : "")}
            key={s.hash}
            title={[
              game.stats[s.hash]?.description,
              s.base != null ? "Base " + s.base : "",
              s.unsupported ? "Unknown conversion for this change" : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <StatIcon hash={s.hash} icon={s.icon} />
            <span>{s.name}</span>
            <Bar stat={s} baseline={before[i].value} />
            <b>{s.unsupported ? "—" : s.value}</b>
            <Delta amount={diff} />
            {armor && totals && (
              <strong>{shownStat(totals[index], proof, index)}</strong>
            )}
          </div>
        );
      })}
      {armor && (
        <div className="measure-total">
          <span>Total</span>
          <b>{after.reduce((a, s) => a + s.value, 0)}</b>
        </div>
      )}
      {after.some((s) => s.unsupported) && (
        <p className="quiet">
          — Value unavailable for this roll. Nonlinear or capped stat.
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
        <GameImage path={p.icon} />
        <span>{(p.enhanced ? "Enhanced " : "") + p.name}</span>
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
