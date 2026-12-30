import {
  abilityCatalog as catalog,
  createPlan,
  type AbilityContext,
  type AbilityPlan,
  type Evaluation,
  type Plug,
  type Recommendation,
  type Role,
  type Socket,
} from "@/lib/planner/abilities";
import { observedSubclass } from "@/lib/planner/abilities/subclass";
import { slotted } from "@/lib/planner/abilities/socket-artifacts";
import { armorHashes, choice, order } from "@/lib/planner/gear";
import { SLOTS, STATS, type Item, type Mod } from "@/lib/planner/model";
import { unproven, type StatRows } from "./stat-check";

export type Issue = Evaluation["issues"][number];
export const roleNames: Record<Role, string> = {
  super: "Super",
  classAbility: "Class ability",
  movement: "Movement",
  melee: "Melee",
  grenade: "Grenade",
  transcendence: "Transcendence",
  transcendenceGrenade: "Transcendent grenade",
  aspect: "Aspect",
  fragment: "Fragment",
};
// Only a planning template until equipment confirms a specific artifact.
export const artifact = slotted[0];
export const withArtifact = (plan: AbilityPlan): AbilityPlan =>
  plan.artifact || !artifact
    ? plan
    : { ...plan, artifact: { artifactHash: artifact.hash, perkHashes: [] } };
export const freshPlan = (hash: number) => withArtifact(createPlan(hash));

// Prismatic mixes elements, so the Super's element doesn't describe it.
export function elementOf(hash: number) {
  const { sockets } = catalog.subclasses[hash];
  if (sockets.some((s) => s.role === "transcendence")) return "Prismatic";
  const main = sockets.find((s) => s.role === "super");
  return catalog.plugs[main?.choices[0] ?? 0]?.element ?? "";
}

// Bungie marks glyphs with bracketed words, often beside the same word.
export function describe(text?: string | null) {
  return (text ?? "")
    .replace(/\[(Disruption|Stagger|Shield-Piercing)\]\s*/g, "")
    .replace(/\[([^\]]+)\]\s*\1/g, "$1")
    .replace(/\[([^\]]+)\]\s*:/g, "$1:")
    .replace(/\[([^\]]+)\]/g, "$1")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

export function socketName({ sockets }: { sockets: Socket[] }, index: number) {
  const socket = sockets.find((s) => s.index === index);
  if (!socket) return "Unknown slot";
  const twins = sockets.filter((s) => s.role === socket.role);
  return (
    roleNames[socket.role] +
    (twins.length > 1 ? " " + (twins.indexOf(socket) + 1) : "")
  );
}

export const signed = (n: number) => (n > 0 ? "+" : "−") + Math.abs(n);
export const statIndex = (hash: number) =>
  armorHashes.findIndex((h) => h === hash);
export function statChanges(plug: Plug) {
  return plug.investments
    .map((i) => ({ ...i, index: statIndex(i.statHash) }))
    .filter((i) => i.index >= 0)
    .sort((a, b) => order.indexOf(a.index as 0) - order.indexOf(b.index as 0));
}
export const statText = (index: number, value: number) =>
  signed(value) + " " + STATS[index];

// Why an option can't go in this slot. Changing an aspect is always allowed,
// even if it leaves too many fragments. The user then picks which ones go.
export function blocked(
  plan: AbilityPlan,
  socket: Socket,
  hash: number,
  fragments: Evaluation["fragments"],
) {
  const current = plan.sockets[socket.index];
  if (current === hash) return "";
  if (
    Object.entries(plan.sockets).some(
      ([index, h]) => h === hash && +index !== socket.index,
    )
  )
    return "Already in another slot";
  if (socket.role !== "fragment" || !fragments) return "";
  const cost = catalog.plugs[hash].cost ?? 0;
  const freed = catalog.plugs[current]?.cost ?? 0;
  return cost > freed && fragments.used - freed + cost > fragments.capacity
    ? fragments.capacity
      ? "No fragment points left"
      : "Choose an aspect first"
    : "";
}

const plural = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");
export function explainIssue(
  issue: Issue,
  plan: AbilityPlan,
  { fragments, artifact: preview }: Evaluation,
): string {
  const sub = catalog.subclasses[plan.subclassHash];
  const name = catalog.plugs[issue.hash ?? 0]?.name ?? "This choice";
  const slot = sub && issue.index != null ? socketName(sub, issue.index) : "";
  switch (issue.code) {
    case "missing-choice":
      return "Choose a " + slot.toLowerCase().replace("super", "Super") + ".";
    case "invalid-plug":
      return name + " can’t go in " + slot + ". Choose another or remove it.";
    case "duplicate-plug":
      return name + " is in two slots. Remove one.";
    case "fragment-energy":
      return "These fragments can’t be combined. Remove one that doesn’t match.";
    case "fragment-overflow":
      return (
        "Your fragments need " +
        plural(fragments!.used, "point") +
        " and your aspects give " +
        fragments!.capacity +
        ". Remove " +
        plural(-fragments!.remaining, "fragment") +
        " or change an aspect."
      );
    case "artifact-slots":
      return "Those perks need the same limited sockets. Remove a pick from the more restricted groups.";
    case "tier-locked": {
      const tier = preview?.tiers.find((t) => t.tierHash === issue.tierHash);
      return (
        (tier?.title ?? "A tier") +
        " is locked. Pick " +
        (tier?.shortfall ?? "") +
        " more in earlier tiers, or remove its picks."
      );
    }
    case "over-budget":
      return (
        plural(preview!.pointsUsed, "perk") +
        " picked with " +
        plural(preview!.budget!, "point") +
        ". Remove " +
        -preview!.remaining! +
        " or raise your total."
      );
    case "invalid-budget":
      return "Total points must be a whole number, 0 or more.";
    case "hidden-perk":
    case "unknown-perk":
    case "duplicate-perk":
      return "One of your artifact picks isn’t available. Clear your picks to continue.";
    case "unknown-artifact":
    case "artifact-mismatch":
      return "This plan uses a different artifact. Reset it to continue.";
    case "stale-manifest":
      return "The ability catalog and the gear data are from different game versions. Ability planning returns after an update.";
    default:
      return "This ability plan can’t be read. Reset it to start again.";
  }
}
// The tab where a problem can be fixed.
export const issueTab = ({ code }: Issue) =>
  /tier|budget|perk|artifact/.test(code) ? "artifact" : "subclass";

export type Evidence = {
  hash: number;
  name: string;
  icon: string | null;
  kind: string;
  item?: Item;
};
// "245114.26.10.13.2000-1-bnet.66137" without the build details.
export const snapshot = catalog.version.split(".").slice(0, 4).join(".");
export const outdated = (version?: string) =>
  !!version && version !== catalog.version;

// Hashes are public definitions, so the plan's own gear explains them best.
export function evidenceFor({ gear = [], mods = {} }: AbilityContext) {
  const found = new Map<number, Evidence>();
  const add = (e: Evidence) => {
    if (!found.has(e.hash)) found.set(e.hash, e);
  };
  for (const item of gear) {
    add({ ...item, hash: item.itemHash, kind: item.slotName, item });
    for (const s of item.sockets) {
      const plug = choice(s, (mods[item.id] ?? []) as Mod[]);
      add({ ...plug, hash: plug.plugHash, kind: "On " + item.name });
    }
  }
  for (const plug of Object.values(catalog.plugs))
    add({ ...plug, kind: roleNames[plug.role] });
  for (const a of [...slotted, ...Object.values(catalog.artifacts)])
    for (const tier of a.tiers)
      for (const perk of tier.perks)
        add({ ...perk, kind: "Artifact · " + tier.title });
  for (const exotic of Object.values(catalog.exotics)) {
    add({ ...exotic, kind: "Exotic armor" });
    add({ ...exotic.intrinsic, kind: "On " + exotic.name });
  }
  return (hash: number): Evidence =>
    found.get(hash) ?? {
      hash,
      name: "Unknown perk",
      icon: null,
      kind: "Not in the catalog",
    };
}
export type Lookup = ReturnType<typeof evidenceFor>;

// The benefit comes last in the evidence, or before the gear that has it. An
// Exotic leads with itself.
export const subject = (r: Recommendation, find: Lookup) =>
  r.kind === "exotic"
    ? r.evidence[0]
    : ([...r.evidence].reverse().find((h) => !find(h).item) ??
      r.evidence[r.evidence.length - 1]);
export function headline(r: Recommendation, plan: AbilityPlan, find: Lookup) {
  const name = find(subject(r, find)).name;
  if (r.edit?.kind === "socket") {
    const next = find(r.edit.plugHash!).name;
    const now = plan.sockets[r.edit.index];
    return now === undefined ? "Add " + next : "Switch to " + next;
  }
  if (r.edit) return "Pick " + name;
  return name;
}

const key = (i: Issue) => [i.code, i.index, i.hash, i.tierHash].join(":");
// What one change does, worked out from two evaluations of the whole plan.
export function difference(before: Evaluation, after: Evaluation) {
  const old = new Set(before.issues.map(key));
  const now = new Set(after.issues.map(key));
  const conditional = (e: Evaluation) =>
    e.stats?.sources.filter((s) => s.conditional) ?? [];
  const same = (list: ReturnType<typeof conditional>, s: (typeof list)[0]) =>
    list.some((o) => o.plugHash === s.plugHash && o.statHash === s.statHash);
  const pick = (e: Evaluation, status: Recommendation["status"]) =>
    e.recommendations.filter((r) => r.status === status);
  const missing = (a: Recommendation[], b: Recommendation[]) =>
    a.filter((r) => !b.some((o) => o.id === r.id));
  // Advice stops while a plan has problems. That doesn't undo any synergy.
  const comparable = !before.issues.length && !after.issues.length;
  return {
    stats: order
      .map((index) => ({
        index,
        change:
          (after.stats?.unconditional[index] ?? 0) -
          (before.stats?.unconditional[index] ?? 0),
      }))
      .filter((s) => s.change),
    conditional: {
      gained: conditional(after).filter((s) => !same(conditional(before), s)),
      lost: conditional(before).filter((s) => !same(conditional(after), s)),
    },
    problems: after.issues.filter((i) => !old.has(key(i))),
    fixed: before.issues.filter((i) => !now.has(key(i))).length,
    pauses: !before.issues.length && after.issues.length > 0,
    synergies: comparable
      ? missing(pick(after, "planned"), pick(before, "planned"))
      : [],
    lost: comparable
      ? missing(pick(before, "planned"), pick(after, "planned"))
      : [],
    conflicts: comparable
      ? missing(pick(after, "mismatch"), pick(before, "mismatch"))
      : [],
    solved: comparable
      ? missing(pick(before, "mismatch"), pick(after, "mismatch"))
      : [],
  };
}

export type Totals = {
  // Armor plus the character's adjustment, which already includes the
  // equipped fragments. Only the difference to the plan is ever added.
  points: number[];
  rows: StatRows;
  gear: Item[];
};
export function plannedTotals(
  { stats }: Evaluation,
  { points, rows, gear }: Totals,
): (number | null)[] {
  const delta = stats?.adjustmentDelta;
  const whole = SLOTS.every((slot) => gear.some((i) => i.slotName === slot));
  return STATS.map((_, i) =>
    delta && whole && !unproven(rows, i) ? points[i] + delta[i] : null,
  );
}
export function equippedWarning(equipped: AbilityContext["equipped"]) {
  const problem =
    equipped &&
    observedSubclass(equipped.item, equipped.manifestVersion)?.problem;
  const sub = equipped && catalog.subclasses[equipped.item.itemHash];
  const slot =
    sub && problem?.index != null
      ? socketName(sub, problem.index)
      : "Equipped subclass";
  switch (problem?.code) {
    case "inactive":
      return slot + " couldn’t be verified as active in this sync.";
    case "unreadable":
      return (
        slot + " couldn’t be verified because the socket reading is missing."
      );
    case "invalid-plug":
      return (
        slot +
        " couldn’t be verified because the choice is outside its catalog."
      );
    case "unknown-socket":
      return "The equipped subclass has an extra socket outside the catalog.";
    case "duplicate-plug":
      return slot + " repeats another equipped choice.";
    case "fragment-overflow":
      return "Equipped fragments exceed the points granted by the synced aspects.";
    case "fragment-energy":
      return "The synced aspects and fragments have incompatible energy types.";
    default:
      return "Your equipped subclass couldn’t be verified from this sync.";
  }
}

export function whyNoTotals(
  { stats }: Evaluation,
  { rows, gear }: Totals,
  plan: AbilityPlan,
  equipped: AbilityContext["equipped"],
) {
  const worn = equipped?.item.itemHash;
  const other = worn !== plan.subclassHash && worn;
  switch (stats?.withheld) {
    case "invalid-plan":
      return "Fix this setup to see planned totals.";
    case "no-baseline":
      return "Your equipped subclass isn’t in this sync, so planned totals can’t be checked.";
    case "incompatible-baseline":
      return other
        ? "Planned totals need this subclass equipped in game. You have " +
            (catalog.subclasses[other]?.name ?? "another subclass") +
            " equipped."
        : outdated(equipped?.manifestVersion)
          ? "The ability catalog is from another game version than your gear, so planned totals are hidden."
          : equippedWarning(equipped) + " Planned totals are hidden.";
    case "conditional-change":
      return "This changes a fragment whose stats depend on a condition, so planned totals can’t be checked.";
  }
  if (!stats) return "Planned totals are unavailable.";
  if (SLOTS.some((slot) => !gear.some((i) => i.slotName === slot)))
    return "Choose all five armor pieces to see planned totals.";
  if (STATS.some((_, i) => unproven(rows, i)))
    return "Some of your current stats can’t be verified, so those totals are hidden.";
  return "";
}
