import type { ArtifactPreview } from "./artifact";
import type { Triggers } from "./triggers";
import type { Recommendation } from "./types";

// Matched is evidence of a possible interaction, not a guarantee of uptime,
// Champion priority, mod cost or numerical change. Keep the exact perk text.
export function artifactLinks(
  artifact: ArtifactPreview,
  t: Triggers,
): Recommendation[] {
  const links: Recommendation[] = [];
  const perks = artifact.tiers.flatMap((t) => t.perks);
  const planned = (hash: number) =>
    perks.some((p) => p.hash === hash && p.state === "planned");
  const { named, family, damage, superAbility, melee } = t;
  function mismatch(hash: number, evidence: number[], reason: string) {
    if (!planned(hash) || !evidence.length) return;
    links.push({
      id: "artifact-" + hash,
      kind: "artifact",
      status: "mismatch",
      reason,
      evidence: [...evidence, hash],
    });
  }
  function link(
    hash: number,
    evidence: number[],
    champion?: Recommendation["champion"],
  ) {
    const perk = perks.find((p) => p.hash === hash);
    if (
      !evidence.length ||
      !perk?.description ||
      !(perk.state === "planned" || perk.state === "available")
    )
      return;
    links.push({
      id: "artifact-" + hash,
      kind: champion ? "champion" : "artifact",
      status: perk.selected ? "planned" : "suggested",
      reason: perk.description,
      evidence: [...new Set([...evidence, hash])],
      ...(champion ? { champion } : {}),
      ...(perk.selected
        ? {}
        : { edit: { kind: "artifact", perkHash: hash, selected: true } }),
    });
  }
  const snipers = family("Sniper Rifle");
  const machineGuns = family("Machine Gun");
  const bows = family("Combat Bow", "Bow");
  const fusions = family("Fusion Rifle", "Linear Fusion Rifle");
  const swords = family("Sword");
  const kinetic = damage("Kinetic");
  const arc = damage("Arc");

  function counter(
    hash: number,
    weapons: number[],
    champion: NonNullable<Recommendation["champion"]>,
    requires: string,
  ) {
    if (weapons.length) link(hash, weapons, champion);
    else
      mismatch(
        hash,
        t.weaponEvidence,
        "This " +
          champion +
          " counter requires " +
          requires +
          " in the planned loadout.",
      );
  }
  counter(4217417017, family("Hand Cannon"), "Barrier", "a Hand Cannon");
  counter(4217417018, snipers, "Barrier", "a Sniper Rifle");
  counter(4217417019, family("Pulse Rifle"), "Overload", "a Pulse Rifle");
  counter(4217417020, family("Submachine Gun"), "Overload", "a Submachine Gun");
  counter(
    4217417021,
    [...bows, ...family("Crossbow")],
    "Unstoppable",
    "a Bow or Crossbow",
  );
  counter(
    4217417022,
    fusions,
    "Unstoppable",
    "a Fusion Rifle or Linear Fusion Rifle",
  );
  counter(4217417023, machineGuns, "Barrier", "a Machine Gun");
  counter(3834273538, swords, "Unstoppable", "a Sword");
  link(2742146822, kinetic, "Unstoppable");
  const stuns = links
    .filter((l) => l.status === "planned")
    .flatMap((l) => l.evidence);
  link(2903198436, stuns);

  const elemental = damage("Arc", "Void");
  if (kinetic.length && elemental.length)
    link(3619040072, [...kinetic, ...elemental]);
  if (superAbility.element === "Arc" || superAbility.element === "Void")
    link(3619040075, [superAbility.hash]);
  else if (superAbility.element)
    mismatch(
      3619040075,
      [superAbility.hash],
      "Gravitic-Voltaic Charge requires an Arc or Void Super.",
    );
  const matching = superAbility.element ? damage(superAbility.element) : [];
  if (kinetic.length || matching.length)
    link(3619040076, [superAbility.hash, ...kinetic, ...matching]);
  link(3619040079, [...fusions, ...machineGuns]);
  link(3834273540, kinetic);
  link(3834273541, [...bows, ...snipers]);
  link(3834273537, machineGuns);
  link(3619040078, t.ammoFinder);
  // The activation conditions stay in the manifest text. A shared trigger
  // suggests a pairing without assuming that either effect is always up.
  link(3619040074, swords);
  link(3834273543, [...swords, ...(planned(2903198437) ? [2903198437] : [])]);
  if (planned(3834273543)) link(2903198437, [3834273543]);
  link(
    3834273536,
    named(
      "Echo of Cessation",
      "Spark of Volts",
      "Thread of Finality",
      "Facet of Defiance",
    ),
  );
  const precision = [...snipers, ...bows];
  if (precision.length && planned(3834273541))
    link(3619040077, [...precision, 3834273541]);
  link(2903198432, precision);
  link(2903198435, swords);
  link(2742146823, snipers);
  link(2742146816, swords);
  link(2742146821, arc);
  if (melee.element === "Arc") link(2742146818, [melee.hash]);
  const sticky = named("Flux Grenade", "Magnetic Grenade", "Fusion Grenade");
  if (sticky.length) link(2742146819, sticky);
  else
    mismatch(
      2742146819,
      [t.grenade.hash],
      "Sticker Shock requires a Flux, Magnetic or Fusion Grenade.",
    );

  // A second artifact effect can supply a condition only when already picked
  // and paired with a compatible source in this draft.
  const jolt = [...t.jolt];
  if (planned(2742146821) && arc.length) jolt.push(...arc, 2742146821);
  if (planned(2742146818) && melee.element === "Arc")
    jolt.push(melee.hash, 2742146818);
  link(2903198433, jolt);
  link(2903198438, [
    ...jolt,
    ...named("Flashbang Grenade", "Disorienting Blow"),
  ]);
  const buff = named(
    "Feed the Void",
    "Vanishing Step",
    "Echo of Starvation",
    "Shield Throw",
  );
  link(2903198434, buff);
  const weaken = [...t.weaken];
  if (planned(2903198434) && buff.length) weaken.push(...buff, 2903198434);
  link(3834273539, weaken);
  link(2742146817, weaken);
  return links;
}
