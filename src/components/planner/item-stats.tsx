import { useState } from "react";
import {
  armorHashes,
  order,
  game,
  projectWeapon,
  formatDelta,
  choice,
} from "@/lib/planner/gear";
import {
  selectedOption,
  STATS,
  type Item,
  type Mod,
  type Draft,
} from "@/lib/planner/model";
import { Icon, StatIcon, GameImage, statesBeyond } from "./parts";
import { socketTitle } from "./socket-board";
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
}: {
  item: Item;
  mods: Mod[];
  totals?: number[];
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
            {armor && totals && <strong>{totals[index]}</strong>}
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

// Pair sockets by purpose, then by position within it. Two traits stay two rows.
function roll(item: Item, mods: Mod[]) {
  const seen = new Map<string, number>();
  return new Map(
    item.sockets
      .filter((s) => s.isVisible)
      .map((s) => {
        const title = socketTitle(s);
        const n = (seen.get(title) ?? 0) + 1;
        seen.set(title, n);
        return [title + (n > 1 ? " " + n : ""), choice(s, mods)] as const;
      }),
  );
}
function Plug({ plug }: { plug?: NormalizedPlug }) {
  return (
    <div className="pair-plug" title={plug?.description ?? ""}>
      <GameImage path={plug?.icon} />
      <span>{plug ? (plug.enhanced ? "Enhanced " : "") + plug.name : "—"}</span>
    </div>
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
  const p = roll(left, modsFor(left)),
    q = roll(right, modsFor(right));
  const sockets = Array.from(new Set([...p.keys(), ...q.keys()])).map(
    (role) => ({
      role,
      x: p.get(role),
      y: q.get(role),
      same: p.get(role)?.plugHash === q.get(role)?.plugHash,
    }),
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
        <div key={s.role} className="pair-row" data-same={s.same || undefined}>
          <Plug plug={s.x} />
          <small>
            {s.role}
            {s.same ? " · Same" : ""}
          </small>
          <Plug plug={s.y} />
        </div>
      ))}
      {!socketRows.length && (
        <p className="quiet">These perks and mods are the same.</p>
      )}
    </div>
  );
}
