import { z } from "zod";
import type { DestinyInventoryApiPayload } from "../../destiny/inventory";
import type { Draft } from "../model";
import type { AbilityDraft } from "./types";

// Keep validation independent of the catalog. A new definition version or
// an aspect edit that put the draft over budget must remain recoverable.
const hash = z.uint32().positive();
const selection = z.strictObject({
  plan: z.strictObject({
    version: z.literal(1),
    manifestVersion: z.string().regex(/^\S+$/),
    classType: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    subclassHash: hash,
    sockets: z.record(
      z
        .string()
        .regex(/^(0|[1-9]\d*)$/)
        .refine((s) => Number(s) <= 0x7fffffff),
      hash,
    ),
    artifact: z
      .strictObject({
        artifactHash: hash,
        perkHashes: z.array(hash),
      })
      .optional(),
  }),
  artifactPoints: z.int32().nonnegative().optional(),
}) satisfies z.ZodType<AbilityDraft>;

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
    throw Error("Select an account and Guardian first.");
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
      if (value.plan.classType === guardian?.classType)
        return { status: "stored", value };
    } catch {
      // Preserve the original bytes until an explicit clear.
    }
    return { status: "unreadable" };
  }
  function write(next: string | null) {
    if (storage.getItem(key) !== expected)
      throw Error("Local ability draft changed");
    if (next === null) storage.removeItem(key);
    else storage.setItem(key, next);
    expected = next;
  }
  return {
    key,
    initial: read(),
    save(next: AbilityDraft) {
      if (read().status === "unreadable")
        throw Error("Unreadable local ability draft");
      const value = selection.parse(next);
      if (value.plan.classType !== guardian.classType)
        throw Error("Wrong Guardian class");
      write(JSON.stringify(value));
    },
    clear() {
      write(null);
    },
  };
}
