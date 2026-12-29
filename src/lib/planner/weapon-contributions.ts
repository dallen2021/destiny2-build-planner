import type {
  DestinyDefinitionBundle,
  DestinyItemDefinition,
  NormalizedSocket,
  NormalizedStat,
} from "../destiny/inventory";

type Scale = NonNullable<
  NonNullable<DestinyDefinitionBundle["statGroups"]>[number]["scaledStats"]
>[number];

// Investments are not display points (e.g. Cooling Efficiency starts at 40).
function displayed(scale: Scale, raw: number) {
  const points = scale.displayInterpolation;
  if (!points || points.length < 2 || !Number.isFinite(raw)) return;
  const x = Math.max(0, Math.min(raw, scale.maximumValue));
  if (x < points[0].value) return;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (b.value <= a.value) return;
    if (x <= b.value)
      return Math.round(
        a.weight +
          ((b.weight - a.weight) * (x - a.value)) / (b.value - a.value),
      );
  }
}

// The new masterwork's +10 and conditional zero can have the same hash.
// Apply the tier ONCE per listed stat. Old Adept +3s and catalysts differ.
function tiered(plug: DestinyItemDefinition) {
  const stats = plug.investmentStats;
  return (
    plug.plug?.uiPlugLabel === "masterwork" &&
    plug.plug.plugCategoryIdentifier?.includes(".weapons.masterworks.stat.") &&
    stats?.some((s) => !s.isConditionallyActive && s.value === 10) &&
    stats.some((s) => s.isConditionallyActive && s.value === 0)
  );
}

export function weaponContributions(
  stats: NormalizedStat[],
  definition: DestinyItemDefinition,
  defs: DestinyDefinitionBundle,
  sockets: NormalizedSocket[],
  masterworked: boolean,
  tier: number | null,
) {
  const scales =
    defs.statGroups?.[definition.stats?.statGroupHash ?? 0]?.scaledStats;
  if (!scales || !definition.investmentStats || !sockets.length) return;
  const active = sockets
    .filter((s) => s.isEnabled && s.plugHash)
    .map((s) => ({ socket: s, def: defs.inventoryItems[s.plugHash] }));
  if (active.some((p) => !p.def)) return;
  const mw = active.filter((p) => tiered(p.def));
  const eligible =
    masterworked &&
    mw.length === 1 &&
    tier != null &&
    Number.isInteger(tier) &&
    tier >= 1 &&
    tier <= 5
      ? tier
      : 0;
  for (const stat of stats) {
    const scale = scales.find((s) => s.statHash === stat.hash);
    if (!scale) continue;
    const initial = definition.investmentStats.filter(
      (s) => s.statTypeHash === stat.hash,
    );
    if (initial.some((s) => s.isConditionallyActive || s.value == null))
      continue;
    let raw = initial.reduce((n, s) => n + s.value!, 0);
    const plugs = new Map<number, number>();
    let bonus = 0,
      unknown = false;
    for (const p of active) {
      const entries = p.def.investmentStats?.filter(
        (s) => s.statTypeHash === stat.hash,
      );
      if (!entries?.length) continue;
      const target = mw[0] === p && eligible;
      if (
        entries.some(
          (s) =>
            s.value == null ||
            (s.isConditionallyActive && !(target && s.value === 0)),
        )
      ) {
        unknown = true;
        break;
      }
      const delta = entries.reduce((n, s) => n + s.value!, 0);
      raw += delta;
      if (target) bonus = eligible;
      if (delta || target)
        plugs.set(p.socket.index, delta + (target ? eligible : 0));
    }
    if (unknown || !plugs.size) continue;
    // Correct only a reading which exactly matches the independently rebuilt
    // pre-tier value. If Bungie includes it already we still explain the result.
    const before = displayed(scale, raw);
    raw += bonus;
    const total = displayed(scale, raw);
    if (
      total == null ||
      (stat.value !== total && (!bonus || stat.value !== before))
    )
      continue;
    if (total !== stat.value) {
      stat.reported = stat.value;
      stat.value = total;
    }
    if (bonus) stat.tierBonus = bonus;
    const sources: [number, number][] = [];
    for (const [index, delta] of plugs) {
      // Marginal change at the cap, matching DIM's per-plug comparison.
      const without = displayed(scale, raw - delta);
      if (without == null) {
        unknown = true;
        break;
      }
      if (total !== without) sources.push([index, total - without]);
    }
    if (!unknown && sources.length) {
      stat.sources = sources;
      if (raw > scale.maximumValue || raw < 0) stat.capped = true;
    }
  }
}
