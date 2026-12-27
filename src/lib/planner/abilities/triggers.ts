import { choice, validRoll } from "../gear";
import { pendingMods } from "../library-records";
import { WEAPONS } from "../model";
import type { AbilityContext, Plug } from "./types";

// Each source carries public hashes from the actual draft. Keyword metadata
// alone does not distinguish "applies Scorch" from "requires Scorch".
export function triggers(
  selected: Record<number, Plug>,
  context: AbilityContext,
) {
  const plugs = Object.values(selected);
  function named(...names: string[]) {
    return plugs.filter((p) => names.includes(p.name)).map((p) => p.hash);
  }
  const role = (role: Plug["role"]) => plugs.find((p) => p.role === role)!;
  const grenade = role("grenade"),
    melee = role("melee"),
    superAbility = role("super");
  const weapons = (context.gear ?? []).filter((i) => i.kind === "weapon");
  // Absence is meaningful only when all three planned slots are known.
  const completeWeapons =
    weapons.length === WEAPONS.length &&
    WEAPONS.every((slot) =>
      weapons.some((w) => w.slotName === slot && w.family && !w.missingState),
    );
  const family = (...types: string[]) =>
    weapons
      .filter((w) => w.family && types.includes(w.family))
      .map((w) => w.itemHash);
  const damage = (...types: string[]) =>
    weapons
      .filter((w) => w.damageType.name && types.includes(w.damageType.name))
      .map((w) => w.itemHash);
  const traits = (context.gear ?? [])
    .filter(
      (w) =>
        w.kind === "weapon" ||
        (w.kind === "armor" &&
          w.slotName === "Helmet" &&
          w.classType === context.characterClass),
    )
    .flatMap((w) => {
      const mods = pendingMods(w, context.mods?.[w.id] ?? []);
      if (!mods || !validRoll(w, mods)) return [];
      return w.sockets.flatMap((s) => {
        if (!s.isEnabled || !s.isVisible) return [];
        const p = choice(s, mods);
        return p.isEnabled
          ? [{ item: w.itemHash, hash: p.plugHash, kind: w.kind }]
          : [];
      });
    });
  function from(kind: "weapon" | "armor", hashes: number[]) {
    return traits
      .filter((t) => t.kind === kind && hashes.includes(t.hash))
      .flatMap((t) => [t.item, t.hash]);
  }
  const trait = (...hashes: number[]) => from("weapon", hashes);
  // Manifest helmet mods, including the discounted variants. The old
  // ammo_perk definitions with the same names are explicitly deprecated.
  const ammoFinder = from("armor", [2595839237, 3775800797, 644105, 554409585]);
  function grenadeEffect(element: string, ...names: string[]) {
    const effects = named(...names);
    return grenade.element === element && effects.length
      ? [grenade.hash, ...effects]
      : [];
  }
  const scorch = [
    ...named("Knife Trick", "Incinerator Snap", "Celestial Fire", "Hellion"),
    ...named(
      "Incendiary Grenade",
      "Solar Grenade",
      "Fusion Grenade",
      "Firebolt Grenade",
      "Thermite Grenade",
      "Swarm Grenade",
      "Tripmine Grenade",
    ),
    ...trait(4293542123, 2675184851), // Incandescent
  ];
  const weaken = [
    ...named(
      "Snare Bomb",
      "Child of the Old Gods",
      "Shadowshot: Deadfall",
      "Shadowshot: Moebius Quiver",
    ),
    ...grenadeEffect("Void", "Echo of Undermining", "Facet of Dominance"),
    ...trait(1134488199, 2904194311), // Withering Gaze
  ];
  const jolt = [
    ...named(
      "Chain Lightning",
      "Lightning Surge",
      "Lethal Current",
      "Ascension",
      "Tempest Strike",
    ),
    ...grenadeEffect("Arc", "Spark of Shock", "Facet of Dominance"),
    ...trait(1720528630, 2173046394, 717070634, 3966416502), // Voltshot, Jolting Feedback
  ];
  const crystal = [
    ...named("Glacier Grenade"),
    ...trait(124408337, 1171887445),
  ]; // Headstone
  const freeze = named(
    "Coldsnap Grenade",
    "Duskfield Grenade",
    "Glacier Grenade",
    "Penumbral Blast",
    "Diamond Lance",
    "Frostpulse",
  );
  const suspend = named(
    "Shackle Grenade",
    "Ensnaring Slam",
    "Drengr's Lash",
    "The Wanderer",
  );
  const sever = [
    ...named("Threaded Spike", "Frenzied Blade"),
    ...trait(923806249, 3422796781),
  ]; // Slice
  const threadling = [
    ...named("Threadling Grenade", "Needlestorm", "Threaded Specter"),
    ...trait(102912326, 831391274),
  ]; // Hatchling
  const darkness = [
    ...freeze,
    ...suspend,
    ...sever,
    ...named("Arcane Needle", "Withering Blade", "Winter's Shroud"),
    ...trait(344235611, 2978966579),
  ];
  const light = [grenade, melee, superAbility]
    .filter(
      (p) =>
        ["Arc", "Solar", "Void"].includes(p.element ?? "") &&
        p.name !== "Healing Grenade",
    )
    .map((p) => p.hash);
  return {
    named,
    grenade,
    melee,
    superAbility,
    weaponEvidence: completeWeapons ? weapons.map((w) => w.itemHash) : [],
    ammoFinder,
    family,
    damage,
    trait,
    scorch,
    weaken,
    jolt,
    crystal,
    freeze,
    suspend,
    sever,
    threadling,
    darkness,
    light,
  };
}
export type Triggers = ReturnType<typeof triggers>;
