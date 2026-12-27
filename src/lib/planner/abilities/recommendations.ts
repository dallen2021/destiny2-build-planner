import { abilityCatalog as catalog } from "./catalog";
import { artifactLinks } from "./artifact-links";
import type { ArtifactPreview } from "./artifact";
import { triggers } from "./triggers";
import type {
  AbilityPlan,
  AbilityContext,
  Plug,
  Recommendation,
} from "./types";

// Re-review interactions against updated descriptions before enabling a new
// snapshot. Catalog/validation can update independently of these authored rules.
const reviewedVersion = "245114.26.10.13.2000-1-bnet.66137";

export function recommendations(
  plan: AbilityPlan,
  context: AbilityContext,
  selected: Record<number, Plug>,
  remaining: number,
  artifact: ArtifactPreview | null,
) {
  const result: Recommendation[] = [];
  if (plan.manifestVersion !== reviewedVersion) return result;
  const { sockets } = catalog.subclasses[plan.subclassHash];
  const t = triggers(selected, { ...context, characterClass: plan.classType });
  const { named, damage, grenade, melee, superAbility } = t;
  for (const item of context.gear ?? []) {
    if (item.kind !== "armor") continue;
    const armor = catalog.exotics[item.itemHash];
    if (!armor || armor.classType !== plan.classType) continue;
    const { intrinsic } = armor;
    const current = intrinsic.hash === 2731901711 ? grenade : superAbility;
    const compatible = (p: Plug) =>
      intrinsic.hash === 2731901711
        ? p.name === "Solar Grenade"
        : intrinsic.hash === 2663272110
          ? p.name.startsWith("Golden Gun:")
          : p.name === "Thundercrash";
    const slot = sockets.find((s) => s.role === current.role)!;
    const replacement = slot.choices.find((h) => compatible(catalog.plugs[h]));
    const matches = compatible(current);
    result.push({
      id: "exotic-" + armor.hash,
      kind: "exotic",
      status: matches ? "planned" : "mismatch",
      reason: intrinsic.description!,
      evidence: [armor.hash, intrinsic.hash, current.hash],
      ...(!matches && replacement
        ? { edit: { kind: "socket", index: slot.index, plugHash: replacement } }
        : {}),
    });
  }

  // A recommendation is one legal move from this draft. Do not silently
  // replace an aspect/fragment, or rely on another recommendation being accepted.
  function interaction(
    id: string,
    source: number[],
    target: number[],
    reason: string,
  ) {
    if (!source.length || !target.length) return;
    result.push({
      id,
      kind: "interaction",
      status: "planned",
      reason,
      evidence: [...new Set([...source, ...target])],
    });
  }
  function fragment(hash: number, source: number[]) {
    if (!source.length) return;
    const p = catalog.plugs[hash];
    if (!p?.description || p.role !== "fragment") return;
    const choices = sockets.filter(
      (s) => s.role === "fragment" && s.choices.includes(hash),
    );
    const active = choices.some((s) => selected[s.index]?.hash === hash);
    const free = choices.find((s) => !selected[s.index]);
    if (!active && (!free || p.cost! > remaining)) return;
    result.push({
      id: "fragment-" + hash,
      kind: "interaction",
      status: active ? "planned" : "suggested",
      reason: p.description,
      evidence: [...new Set([...source, hash])],
      ...(!active && free
        ? { edit: { kind: "socket", index: free.index, plugHash: hash } }
        : {}),
    });
  }

  // Solar. A knife that ignites an already scorched target is not a Scorch source.
  const knife = named("Weighted Throwing Knife");
  interaction(
    "scorch-knife",
    t.scorch,
    knife,
    "Hit a scorched target with Weighted Throwing Knife to ignite it.",
  );
  fragment(1051276349, t.scorch); // Ashes
  fragment(1051276351, t.scorch); // Searing
  const ignitions = named("Gunpowder Gamble");
  if (knife.length && t.scorch.length) ignitions.push(...t.scorch, ...knife);
  fragment(362132301, ignitions); // Blistering
  const knock = named("Knock 'Em Down");
  if (knock.length) fragment(362132288, [...knock, melee.hash]); // Torches
  const buffs = named("Ember of Torches", "Healing Grenade", "Ember of Mercy");
  fragment(362132300, buffs); // Solace
  if (buffs.length && damage("Solar").length)
    fragment(362132294, [...buffs, ...damage("Solar")]); // Empyrean
  // Arc and Void. Match grenade type even on mixed Prismatic kits.
  if (grenade.element === "Arc") fragment(1727069364, [grenade.hash]); // Shock
  if (grenade.element === "Void") fragment(2272984668, [grenade.hash]); // Undermining
  if (grenade.element === "Arc" || grenade.element === "Void")
    fragment(124726504, [grenade.hash]); // Dominance
  fragment(1727069363, t.jolt); // Ions
  fragment(1727069362, damage("Arc")); // Discharge
  interaction(
    "flow-state",
    t.jolt,
    named("Flow State"),
    "Defeat a jolted target to become amplified with Flow State.",
  );
  fragment(2661180601, t.weaken); // Harvest
  fragment(2661180603, named("Echo of Harvest")); // Starvation
  fragment(2661180600, damage("Void")); // Instability
  interaction(
    "repulsor",
    t.weaken,
    t.trait(776531651, 2541826827),
    "Defeat a weakened target with Repulsor Brace to gain an overshield.",
  );

  // Darkness and cross-element interactions.
  fragment(3469412975, t.crystal); // Shards
  fragment(3469412971, [...t.crystal, ...t.freeze]); // Fissures
  interaction(
    "iceflare",
    t.freeze,
    named("Iceflare Bolts"),
    "Shatter a frozen target to send Iceflare Bolts toward other targets.",
  );
  fragment(4208512218, t.suspend); // Mind
  fragment(3192552690, [...t.suspend, ...t.sever, ...named("Arcane Needle")]); // Continuity
  fragment(4208512211, t.threadling); // Evolution
  fragment(124726499, [...t.crystal, ...t.freeze, ...ignitions]); // Ruin
  if (t.darkness.length && t.light.length)
    fragment(2626922124, [...t.darkness, ...t.light]); // Courage
  fragment(2626922121, damage("Kinetic")); // Grace
  fragment(124726503, damage("Void", "Strand")); // Bravery

  if (artifact) result.push(...artifactLinks(artifact, t));
  const rank = { mismatch: 0, planned: 1, suggested: 2 };
  return result.sort((a, b) => rank[a.status] - rank[b.status]);
}
