import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import {
  abilityDraftFailure,
  openAbilityDraft,
  type AbilityDraftFailure,
} from "@/lib/planner/abilities/records";
import { loadLibrary } from "@/lib/planner/library";
import type { LibraryEntry } from "@/lib/planner/model";

export type Account = Pick<
  DestinyInventoryApiPayload,
  "membershipType" | "membershipId" | "characters"
>;
// An unsaved draft in the shape of a saved build, so the same rules find its
// gear again. The saved build it edits comes along as it was, because a copy that
// changed since must not be overwritten.
export type Working = { entry: LibraryEntry; build?: LibraryEntry };
// Stands in for the id of a saved build. It never reaches the library.
export const workingId = "draft";

class CopyError extends Error {
  constructor(readonly reason: "changed" | "unreadable" | "invalid") {
    super("Unsaved build: " + reason);
  }
}
export const copyFailure = (error: unknown): AbilityDraftFailure =>
  error instanceof CopyError ? error.reason : abilityDraftFailure(error);

// One optional copy per account and Guardian. A write first checks that the
// stored bytes are still the ones this handle knows.
export function openCopy(
  storage: Storage,
  { membershipType, membershipId, characters }: Account,
  guardian: string,
) {
  if (!membershipId || !characters.some((c) => c.id === guardian))
    throw new CopyError("invalid");
  const key =
    "d2bp:draft:v1:" +
    [membershipType, membershipId, guardian].map(encodeURIComponent).join(":");
  let expected = storage.getItem(key);
  function parse(raw: string): Working {
    const [entry, build, ...rest] = loadLibrary(raw);
    if (
      entry?.id !== workingId ||
      entry.character !== guardian ||
      (build && build.character !== guardian) ||
      rest.length
    )
      throw new CopyError("invalid");
    return { entry, build };
  }
  let value: Working | undefined;
  let unreadable = false;
  try {
    if (expected !== null) value = parse(expected);
  } catch {
    // The original bytes stay until the player replaces them.
    unreadable = true;
  }
  function write(next: string | null) {
    if (storage.getItem(key) !== expected) throw new CopyError("changed");
    if (next === null) storage.removeItem(key);
    else storage.setItem(key, next);
    expected = next;
    unreadable = false;
  }
  // Never clears first. Validation, the check and setItem can all fail.
  function replace({ entry, build }: Working) {
    const raw = JSON.stringify(build ? [entry, build] : [entry]);
    parse(raw);
    write(raw);
  }
  return {
    key,
    value,
    unreadable,
    replace,
    save(next: Working) {
      if (unreadable) throw new CopyError("unreadable");
      replace(next);
    },
    clear: () => write(null),
  };
}

// Earlier versions kept only the planned abilities. They count until the whole
// draft is stored, and go after that so they can't come back over it.
export function openLegacy(
  storage: Storage,
  account: Account,
  guardian: string,
) {
  const old = openAbilityDraft(storage, account, guardian);
  return {
    abilities: old.initial.status === "stored" ? old.initial.value : undefined,
    clear() {
      if (old.initial.status !== "stored") return;
      try {
        old.clear();
      } catch {
        // The draft is stored and wins. The next write tries again.
      }
    },
  };
}
