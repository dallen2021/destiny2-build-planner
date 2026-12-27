import {
  SLOTS,
  STATS,
  eligible,
  options,
  reportedStat,
  setName,
  type Draft,
  type Item,
  type Option,
  type Mod,
} from "./model";

export type Request = {
  items: Item[];
  draft: Draft;
  cls: number | null;
  offset: number[];
  excluded: string[];
  character?: string;
  tryId?: string;
};
type Pick = Option & { item: Item; set: string; exotic: boolean };
export type Match = {
  ids: string[];
  mods: Record<string, Mod[]>;
  stats: number[];
  missing: number;
  overflow: number;
  edits: number;
  moves: number;
  energy: number | null;
};
export type Result = {
  matches: Match[];
  complete: boolean;
  error?: string;
  visited: number;
};

const noCombination =
  "No legal combination. Check your set requirements, pins and Exotic slots.";

// A proof that the constraints cannot be met can happen before the first
// visit. Keep that outcome distinct from validation errors on the same wire.
export function searchBlocked(result: Result) {
  return !!result.error && result.error !== noCombination;
}

export function solve(
  { items, draft, cls, offset, excluded, character }: Request,
  budgetMs = 1600,
): Result {
  const start = performance.now();
  const result: Result = { matches: [], complete: true, visited: 0 };
  const fail = (error: string) => ({ ...result, error });
  const skips = new Set([...draft.excluded, ...excluded]);
  const eligibleItems = items.filter(
    (i) => i.kind === "armor" && eligible(i, cls) && !skips.has(i.id),
  );
  const pins = eligibleItems.filter((i) => draft.pins.includes(i.id));
  if (pins.length !== draft.pins.length)
    return fail(
      "A pinned item is missing, unverified or excluded. Check your inventory, pins and Slop tags.",
    );
  if (new Set(pins.map((i) => i.slotName)).size !== pins.length)
    return fail("Two pieces are pinned to the same slot.");
  if (pins.filter((i) => i.rarity === "Exotic").length > 1)
    return fail("Only one Exotic armor piece can be equipped.");
  const sets = Object.entries(draft.sets).filter(([, count]) => count > 0);
  const { targets, priority, ranking = "stat" } = draft;
  // Character-bound searches require real readings for each objective.
  // The standalone summary ranker also accepts legacy, name-only stats.
  const required = STATS.map((_, i) => i).filter(
    (i) => targets[i] > 0 || priority === i,
  );
  const valid = character
    ? eligibleItems.filter((item) =>
        required.every((i) => reportedStat(item, i) !== null),
      )
    : eligibleItems;
  const unchecked = pins.find((item) => !valid.includes(item));
  if (unchecked) {
    const missing = required
      .filter((i) => reportedStat(unchecked, i) === null)
      .map((i) => STATS[i]);
    return fail(
      `Refresh inventory to verify ${missing.join(", ")} on the pinned ${unchecked.slotName}.`,
    );
  }
  const edits = (r: Pick) =>
    r.mods.length + Number(draft.selected[r.item.slotName] !== r.item.id);
  const rank = (
    a: { edits: number; energy: number | null },
    b: { edits: number; energy: number | null },
  ) =>
    ranking === "edits"
      ? a.edits - b.edits
      : ranking === "energy"
        ? (b.energy ?? -1) - (a.energy ?? -1)
        : 0;

  function preference(v: Pick) {
    return (
      Math.min(200, v.stats[priority]) +
      v.stats.reduce((s, n, j) => s + Math.min(n, targets[j] / 5) * 2, 0)
    );
  }
  const groups = SLOTS.map((slot) => {
    const pin = pins.find((i) => i.slotName === slot);
    const pool = pin ? [pin] : valid.filter((i) => i.slotName === slot);
    const rows = pool.flatMap((item) =>
      options(item, draft.allowMods).map((o) => ({
        ...o,
        item,
        set: setName(item),
        exotic: item.rarity === "Exotic",
      })),
    );
    rows.sort(
      (a, b) =>
        rank(
          { edits: edits(a), energy: a.free },
          { edits: edits(b), energy: b.free },
        ) ||
        preference(b) - preference(a) ||
        a.mods.length - b.mods.length ||
        a.item.id.localeCompare(b.item.id),
    );
    return { slot, rows };
  }).sort((a, b) => a.rows.length - b.rows.length);
  const empty = groups.filter((g) => !g.rows.length);
  const incomplete = empty.filter((g) =>
    eligibleItems.some((i) => i.slotName === g.slot),
  );
  if (incomplete.length)
    return fail(
      "Refresh inventory to verify the required stats for " +
        incomplete.map((g) => g.slot).join(", ") +
        ".",
    );
  if (empty.length)
    return fail(
      "No eligible gear for " + empty.map((g) => g.slot).join(", ") + ".",
    );
  const remaining = groups.map((_, i) => groups.slice(i));
  const bounds = remaining.map((groups) =>
    STATS.map((_, j) =>
      groups.reduce(
        (sum, g) => sum + g.rows.reduce((mx, r) => Math.max(mx, r.stats[j]), 0),
        0,
      ),
    ),
  );
  const possible = remaining.map((groups) =>
    sets.map(
      ([name]) =>
        groups.filter((g) => g.rows.some((p) => p.set === name)).length,
    ),
  );
  const need = sets.map(([, n]) => n);
  const stack: Pick[] = [];
  const stats = offset.slice();
  const matches = result.matches;
  const compare = (a: Match, b: Match) =>
    a.missing - b.missing ||
    rank(a, b) ||
    Math.min(200, b.stats[priority]) - Math.min(200, a.stats[priority]) ||
    a.overflow - b.overflow ||
    a.edits - b.edits ||
    a.moves - b.moves ||
    (b.energy ?? 0) - (a.energy ?? 0) ||
    a.ids.join(",").localeCompare(b.ids.join(","));
  function visit(depth: number, hasExotic: boolean) {
    if (
      (++result.visited & 1023) === 0 &&
      performance.now() - start > budgetMs
    ) {
      result.complete = false;
      return;
    }
    const last = matches.length === 3 ? matches[2] : null;
    let missing = 0;
    const upper = bounds[depth];
    for (let j = 0; j < 6; j++)
      if (targets[j] > 0)
        missing += Math.max(0, targets[j] - stats[j] - (upper?.[j] ?? 0));
    if (
      last &&
      (missing > last.missing ||
        (ranking === "stat" &&
          missing === last.missing &&
          Math.min(200, stats[priority] + (upper?.[priority] ?? 0)) <
            Math.min(200, last.stats[priority])))
    )
      return;
    if (need.some((n, i) => n > (possible[depth]?.[i] ?? 0))) return;
    if (depth === groups.length) {
      const ids = stack.map((r) => r.item.id);
      const match: Match = {
        ids,
        stats: stats.slice(),
        missing,
        mods: Object.fromEntries(
          stack.filter((r) => r.mods.length).map((r) => [r.item.id, r.mods]),
        ),
        overflow: stats.reduce((sum, n) => sum + Math.max(0, n - 200), 0),
        edits: stack.reduce((sum, r) => sum + edits(r), 0),
        moves: stack.filter(
          (r) =>
            r.item.location === "vault" || r.item.characterId !== character,
        ).length,
        energy: stack.some((r) => r.free == null)
          ? null
          : stack.reduce((s, r) => s + r.free!, 0),
      };
      const prior = matches.findIndex((m) =>
        m.ids.every((id, i) => id === ids[i]),
      );
      if (prior !== -1) {
        if (compare(match, matches[prior]) >= 0) return;
        matches.splice(prior, 1);
      }
      matches.push(match);
      matches.sort(compare);
      if (matches.length > 3) matches.pop();
      return;
    }
    for (const row of groups[depth].rows) {
      if (hasExotic && row.exotic) continue;
      const idx = sets.findIndex(([s]) => s === row.set);
      if (idx >= 0) need[idx]--;
      for (let j = 0; j < 6; j++) stats[j] += row.stats[j];
      stack.push(row);
      visit(depth + 1, hasExotic || row.exotic);
      stack.pop();
      for (let j = 0; j < 6; j++) stats[j] -= row.stats[j];
      if (idx >= 0) need[idx]++;
      if (!result.complete) break;
    }
  }
  visit(0, false);
  if (result.complete && !matches.length) result.error = noCombination;
  return result;
}

export function search(req: Request) {
  const piece = req.items.find((i) => i.id === req.tryId);
  if (!piece) return { withItem: solve(req) };
  const draft = req.draft;
  const pins = draft.pins.filter((id) => id !== piece.id);
  const withItem = solve(
    { ...req, draft: { ...draft, pins: [...pins, piece.id] } },
    1100,
  );
  const without = solve(
    {
      ...req,
      excluded: [...req.excluded, piece.id],
      draft: { ...draft, pins },
    },
    1100,
  );
  return { withItem, without };
}
