import type { AbilityPlan } from "@/lib/planner/abilities";

// Ability plans live in memory only. Saved builds, the optimizer and the URL
// never see them. The points are the total artifact budget the user typed in.
export type Setup = { plan: AbilityPlan; points?: number };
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

// Typing a number is one step, however many digits it takes.
export function commit(
  from: Abilities,
  setup: Setup | null,
  typing = false,
): Abilities {
  return {
    setup,
    past:
      typing && from.typing
        ? from.past
        : [...from.past, from.setup].slice(-limit),
    typing,
  };
}
export function undo(from: Abilities): Abilities {
  const { past } = from;
  return past.length
    ? { setup: past[past.length - 1], past: past.slice(0, -1) }
    : from;
}
