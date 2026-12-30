import { armorHashes, game } from "../gear";
import { abilityCatalog as catalog } from "./catalog";
import type {
  AbilityPlan,
  AbilityContext,
  Edit,
  EquippedSnapshot,
  Issue,
  Plug,
  Subclass,
} from "./types";

export function createPlan(subclassHash: number): AbilityPlan {
  const subclass = catalog.subclasses[subclassHash];
  if (!subclass) throw new RangeError("Unknown subclass");
  return {
    version: 1,
    manifestVersion: catalog.version,
    classType: subclass.classType,
    subclassHash,
    sockets: Object.fromEntries(
      subclass.sockets.flatMap((s) =>
        s.initial === null ? [] : [[s.index, s.initial]],
      ),
    ),
  };
}

// Edits are previews. Re-evaluate the result, keeping e.g. excess fragments
// visible so the player chooses which ones to remove.
export function editPlan(plan: AbilityPlan, edit: Edit): AbilityPlan {
  if (edit.kind === "socket") {
    const sockets = { ...plan.sockets };
    if (edit.plugHash === null) delete sockets[edit.index];
    else sockets[edit.index] = edit.plugHash;
    return { ...plan, sockets };
  }
  if (!plan.artifact) throw new RangeError("Select an artifact first");
  const hashes = plan.artifact.perkHashes;
  const perkHashes = edit.selected
    ? hashes.includes(edit.perkHash)
      ? hashes
      : [...hashes, edit.perkHash]
    : hashes.filter((h) => h !== edit.perkHash);
  return { ...plan, artifact: { ...plan.artifact, perkHashes } };
}

export function checkHeader(
  plan: AbilityPlan,
  cls?: number,
): Issue["code"] | null {
  if (
    !plan ||
    plan.version !== 1 ||
    !Number.isSafeInteger(plan.subclassHash) ||
    !plan.sockets ||
    typeof plan.sockets !== "object" ||
    Array.isArray(plan.sockets)
  )
    return "invalid-plan";
  if (
    plan.manifestVersion !== catalog.version ||
    game.version !== catalog.version
  )
    return "stale-manifest";
  const sub = catalog.subclasses[plan.subclassHash];
  if (!sub) return "unknown-subclass";
  if (
    sub.classType !== plan.classType ||
    (cls !== undefined && sub.classType !== cls)
  )
    return "wrong-class";
  return null;
}
export function checkSockets(sub: Subclass, sockets: AbilityPlan["sockets"]) {
  const issues: Issue[] = [];
  const selected: Record<number, Plug> = {};
  const seen = new Set<number>();
  const energy = new Set<number>();
  let capacity = 0,
    used = 0;
  const fragments = sub.sockets.filter((s) => s.role === "fragment");
  for (const key of Object.keys(sockets)) {
    if (!sub.sockets.some((s) => String(s.index) === key))
      issues.push({ code: "unknown-socket", index: Number(key) });
  }
  for (const { index, role, choices } of sub.sockets) {
    const hash = sockets[index];
    if (hash === undefined) {
      if (role !== "aspect" && role !== "fragment")
        issues.push({ code: "missing-choice", index });
      continue;
    }
    if (!choices.includes(hash)) {
      issues.push({ code: "invalid-plug", index, hash });
      continue;
    }
    if (seen.has(hash)) {
      issues.push({ code: "duplicate-plug", index, hash });
      continue;
    }
    seen.add(hash);
    const plug = catalog.plugs[hash];
    selected[index] = plug;
    if (role === "aspect") capacity += plug.capacity!;
    if (role === "fragment") used += plug.cost!;
    if (plug.energyTypeHash !== undefined) energy.add(plug.energyTypeHash);
  }
  if (energy.size > 1) issues.push({ code: "fragment-energy" });
  if (used > capacity) issues.push({ code: "fragment-overflow" });
  return {
    issues,
    selected,
    fragments: {
      capacity,
      used,
      remaining: capacity - used,
      sockets: fragments.length,
    },
  };
}

// Read by socket index. An omitted unused fragment slot must not erase
// observed abilities. Only a proven baseline may contribute a stat delta.
export function observedSubclass(
  item: EquippedSnapshot["item"],
  manifestVersion: string,
) {
  const sub = catalog.subclasses[item.itemHash];
  if (
    !sub ||
    item.classType !== sub.classType ||
    !item.isEquipped ||
    item.bucketHash !== 3284755031 ||
    manifestVersion !== catalog.version ||
    !Array.isArray(item.sockets)
  )
    return null;
  const plan = createPlan(item.itemHash);
  plan.sockets = {};
  const byIndex = new Map(item.sockets.map((s) => [s.index, s]));
  if (byIndex.size !== item.sockets.length) return null;
  type Problem = {
    code: Issue["code"] | "inactive" | "unreadable";
    index?: number;
  };
  let problem: Problem | undefined;
  let spare: Problem | undefined;
  for (const s of sub.sockets) {
    const current = byIndex.get(s.index);
    byIndex.delete(s.index);
    if (current?.plugHash && s.empty.includes(current.plugHash)) continue;
    const index = s.index;
    if (current?.plugHash && !s.choices.includes(current.plugHash)) {
      problem ??= { code: "invalid-plug", index };
    } else if (current?.plugHash && current.isEnabled === true) {
      plan.sockets[index] = current.plugHash;
    } else {
      const issue: Problem = {
        code: current?.plugHash ? "inactive" : "unreadable",
        index,
      };
      // An inactive fragment left behind in a spare slot grants nothing.
      // Ignore it only if the active choices already spend every point.
      if (s.role === "fragment") spare ??= issue;
      else problem ??= issue;
    }
  }
  for (const extra of byIndex.values()) {
    if (extra.plugHash)
      problem ??= { code: "unknown-socket", index: extra.index };
  }
  const checked = checkSockets(sub, plan.sockets);
  problem ??= checked.issues[0];
  if (!checked.fragments.used || checked.fragments.remaining !== 0)
    problem ??= spare;
  return { plan, verified: !problem, problem };
}

export function readEquippedSubclass(
  item: EquippedSnapshot["item"],
  manifestVersion: string,
): AbilityPlan | null {
  const result = observedSubclass(item, manifestVersion);
  return result?.verified ? result.plan : null;
}

type Source = {
  index: number;
  plugHash: number;
  statHash: number;
  value: number;
  conditional: boolean;
};
function contributions(selected: Record<number, Plug>) {
  const sources: Source[] = Object.entries(selected).flatMap(([index, p]) =>
    p.investments.map((s) => ({
      ...s,
      index: Number(index),
      plugHash: p.hash,
    })),
  );
  const unconditional = armorHashes.map((hash) =>
    sources.reduce(
      (sum, s) => (s.statHash === hash && !s.conditional ? sum + s.value : sum),
      0,
    ),
  );
  return { sources, unconditional };
}
export type StatPreview = ReturnType<typeof contributions> & {
  /** Apply once to the original character adjustment, never to an earlier preview. */
  adjustmentDelta: number[] | null;
  withheld:
    | "invalid-plan"
    | "no-baseline"
    | "incompatible-baseline"
    | "conditional-change"
    | null;
};
export function previewStats(
  plan: AbilityPlan,
  checked: ReturnType<typeof checkSockets>,
  equipped: AbilityContext["equipped"],
): StatPreview {
  const preview = contributions(checked.selected);
  const withhold = (withheld: StatPreview["withheld"]): StatPreview => ({
    ...preview,
    adjustmentDelta: null,
    withheld,
  });
  if (checked.issues.length) return withhold("invalid-plan");
  if (!equipped) return withhold("no-baseline");
  const current = readEquippedSubclass(equipped.item, equipped.manifestVersion);
  // Each plan is read against its own socket layout. The catalog generator
  // verifies that subclass definitions have no additional base stats.
  if (!current || current.classType !== plan.classType)
    return withhold("incompatible-baseline");
  const old = checkSockets(
    catalog.subclasses[current.subclassHash],
    current.sockets,
  );
  const before = contributions(old.selected);
  const conditional = (s: Source[]) =>
    s
      .filter((i) => i.conditional)
      .map((i) => i.plugHash)
      .sort()
      .join(",");
  if (conditional(preview.sources) !== conditional(before.sources))
    return withhold("conditional-change");
  return {
    ...preview,
    adjustmentDelta: preview.unconditional.map(
      (value, i) => value - before.unconditional[i],
    ),
    withheld: null,
  };
}
