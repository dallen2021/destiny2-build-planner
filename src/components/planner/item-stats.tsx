import {
  armorHashes,
  order,
  game,
  projectWeapon,
  formatDelta,
  choice,
  labelSocket,
  itemStates,
} from "@/lib/planner/gear";
import {
  selectedOption,
  STATS,
  type Item,
  type Mod,
  type Draft,
} from "@/lib/planner/model";
import { Icon, StatIcon, GameImage } from "./parts";
import type { NormalizedStat } from "@/lib/destiny/inventory";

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
      <div className="line-title">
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
        <div className="line-title">
          <span>Total</span>
          <b>{after.reduce((a, s) => a + s.value, 0)}</b>
        </div>
      )}
      {after.some((s) => s.unsupported) && (
        <small>
          — Value unavailable for this roll. Nonlinear or capped stat.
        </small>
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
  const left = flip ? b : a,
    right = flip ? a : b;
  const roll = (i: Item) => (i === a ? mods : (draft.mods[b.id] ?? []));
  const one = rows(left, roll(left)),
    two = rows(right, roll(right));
  const hashes = Array.from(new Set([...one, ...two].map((s) => s.hash)));
  return (
    <div className="comparison">
      <div className="pair-head">
        {[left, right].map((item, i) => (
          <section key={item.id}>
            <Icon item={item} />
            <div>
              <small>
                {i ? "B" : "A"}　{identify(item)}
              </small>
              <h2>{item.name}</h2>
              <p>
                {itemStates(item)}
                {roll(item).length ? " · Preview" : ""}
              </p>
            </div>
          </section>
        ))}
      </div>
      <div className="line-title">
        <h3>Stat comparison</h3>
        <span>B − A · raw difference</span>
      </div>
      {hashes.map((hash) => {
        const x = one.find((s) => s.hash === hash),
          y = two.find((s) => s.hash === hash),
          s = (x ?? y)!;
        const delta =
          x && y && !x.unsupported && !y.unsupported
            ? y.value - x.value
            : undefined;
        return (
          <div key={hash} className="compare-stat">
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
      <div className="pair-perks">
        {[left, right].map((i) => (
          <section key={i.id}>
            {i.sockets
              .filter((s) => s.isVisible)
              .map((s) => {
                const p = choice(s, roll(i));
                return (
                  <div key={s.index} title={p.description ?? ""}>
                    <GameImage path={p.icon} />
                    <div>
                      <small>{labelSocket(s)}</small>
                      {p.name}
                    </div>
                  </div>
                );
              })}
          </section>
        ))}
      </div>
    </div>
  );
}
