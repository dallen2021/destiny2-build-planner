import { equippedArmorStats, requiredStats, STATS } from "./model";
import { goalError } from "./goals";
import { search, type SolverRequest, type Result } from "./search";

// Check the original equipment before applying pins, exclusions or a trial
// swap. An unknown adjustment could also be a penalty. A zero fallback is
// useful for a preview but cannot prove that a target is reachable.
function baselineError({
  character,
  cls,
  items,
  draft,
  offset,
}: SolverRequest) {
  const error = goalError(draft);
  if (error) return error;
  if (
    offset.length !== STATS.length ||
    STATS.some((_, i) => !Number.isFinite(offset[i]))
  )
    return "Refresh inventory to verify your character stats before optimizing.";
  if (!character) return;
  const required = requiredStats(draft);
  const unknown = equippedArmorStats(character, cls, items).filter(
    (row, i) => row.armor === null && required.includes(i),
  );
  if (!unknown.length) return;
  const stats = unknown.map((row) => row.name).join(", ");
  const slots = [
    ...new Set(unknown.flatMap((row) => row.unverifiedSlots)),
  ].join(", ");
  return `Refresh inventory to verify ${stats} on your equipped armor (${slots}) before optimizing.`;
}

self.onmessage = ({ data }: MessageEvent<SolverRequest>) => {
  const error = baselineError(data);
  if (!error) return self.postMessage(search(data));
  const result: Result = { matches: [], complete: true, visited: 0, error };
  const trying =
    data.tryId && data.items.some((item) => item.id === data.tryId);
  self.postMessage(
    trying ? { withItem: result, without: result } : { withItem: result },
  );
};
