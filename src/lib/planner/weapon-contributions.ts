import type {
  DestinyDefinitionBundle,
  DestinyItemDefinition,
  NormalizedItemState,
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

// Installed progress plugs, independent of the gear tier, weapon level and
// enhanced traits. Conflicting progress is not evidence of a specific tier.
const enhancementPlugs = new Map([
  [2728416798, 1],
  [2728416797, 2],
  [2728416796, 3],
]);
export function installedEnhancementTier(sockets: NormalizedSocket[]) {
  const installed = sockets.filter(
    (s) => s.isEnabled && enhancementPlugs.has(s.plugHash),
  );
  return installed.length === 1
    ? enhancementPlugs.get(installed[0].plugHash)
    : undefined;
}

export function weaponContributions(
  stats: NormalizedStat[],
  definition: DestinyItemDefinition,
  defs: DestinyDefinitionBundle,
  sockets: NormalizedSocket[],
  state: NormalizedItemState,
  tier: number | null,
) {
  if (!definition.investmentStats || !sockets.length || !stats.length) return;
  const scales =
    defs.statGroups?.[definition.stats?.statGroupHash ?? 0]?.scaledStats;
  if (!scales) return;
  const active = sockets
    .filter((s) => s.isEnabled && s.plugHash)
    .map((s) => ({ socket: s, def: defs.inventoryItems[s.plugHash] }));
  if (active.some((p) => !p.def)) return;
  const mw = active.filter((p) => tiered(p.def));
  const validTier =
    tier != null && Number.isInteger(tier) && tier >= 1 && tier <= 5 ? tier : 0;
  const eligible = state.masterworked && mw.length === 1 ? validTier : 0;
  // A crafted tiered frame can carry the bonus itself. Enhanced Adepts
  // depend on separate enhancement progress. Never infer that progress
  // from the tier or overwrite an uncorroborated crafted reading.
  const frames = active.filter(
    ({ def }) => def.plug?.plugCategoryIdentifier === "intrinsics",
  );
  const frame = frames.length === 1 ? frames[0] : undefined;
  const enhancement = state.enhancementTier ?? 0;
  // Some enhanced frames (including Heavy Burst) are labeled simply
  // "Intrinsic". Check the investment signature rather than the English label.
  const upgraded =
    !mw.length &&
    (state.crafted || state.enhanced) &&
    frame &&
    frame.def.investmentStats?.some(
      (s) => !s.isConditionallyActive && s.value === 10,
    ) &&
    frame.def.investmentStats.some(
      (s) => s.isConditionallyActive && s.value === 2,
    );
  const crafted = upgraded && !state.adept && !!validTier;
  const adept = upgraded && state.adept && enhancement > 0;
  const frameAdjustments = new Map<number, number>();
  // Index investments once per weapon. A plug can list a stat more than
  // once, and a conditional entry invalidates only that stat's breakdown.
  const base = new Map<number, number>();
  const unknown = new Set<number>();
  const deltas = new Map<number, Map<number, number>>();
  const boosted = new Set<number>();
  for (const {
    statTypeHash: hash,
    value,
    isConditionallyActive,
  } of definition.investmentStats) {
    if (hash == null) continue;
    if (isConditionallyActive || value == null) unknown.add(hash);
    else base.set(hash, (base.get(hash) ?? 0) + value);
  }
  for (const plug of active) {
    const target = eligible && mw[0] === plug;
    const intrinsic = (crafted || adept) && frame === plug;
    // Installed Adept mods mark even the standard +10 as conditional.
    // Resolve that requirement independently of the frame's bonus.
    const adeptMod =
      state.adept &&
      plug.def.isAdept === true &&
      plug.def.plug?.plugCategoryIdentifier === "v400.weapon.mod_guns";
    // Enhancement progress contains conditional placeholders for every
    // possible masterwork. Only the installed frame specifies which apply.
    if (enhancementPlugs.has(plug.socket.plugHash)) continue;
    for (const { statTypeHash: hash, value, isConditionallyActive } of plug.def
      .investmentStats ?? []) {
      if (hash == null) continue;
      if (
        value == null ||
        (isConditionallyActive &&
          !adeptMod &&
          !(target && value === 0) &&
          !(intrinsic && value === 2))
      ) {
        unknown.add(hash);
        continue;
      }
      if (!value && !target) continue;
      const plugs = deltas.get(hash) ?? new Map<number, number>();
      const index = plug.socket.index;
      let delta = (plugs.get(index) ?? 0) + value;
      if (intrinsic && !plugs.has(index)) {
        // Crafted frames gain tier on the primary and replace the secondary
        // +2 with tier. Adepts only change secondary investments, based on
        // enhancement progress (including the tiered Adept bonus).
        const extra = adept
          ? isConditionallyActive
            ? (enhancement >= 3 ? 2 : 1) + (validTier === 5 ? enhancement : 0)
            : 0
          : validTier - (isConditionallyActive ? value : 0);
        delta += extra;
        frameAdjustments.set(hash, extra);
      }
      if (target && !boosted.has(hash)) {
        delta += eligible;
        boosted.add(hash);
      }
      plugs.set(index, delta);
      deltas.set(hash, plugs);
    }
  }
  for (const stat of stats) {
    const plugs = deltas.get(stat.hash);
    if (!plugs || unknown.has(stat.hash)) continue;
    // A conditional masterwork lists stats from other weapon families too.
    if (stat.value === 0 && !base.has(stat.hash)) continue;
    const scale = scales.find((s) => s.statHash === stat.hash);
    if (!scale) continue;
    const intrinsic = frameAdjustments.get(stat.hash);
    const bonus = boosted.has(stat.hash) ? eligible : (intrinsic ?? 0);
    let raw = base.get(stat.hash) ?? 0;
    for (const delta of plugs.values()) raw += delta;
    // Correct only a reading which exactly matches the independently rebuilt
    // pre-tier value. If Bungie includes it already we still explain the result.
    const before = bonus ? displayed(scale, raw - bonus) : undefined;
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
    if (intrinsic !== undefined) stat.intrinsicBonus = intrinsic;
    else if (bonus) stat.tierBonus = bonus;
    const sources: [number, number][] = [];
    for (const [index, delta] of plugs) {
      // Marginal change at the cap, matching DIM's per-plug comparison.
      const without = displayed(scale, raw - delta);
      if (without == null) {
        sources.length = 0;
        break;
      }
      if (total !== without) sources.push([index, total - without]);
    }
    if (sources.length) {
      stat.sources = sources;
      if (raw > scale.maximumValue || raw < 0) stat.capped = true;
    }
  }
}
