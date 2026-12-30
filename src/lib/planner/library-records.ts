import * as z from "zod/mini";
import { abilityWriteError } from "./abilities/records";
import { goalError } from "./goals";
import type { Item, LibraryEntry, Mod } from "./model";

const integer = (max: number) => z.int().check(z.nonnegative(), z.maximum(max));
const record = z.record(z.string(), z.string());
const schema = z.array(
  z.looseObject({
    id: z.string(),
    character: z.string(),
    saved: z.string(),
    names: record,
    hashes: z.record(z.string(), z.number()),
    version: z.string(),
    rules: z.number(),
    subclass: z.optional(z.string()),
    draft: z.looseObject({
      name: z.string(),
      selected: record,
      pins: z.array(z.string()),
      excluded: z.array(z.string()),
      targets: z.array(integer(200)).check(z.length(6)),
      priority: integer(5),
      priorities: z.optional(z.array(integer(6)).check(z.length(6))),
      exoticHash: z.optional(z.uint32().check(z.positive())),
      ranking: z.optional(z.enum(["stat", "edits", "energy"])),
      sets: z.record(z.string(), z.number()),
      allowMods: z.boolean(),
      mods: z.record(
        z.string(),
        z.array(z.looseObject({ index: z.number(), hash: z.number() })),
      ),
    }),
  }),
);
export function loadLibrary(value: string | null): LibraryEntry[] {
  const parsed = schema.parse(JSON.parse(value ?? "[]"));
  if (new Set(parsed.map((e) => e.id)).size !== parsed.length)
    throw Error("Duplicate saved build identifier");
  return parsed;
}

export function validItemHash(hash: number | undefined): hash is number {
  return (
    hash !== undefined &&
    Number.isInteger(hash) &&
    hash > 0 &&
    hash <= 0xffffffff
  );
}

// The saved plan includes installed perks and mods. They can stop appearing
// in the alternative pool after being applied. Only validate pending changes
// against that pool, while rejecting duplicate requests for the same socket.
export function pendingMods(item: Item, changes: Mod[]) {
  if (new Set(changes.map((m) => m.index)).size !== changes.length) return null;
  return changes.filter(
    (m) =>
      !item.sockets.some(
        (s) =>
          s.index === m.index &&
          s.plugHash === m.hash &&
          s.isVisible &&
          s.isEnabled &&
          validItemHash(m.hash),
      ),
  );
}

export function referenceIds(selected: Record<string, string>) {
  const selectedIds = new Set<string>();
  const repeated = new Set<string>();
  for (const id of Object.values(selected)) {
    if (selectedIds.has(id)) repeated.add(id);
    selectedIds.add(id);
  }
  return { selectedIds, repeated };
}

// Reads stay permissive so an incomplete older save is still available for
// recovery. Check both the proposed record and the last saved selections.
export function checkReferences(
  { draft, hashes, names }: Pick<LibraryEntry, "draft" | "hashes" | "names">,
  previous?: LibraryEntry,
) {
  const slots = new Set([
    ...Object.keys(draft.selected),
    ...Object.keys(previous?.draft.selected ?? {}),
  ]);
  const { selectedIds, repeated } = referenceIds(draft.selected);
  const unresolvedSlots = [...slots].filter((slot) => {
    const id = draft.selected[slot];
    if (!id || id === "0" || repeated.has(id)) return true;
    const hash = hashes[id];
    const prior = previous?.hashes[id];
    return (
      typeof names[id] !== "string" ||
      !names[id].trim() ||
      !validItemHash(hash) ||
      (prior !== undefined && prior !== hash)
    );
  });

  // Otherwise restore would silently drop these choices on the next open.
  const orphanedPins = draft.pins.some((id) => !selectedIds.has(id));
  const orphanedMods = Object.entries(draft.mods).some(
    ([id, choices]) => choices.length > 0 && !selectedIds.has(id),
  );
  const abilityError = abilityWriteError(draft, previous?.draft);
  const invalidGoals = goalError(draft);
  return {
    ok:
      !unresolvedSlots.length &&
      !orphanedPins &&
      !orphanedMods &&
      !abilityError &&
      !invalidGoals,
    ...(abilityError && { abilityError }),
    ...(invalidGoals && { goalError: invalidGoals }),
    unresolvedSlots,
    orphanedPins,
    orphanedMods,
  };
}

// Validate the exact serialized change before replacing the storage document.
// An unchanged older entry must not block editing or deleting another build.
export function validateLibraryWrite(
  before: string | null,
  after: string | undefined,
) {
  if (typeof after !== "string") throw Error("Missing saved build data");
  const old = new Map(loadLibrary(before).map((entry) => [entry.id, entry]));
  for (const entry of loadLibrary(after)) {
    const prior = old.get(entry.id);
    if (prior && JSON.stringify(prior) === JSON.stringify(entry)) continue;
    const check = checkReferences(entry, prior);
    if (check.abilityError) throw Error(check.abilityError);
    if (check.goalError) throw Error(check.goalError);
    if (check.unresolvedSlots.length)
      throw Error(
        "Cannot save unresolved gear in " + check.unresolvedSlots.join(", "),
      );
    if (check.orphanedPins)
      throw Error("Cannot save a pin on gear outside the draft");
    if (check.orphanedMods)
      throw Error("Cannot save changes on gear outside the draft");
  }
}
