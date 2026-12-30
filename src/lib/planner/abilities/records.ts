import { $ZodError } from "zod/v4/core";
import type { DestinyInventoryApiPayload } from "../../destiny/inventory";
import type { Draft } from "../model";
import type { AbilityDraft } from "./types";
import { readAbilityDraft, selection } from "./selection";
export { readAbilityDraft };

function parseSelection(input: unknown) {
  const result = selection(input);
  if (!result) throw new DraftError("invalid", "Invalid ability plan");
  return result;
}

export function withAbilityDraft(
  draft: Draft,
  next: AbilityDraft | null,
): Draft {
  return { ...draft, abilities: next === null ? null : parseSelection(next) };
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
  function read(): ReturnType<typeof readAbilityDraft> {
    if (expected === null) return { status: "none" };
    try {
      const value = parseSelection(JSON.parse(expected));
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
    const value = parseSelection(next);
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
