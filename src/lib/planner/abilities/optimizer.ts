import type { DestinyInventoryApiPayload } from "../../destiny/inventory";
import { indexItemCopies } from "../../destiny/item-copies";
import type { Draft } from "../model";
import { evaluatePlan } from "./evaluate";
import { readAbilityDraft } from "./records";
import type { AbilitySource } from "./search-status";

// Evaluate on demand alongside the editor. The worker only needs a bound
// stat change, never the full ability catalog or raw account components.
export function abilitySource(
  data: Pick<
    DestinyInventoryApiPayload,
    "items" | "characters" | "manifestVersion" | "partial"
  >,
  characterId: string,
  draft: Draft,
): AbilitySource | undefined {
  const saved = readAbilityDraft(draft);
  if (saved.status !== "stored") return;
  if (data.partial || !characterId) return;
  const guardians = data.characters.filter((c) => c.id === characterId);
  const equipped = data.items.filter(
    (i) =>
      i.characterId === characterId &&
      i.isEquipped &&
      i.bucketHash === 3284755031,
  );
  if (guardians.length !== 1 || equipped.length !== 1) return;
  const { id, classType, stats, artifactProgress } = guardians[0];
  const item = equipped[0];
  if (
    classType == null ||
    classType === 3 ||
    item.classType !== classType ||
    item.location !== "equipped" ||
    !item.itemInstanceId ||
    item.id === "0" ||
    item.id !== item.itemInstanceId ||
    indexItemCopies(data.items).get(item.id) !== item
  )
    return;

  const { plan, artifactPoints, simulateArtifact } = saved.value;
  const {
    issues,
    stats: preview,
    artifact,
  } = evaluatePlan(plan, {
    characterClass: classType,
    equipped: { item, manifestVersion: data.manifestVersion },
    artifactProgress,
    artifactPoints,
    simulateArtifact,
  });
  const source = {
    character: { id, classType, stats },
    selection: JSON.stringify(saved.value),
  };
  if (issues.length)
    return {
      ...source,
      error:
        "Review your ability plan before optimizing (" + issues[0].code + ").",
    };
  if (artifact?.budget === null && artifact.pointsUsed > 0)
    return {
      ...source,
      error:
        "Refresh the equipped artifact or enter a manual budget before optimizing with artifact picks.",
    };
  if (!preview?.adjustmentDelta)
    return {
      ...source,
      error:
        preview?.withheld === "conditional-change"
          ? "The fragment change has conditional effects. Keep those fragments fixed to optimize."
          : "Refresh inventory to verify your equipped subclass and fragment stat change.",
    };
  return { ...source, adjustmentDelta: preview.adjustmentDelta };
}
