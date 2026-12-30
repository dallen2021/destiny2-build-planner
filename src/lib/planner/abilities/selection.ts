import type { Draft } from "../model";
import type { AbilityDraft, ArtifactPlan } from "./types";

// This reader is shared by local storage, saved builds and the armor worker.
// Accept only the versioned choice fields. Keep validation independent of
// the current catalog so stale and over-budget plans can still be recovered.
function object(
  value: unknown,
  keys?: string[],
): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return !keys || Object.keys(value).every((k) => keys.includes(k));
}
function hash(n: unknown): n is number {
  return (
    typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 0xffffffff
  );
}

function artifact(value: unknown): ArtifactPlan | undefined {
  if (!object(value, ["artifactHash", "perkHashes"])) return;
  const { artifactHash, perkHashes } = value;
  if (!hash(artifactHash) || !Array.isArray(perkHashes)) return;
  const copy: number[] = [];
  for (const perk of perkHashes) {
    if (!hash(perk)) return;
    copy.push(perk);
  }
  return { artifactHash, perkHashes: copy };
}

export function selection(value: unknown): AbilityDraft | undefined {
  if (!object(value, ["plan", "simulateArtifact", "artifactPoints"])) return;
  const { plan, simulateArtifact, artifactPoints } = value;
  if (
    !object(plan, [
      "version",
      "manifestVersion",
      "classType",
      "subclassHash",
      "sockets",
      "artifact",
    ])
  )
    return;
  const { version, manifestVersion, classType, subclassHash } = plan;
  if (
    version !== 1 ||
    typeof manifestVersion !== "string" ||
    !/^\S+$/.test(manifestVersion) ||
    (classType !== 0 && classType !== 1 && classType !== 2) ||
    !hash(subclassHash) ||
    !object(plan.sockets)
  )
    return;

  const sockets: Record<number, number> = {};
  for (const [key, plug] of Object.entries(plan.sockets)) {
    // As with the saved record reader, never copy a prototype setter.
    if (key === "__proto__") continue;
    if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > 0x7fffffff || !hash(plug))
      return;
    sockets[Number(key)] = plug;
  }
  // Canonical order is part of the worker's selection freshness check.
  const result: AbilityDraft = {
    plan: { version, manifestVersion, classType, subclassHash, sockets },
  };
  if (Object.hasOwn(plan, "artifact")) {
    const parsed = artifact(plan.artifact);
    if (plan.artifact !== undefined && !parsed) return;
    result.plan.artifact = parsed;
  }
  if (Object.hasOwn(value, "simulateArtifact")) {
    if (simulateArtifact !== undefined && simulateArtifact !== true) return;
    result.simulateArtifact = simulateArtifact;
  }
  if (Object.hasOwn(value, "artifactPoints")) {
    if (
      artifactPoints !== undefined &&
      (typeof artifactPoints !== "number" ||
        !Number.isInteger(artifactPoints) ||
        artifactPoints < 0 ||
        artifactPoints > 0x7fffffff)
    )
      return;
    result.artifactPoints = artifactPoints;
  }
  return result;
}

export function readAbilityDraft({
  abilities,
}: Pick<Draft, "abilities">): Stored {
  if (abilities == null) return { status: "none" };
  const parsed = selection(abilities);
  return parsed
    ? { status: "stored", value: parsed }
    : { status: "unreadable" };
}

type Stored =
  | { status: "none" }
  | { status: "unreadable" }
  | { status: "stored"; value: AbilityDraft };
