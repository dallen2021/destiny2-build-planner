import * as z from "zod/mini";
import { $ZodError } from "zod/v4/core";
import type { DestinyInventoryApiPayload } from "../../destiny/inventory";
import type { Draft } from "../model";
import type { AbilityDraft } from "./types";

// Keep validation independent of the catalog. A new definition version or
// an aspect edit that put the draft over budget must remain recoverable.
const hash = z.uint32().check(z.positive());
const selection = z.strictObject({
  plan: z.strictObject({
    version: z.literal(1),
    manifestVersion: z.string().check(z.regex(/^\S+$/)),
    classType: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    subclassHash: hash,
    sockets: z.record(
      z.string().check(
        z.regex(/^(0|[1-9]\d*)$/),
        z.refine((s) => Number(s) <= 0x7fffffff),
      ),
      hash,
    ),
    artifact: z.optional(
      z.strictObject({
        artifactHash: hash,
        perkHashes: z.array(hash),
      }),
    ),
  }),
  simulateArtifact: z.optional(z.literal(true)),
  artifactPoints: z.optional(z.int32().check(z.nonnegative())),
}) satisfies z.ZodMiniType<AbilityDraft>;

type Stored =
  | { status: "none" }
  | { status: "unreadable" }
  | { status: "stored"; value: AbilityDraft };

export function readAbilityDraft({
  abilities,
}: Pick<Draft, "abilities">): Stored {
  if (abilities == null) return { status: "none" };
  const parsed = selection.safeParse(abilities);
  return parsed.success
    ? { status: "stored", value: parsed.data }
    : { status: "unreadable" };
}

export function withAbilityDraft(
  draft: Draft,
  next: AbilityDraft | null,
): Draft {
  return { ...draft, abilities: next === null ? null : selection.parse(next) };
}

// Omission by an older writer is not an instruction to delete a saved plan.
export function abilityWriteError(draft: Draft, before?: Draft) {
  if (draft.abilities === undefined && before?.abilities != null)
    return "The update would remove the saved ability plan.";
  if (readAbilityDraft(draft).status === "unreadable")
    return "The ability plan cannot be saved in this format.";
}

type DraftProblem = "changed" | "unreadable" | "invalid";
export type AbilityDraftFailure = DraftProblem | "full" | "unavailable";

class DraftError extends Error {
  constructor(
    readonly reason: DraftProblem,
    message: string,
  ) {
    super(message);
  }
}

// Classify the original failure. Another storage read can fail in its own
// right, or see a different tab's write instead of the record that failed.
export function abilityDraftFailure(error: unknown): AbilityDraftFailure {
  if (error instanceof DraftError) return error.reason;
  if (error instanceof $ZodError) return "invalid";
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    (error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  )
    return "full";
  return "unavailable";
}

// One optional working copy per account and Guardian. Saved builds travel in
// the library document itself, so replacing a build needs only one write.
export function openAbilityDraft(
  storage: Storage,
  account: Pick<
    DestinyInventoryApiPayload,
    "membershipType" | "membershipId" | "characters"
  >,
  characterId: string,
) {
  const { membershipType, membershipId, characters } = account;
  const guardian = characters.find((c) => c.id === characterId);
  if (
    !Number.isInteger(membershipType) ||
    !membershipId ||
    !characterId ||
    !guardian
  )
    throw new DraftError("invalid", "Select an account and Guardian first.");
  const { classType } = guardian;
  const key =
    "d2bp:abilities:v1:" +
    [membershipType, membershipId, characterId]
      .map(encodeURIComponent)
      .join(":");
  let expected = storage.getItem(key);
  function read(): Stored {
    if (expected === null) return { status: "none" };
    try {
      const value = selection.parse(JSON.parse(expected));
      if (value.plan.classType === classType)
        return { status: "stored", value };
    } catch {
      // Preserve the original bytes until an explicit replacement or clear.
    }
    return { status: "unreadable" };
  }
  function write(next: string | null) {
    if (storage.getItem(key) !== expected)
      throw new DraftError("changed", "Local ability draft changed");
    if (next === null) storage.removeItem(key);
    else storage.setItem(key, next);
    expected = next;
  }
  // Explicit recovery may replace an unreadable record. Never clear it
  // first: validation, the freshness check and setItem can all fail.
  function replace(next: AbilityDraft) {
    const value = selection.parse(next);
    if (value.plan.classType !== classType)
      throw new DraftError("invalid", "Wrong Guardian class");
    write(JSON.stringify(value));
  }
  return {
    key,
    initial: read(),
    replace,
    save(next: AbilityDraft) {
      if (read().status === "unreadable")
        throw new DraftError("unreadable", "Unreadable local ability draft");
      replace(next);
    },
    clear() {
      write(null);
    },
  };
}
