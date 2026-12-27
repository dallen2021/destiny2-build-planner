import type { NormalizedDestinyItem } from "./inventory";

// Index before filtering for eligibility. A second sighting can be in a
// different location or have a conflicting ID. Preserve null for ambiguous
// copies so callers can distinguish them from absent copies.
export function indexItemCopies(items: readonly NormalizedDestinyItem[]) {
  const copies = new Map<string, NormalizedDestinyItem | null>();
  for (const item of items) {
    copies.set(item.id, copies.has(item.id) ? null : item);
    if (item.itemInstanceId && item.itemInstanceId !== item.id)
      copies.set(item.itemInstanceId, null);
  }
  return copies;
}
