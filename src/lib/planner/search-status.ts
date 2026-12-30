import type { Result } from "./search";

export const noCombination =
  "No legal combination. Check your set requirements, pins and Exotic slots.";

// A proof that the constraints cannot be met can happen before the first
// visit. Keep that outcome distinct from validation errors on the same wire.
export function searchBlocked(result: Result) {
  return !!result.error && result.error !== noCombination;
}
