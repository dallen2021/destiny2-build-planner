import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  withAbilityDraft,
  type AbilityDraftFailure,
} from "@/lib/planner/abilities/records";
import { sameDraft } from "@/lib/planner/library";
import type { LibraryEntry } from "@/lib/planner/model";
import {
  copyFailure,
  openCopy,
  openLegacy,
  type Account,
  type Working,
} from "./draft-record";

type Copy = ReturnType<typeof openCopy>;
type Legacy = ReturnType<typeof openLegacy>;
export type Trouble = {
  kind: AbilityDraftFailure;
  // What is stored in place of this tab's draft, if anything.
  other?: "changed" | "unreadable";
  latest?: Working;
  revised?: boolean;
};

const same = (a?: Working | null, b?: Working | null) =>
  a && b
    ? sameDraft(a.entry.draft, b.entry.draft) &&
      JSON.stringify(a.build) === JSON.stringify(b.build)
    : !a === !b;

// Vault Clean must also see unsaved gear in a different tab. Read the
// current copies without replacing any draft or acknowledging a conflict.
export function useVaultDrafts(
  { membershipId, membershipType, characters }: Account,
  enabled: boolean,
  edits: number,
) {
  const scope = useMemo(
    () =>
      enabled ? { membershipId, membershipType, characters, edits } : null,
    [enabled, membershipId, membershipType, characters, edits],
  );
  const [checked, setChecked] = useState<{
    scope: typeof scope;
    entries: LibraryEntry[];
    incomplete: boolean;
  }>();
  useEffect(() => {
    if (!scope) return;
    function readCopies() {
      if (!scope) return;
      const entries: LibraryEntry[] = [];
      let incomplete = false;
      for (const c of scope.characters) {
        try {
          const { value, unreadable } = openCopy(localStorage, scope, c.id);
          if (unreadable) incomplete = true;
          if (value) entries.push(value.entry);
        } catch {
          incomplete = true;
        }
      }
      setChecked({ scope, entries, incomplete });
    }
    function changed(event: StorageEvent) {
      if (!event.key || event.key.startsWith("d2bp:draft:v1:")) readCopies();
    }
    const id = setTimeout(readCopies, 0);
    window.addEventListener("storage", changed);
    return () => {
      clearTimeout(id);
      window.removeEventListener("storage", changed);
    };
  }, [scope]);
  return scope && checked?.scope === scope ? checked : undefined;
}

// The draft that isn't in a saved build yet, one copy per Guardian on this
// device. Only an edit writes. Opening a page or a sync never does.
export function useDraftCopies(
  account: Account,
  guardian: string,
  // The draft on screen, or null when it has nothing unsaved.
  current: Working | null,
) {
  // The copy each Guardian writes to, and the draft this tab last knew in it.
  const held = useRef(
    new Map<string, { copy: Copy; legacy?: Legacy; value?: Working | null }>(),
  );
  // Guardians with unsaved edits made in this tab. A tab that only shows a draft
  // has nothing to lose to another one, so it isn't warned.
  const edited = useRef(new Set<string>());
  // What was stored when the player was told about a problem. Replacing it
  // fails if something newer has arrived since, so that is never lost unseen.
  const noticed = useRef(new Map<string, Copy>());
  const [trouble, report] = useState<Trouble & { id: string }>();
  const fresh = (id: string) => openCopy(localStorage, account, id);
  function hold(id: string, copy: Copy, value?: Working | null) {
    held.current.set(id, { ...held.current.get(id), copy, value });
  }
  function settle(id: string) {
    noticed.current.delete(id);
    report((now) => (now?.id === id ? undefined : now));
  }
  function notice(
    id: string,
    kind: Trouble["kind"],
    next?: Working | null,
    reviewed = false,
  ) {
    try {
      const now = fresh(id);
      // The same edit can arrive before our write, even if the storage
      // event hasn't run. Adopt its handle, including the saved source.
      if (kind === "changed" && next && same(now.value, next)) {
        hold(id, now, now.value);
        return settle(id);
      }
      // A storage event can update the comparison, never the revision we
      // are allowed to replace. Only a failed explicit choice renews it.
      if (reviewed || !noticed.current.has(id)) noticed.current.set(id, now);
      report({
        id,
        kind,
        revised: reviewed && kind === "changed",
        latest: now.value,
        other: now.unreadable
          ? "unreadable"
          : now.value && !same(now.value, held.current.get(id)?.value)
            ? "changed"
            : undefined,
      });
    } catch {
      // Storage can't even be read. What the player was told still holds.
      report((now) => ({
        id,
        kind: "unavailable",
        other: now?.id === id ? now.other : undefined,
      }));
    }
  }
  const fail = (id: string, error: unknown) => notice(id, copyFailure(error));
  // What is stored for a Guardian. Planned abilities from an earlier version are
  // added to the draft they start with.
  function read(id: string, start: LibraryEntry) {
    const copy = fresh(id);
    const legacy = openLegacy(localStorage, account, id);
    const left: Working | undefined =
      copy.value ??
      (legacy.abilities && {
        entry: {
          ...start,
          draft: withAbilityDraft(start.draft, legacy.abilities),
        },
      });
    return { copy, legacy, left };
  }
  // Call it once for each Guardian, before their first edit.
  function recall(id: string, start: LibraryEntry) {
    try {
      const { copy, legacy, left } = read(id, start);
      held.current.set(id, { copy, legacy, value: copy.value });
      return left;
    } catch {
      // Storage is blocked. The first edit says so.
    }
  }
  function keep(id: string, next: Working | null) {
    if (next) edited.current.add(id);
    else edited.current.delete(id);
    const old = held.current.get(id);
    try {
      let copy = old?.copy;
      if (!copy) {
        if (!next) return settle(id);
        // Storage was blocked before. Don't write over a draft nobody has seen.
        copy = fresh(id);
        if (copy.value && !same(copy.value, next)) return notice(id, "changed");
      }
      if (next) copy.save(next);
      // Bytes nobody could read stay until the player replaces them.
      else if (old?.value || !copy.unreadable) copy.clear();
      hold(id, copy, next);
      old?.legacy?.clear();
      settle(id);
    } catch (error) {
      // Nothing is unsaved here, so another tab's draft just stays.
      if (!next && copyFailure(error) === "changed") settle(id);
      else notice(id, copyFailure(error), next);
    }
  }
  // Another tab can change what `left` finds. Reading it again takes a render.
  const [, again] = useState(0);
  const changed = useEffectEvent((e: StorageEvent) => {
    if (!e.key || e.key.startsWith("d2bp:")) again((n) => n + 1);
    const old = held.current.get(guardian);
    if (!old || (e.key && e.key !== old.copy.key)) return;
    try {
      const now = fresh(guardian);
      if (now.value && same(now.value, current)) {
        hold(guardian, now, now.value);
        settle(guardian);
      } else if (!now.value && !now.unreadable) {
        // A deletion also needs confirmation before a later edit here
        // may recreate the shared copy.
        if (current && edited.current.has(guardian))
          notice(guardian, "changed");
        else if (trouble?.id === guardian) notice(guardian, trouble.kind);
        else hold(guardian, now, null);
      } else if (edited.current.has(guardian)) notice(guardian, "changed");
    } catch {
      // Nothing was written, so nothing is lost. The next edit reports it.
    }
  });
  useEffect(() => {
    const listen = (e: StorageEvent) => changed(e);
    window.addEventListener("storage", listen);
    return () => window.removeEventListener("storage", listen);
  }, []);
  return {
    recall,
    // Follows the draft after an edit. With nothing unsaved the copy goes.
    keep,
    // What was left for another Guardian, only to look at.
    left(id: string, start: LibraryEntry) {
      try {
        return read(id, start).left;
      } catch {
        // Storage is blocked, so there are none.
      }
    },
    trouble: trouble?.id === guardian ? trouble : undefined,
    // Puts this tab's draft in place of the one the player was told about. It is
    // a single write, so what is stored survives when that fails.
    replace() {
      const copy = noticed.current.get(guardian);
      if (!copy) return keep(guardian, current);
      try {
        if (current) copy.replace(current);
        else copy.clear();
        hold(guardian, copy, current);
        held.current.get(guardian)?.legacy?.clear();
        settle(guardian);
      } catch (error) {
        notice(guardian, copyFailure(error), current, true);
      }
    },
    // The stored draft, for this tab to use from now on.
    take() {
      try {
        const copy = fresh(guardian);
        if (!copy.value) return notice(guardian, "changed");
        hold(guardian, copy, copy.value);
        settle(guardian);
        return copy.value;
      } catch (error) {
        fail(guardian, error);
      }
    },
    dismiss: () => settle(guardian),
  };
}
