import * as z from "zod/mini";
import { artifactByHash, socketLayout, fitsSockets } from "./socket-artifacts";
import { abilityCatalog as catalog } from "./catalog";
import type {
  AbilityContext,
  ArtifactPlan,
  ArtifactProgress,
  Definition,
  Issue,
} from "./types";

type TierPreview = {
  tierHash: number;
  title: string;
  required: number;
  shortfall: number;
  perks: (Definition & {
    selected: boolean;
    /** null when account progress is unavailable. */
    active: boolean | null;
    state:
      | "hidden"
      | "locked"
      | "invalid"
      | "planned"
      | "available"
      | "unverified"
      | "no-slot"
      | "full";
  })[];
};
export type ArtifactPreview = {
  artifactHash: number;
  pointsUsed: number;
  budget: number | null;
  remaining: number | null;
  tiers: TierPreview[];
};

export function checkArtifact(
  plan: ArtifactPlan | undefined,
  {
    artifactPoints,
    artifactProgress: progress,
    simulateArtifact,
  }: AbilityContext,
): { issues: Issue[]; artifact: ArtifactPreview | null } {
  const issues: Issue[] = [];
  if (plan === undefined) return { issues, artifact: null };
  const def =
    plan && Number.isSafeInteger(plan.artifactHash)
      ? artifactByHash(plan.artifactHash)
      : null;
  if (!def) return { issues: [{ code: "unknown-artifact" }], artifact: null };
  if (
    !simulateArtifact &&
    progress &&
    progress.active.artifactHash !== def.hash
  )
    return { issues: [{ code: "artifact-mismatch" }], artifact: null };
  // A stored pre-sync budget must never override a later account reading
  // unless the player explicitly opted into a what-if simulation.
  const points = simulateArtifact
    ? artifactPoints
    : (progress?.artifactPoints ?? artifactPoints);
  if (!Array.isArray(plan.perkHashes))
    return { issues: [{ code: "invalid-plan" }], artifact: null };
  if (points !== undefined && (!Number.isSafeInteger(points) || points < 0))
    issues.push({ code: "invalid-budget" });
  const layout = socketLayout(def.hash);
  const enabled = !simulateArtifact ? progress?.enabled : undefined;
  const room = enabled?.length ?? layout?.slots.length;
  const budget =
    issues.length || points == null ? null : Math.min(points, room ?? points);
  const known = new Set(def.tiers.flatMap((t) => t.perks.map((p) => p.hash)));
  const selected = new Set<number>();
  for (const hash of plan.perkHashes) {
    if (!known.has(hash)) issues.push({ code: "unknown-perk", hash });
    else if (!simulateArtifact && progress && !progress.visible.includes(hash))
      issues.push({ code: "hidden-perk", hash });
    else if (selected.has(hash)) issues.push({ code: "duplicate-perk", hash });
    else selected.add(hash);
  }
  // A manual total cannot create an extra socket on a real template.
  // The legacy progression uses one point per pick only after cross-checking.
  if (
    layout &&
    selected.size <= (room ?? 0) &&
    !fitsSockets(layout, selected, enabled)
  )
    issues.push({ code: "artifact-slots" });
  if (budget !== null && selected.size > budget)
    issues.push({ code: "over-budget" });
  let spent = 0;
  const tiers: TierPreview[] = def.tiers.map((t) => {
    const shortfall = Math.max(0, t.required - spent);
    const picked = t.perks.filter((p) => selected.has(p.hash));
    // Spend only from reachable tiers. Input order must never let a tier
    // unlock itself, or let invalid picks unlock a subsequent tier.
    if (shortfall && picked.length)
      issues.push({ code: "tier-locked", tierHash: t.tierHash });
    if (!shortfall) spent += picked.length;
    return {
      tierHash: t.tierHash,
      title: t.title,
      required: t.required,
      shortfall,
      perks: t.perks.map((p) => ({
        ...p,
        selected: plan.perkHashes.includes(p.hash),
        active:
          progress?.active.artifactHash === def.hash
            ? progress.active.perkHashes.includes(p.hash)
            : null,
        state:
          !simulateArtifact && progress && !progress.visible.includes(p.hash)
            ? "hidden"
            : "locked",
      })),
    };
  });
  for (const tier of tiers)
    for (const perk of tier.perks) {
      if (perk.state === "hidden" || (tier.shortfall && !perk.selected))
        continue;
      perk.state = issues.length
        ? "invalid"
        : budget === null
          ? "unverified"
          : perk.selected
            ? "planned"
            : selected.size === budget
              ? "full"
              : layout &&
                  !fitsSockets(
                    layout,
                    new Set([...selected, perk.hash]),
                    enabled,
                  )
                ? "no-slot"
                : "available";
    }
  return {
    issues,
    artifact: {
      artifactHash: def.hash,
      tiers,
      pointsUsed: selected.size,
      budget,
      remaining: budget === null ? null : budget - selected.size,
    },
  };
}

// Narrow, optional adapters for already-fetched Bungie component fields. They
// neither request additional scopes nor expose unrelated account properties.
const hash = z.uint32().check(z.positive());
const profileSchema = z.object({
  artifactHash: hash,
  pointsAcquired: z.int32().check(z.nonnegative()),
});
const characterSchema = z.object({
  artifactHash: hash,
  pointsUsed: z.int32().check(z.nonnegative()),
  tiers: z.array(
    z.object({
      tierHash: hash,
      isUnlocked: z.boolean(),
      items: z.array(
        z.object({
          itemHash: hash,
          isActive: z.boolean(),
          isVisible: z.boolean(),
        }),
      ),
    }),
  ),
});
export function readArtifactProgress(
  profileProgressionArtifact: unknown,
  characterProgressionArtifact: unknown,
): ArtifactProgress | null {
  const profile = profileSchema.safeParse(profileProgressionArtifact);
  const character = characterSchema.safeParse(characterProgressionArtifact);
  if (!profile.success || !character.success) return null;
  const { artifactHash, pointsUsed, tiers } = character.data;
  const definition = catalog.artifacts[artifactHash];
  if (
    !definition ||
    profile.data.artifactHash !== artifactHash ||
    tiers.length !== definition.tiers.length
  )
    return null;
  const active: ArtifactPlan = { artifactHash, perkHashes: [] };
  const visible: number[] = [];
  for (const t of definition.tiers) {
    const reported = tiers.find((r) => r.tierHash === t.tierHash);
    if (!reported || reported.items.length !== t.perks.length) return null;
    for (const perk of t.perks) {
      const item = reported.items.find((i) => i.itemHash === perk.hash);
      if (!item) return null;
      if (item.isVisible) visible.push(item.itemHash);
      if (!item.isActive) continue;
      if (!reported.isUnlocked || !item.isVisible) return null;
      active.perkHashes.push(item.itemHash);
    }
  }
  const artifactPoints = profile.data.pointsAcquired;
  // Decline to infer a budget if this season's reporting contradicts the
  // one-point assumption or the snapshot's tier/item layout.
  if (
    pointsUsed !== active.perkHashes.length ||
    checkArtifact(active, { artifactPoints }).issues.length
  )
    return null;
  return { active, artifactPoints, visible };
}
