// Navigation-local milestones for the browser Performance panel. No account,
// gear or timing data leaves the page. Record each milestone once per load.
type Milestone =
  | "hydrated"
  | "inventory-request"
  | "inventory-accepted"
  | "controls"
  | "gear-preload"
  | "outfit-ready"
  | "outfit-frame"
  | "outfit-fallback"
  | "background";

export function markStartup(step: Milestone) {
  const label = "d2:" + step;
  if (!performance.getEntriesByName?.(label, "mark").length)
    performance.mark?.(label);
}
