import type { AbilityPlan } from "@/lib/planner/abilities";
import {
  readAbilityDraft,
  withAbilityDraft,
} from "@/lib/planner/abilities/records";
import type { Draft } from "@/lib/planner/model";

// An edited plan belongs to the draft, so saving, undo and searches all use it.
// This only adds its own undo steps and what the user is still typing. The
// points are the total artifact budget the user typed in.
export type Setup = {
  plan: AbilityPlan;
  points?: number;
  simulateArtifact?: true;
  // Preserve an explicit "clear" across reloads without saving the default
  // empty template when only the subclass was edited.
  keepEmptyArtifact?: boolean;
};
// Without a setup the view follows the equipped subclass. The first edit pins
// the plan, so a later sync can't replace it.
export type Abilities = {
  setup: Setup | null;
  past: (Setup | null)[];
  typing?: boolean;
};
export type AbilityPlans = Record<string, Abilities>;
export type AbilityTab = "subclass" | "artifact" | "advice" | "stats";

export const untouched: Abilities = { setup: null, past: [] };
const limit = 60;

// Typing a number is one step, however many digits it takes. Its first digit
// starts a new step, so two visits to the field stay apart.
export function commit(
  from: Abilities,
  setup: Setup | null,
  typing?: "first" | "more",
): Abilities {
  return {
    setup,
    past:
      typing === "more" && from.typing
        ? from.past
        : [...from.past, from.setup].slice(-limit),
    typing: !!typing,
  };
}
export function undo(from: Abilities): Abilities {
  const { past } = from;
  return past.length
    ? { setup: past[past.length - 1], past: past.slice(0, -1) }
    : from;
}

// Don't persist a default template or a partially typed point total.
export function attach(draft: Draft, setup: Setup | null): Draft {
  if (!setup) return withAbilityDraft(draft, null);
  const { artifact, ...plan } = setup.plan;
  const { points } = setup;
  return withAbilityDraft(draft, {
    ...(setup.simulateArtifact && { simulateArtifact: true }),
    plan:
      artifact &&
      (artifact.perkHashes.length ||
        setup.keepEmptyArtifact ||
        setup.simulateArtifact ||
        points != null)
        ? { ...plan, artifact }
        : plan,
    ...(Number.isInteger(points) &&
      points! >= 0 &&
      points! <= 0x7fffffff && { artifactPoints: points }),
  });
}
const kept = (draft: Draft) => {
  const stored = readAbilityDraft(draft);
  return stored.status === "stored" ? JSON.stringify(stored.value) : "";
};
export const sameAbilities = (a: Draft, b: Draft) => kept(a) === kept(b);
// The draft decides. What was typed last only fills in what a draft can't hold.
export function attached(draft: Draft, memory = untouched): Abilities {
  const stored = readAbilityDraft(draft);
  if (stored.status !== "stored") return { ...memory, setup: null };
  if (memory.setup && sameAbilities(attach(draft, memory.setup), draft))
    return memory;
  const { plan, artifactPoints } = stored.value;
  return {
    ...memory,
    setup: {
      plan,
      points: artifactPoints,
      simulateArtifact: stored.value.simulateArtifact,
      keepEmptyArtifact: plan.artifact?.perkHashes.length === 0,
    },
  };
}
