import { equippedArmorStats, requiredStats, STATS } from "./model";
import { goalError } from "./goals";
import {
  search,
  type SolverRequest,
  type Result,
  type PausedSearches,
  type SearchSide,
} from "./search";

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

// One worker per submitted request. Only the user-selected side runs again.
// A fresh request, a closed result or a terminated worker drops the frontier.
let paused: PausedSearches = {};
let output: { withItem: Result; without?: Result } | undefined;
self.onmessage = ({
  data,
}: MessageEvent<SolverRequest | { resume: SearchSide }>) => {
  if ("resume" in data) {
    const side = data.resume;
    if (side !== "withItem" && side !== "without") return;
    const run = paused[side];
    if (!run || !output) return;
    output[side] = run();
    if (output[side].complete) delete paused[side];
    self.postMessage(output);
    return;
  }
  paused = {};
  output = undefined;
  const error = baselineError(data);
  if (!error) {
    output = search(data, paused);
    self.postMessage(output);
    return;
  }
  const result: Result = { matches: [], complete: true, visited: 0, error };
  const trying =
    data.tryId && data.items.some((item) => item.id === data.tryId);
  self.postMessage(
    trying ? { withItem: result, without: result } : { withItem: result },
  );
};
