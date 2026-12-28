import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import type { AbilityDraft } from "@/lib/planner/abilities";
import {
  abilityDraftFailure,
  openAbilityDraft,
  readAbilityDraft,
} from "@/lib/planner/abilities/records";
import type { Draft } from "@/lib/planner/model";

type Account = Pick<
  DestinyInventoryApiPayload,
  "membershipType" | "membershipId" | "characters"
>;
type Copy = ReturnType<typeof openAbilityDraft>;
type Kind = ReturnType<typeof abilityDraftFailure>;
export type Trouble = {
  kind: Kind;
  // What is stored in place of this tab's plan, if anything.
  other?: "changed" | "unreadable";
};

const same = (a: AbilityDraft | null, b: AbilityDraft | null) =>
  JSON.stringify(a) === JSON.stringify(b);
const mine = (from: Draft) => {
  const read = readAbilityDraft(from);
  return read.status === "stored" ? read.value : null;
};
const stored = ({ initial }: Copy) =>
  initial.status === "stored" ? initial.value : null;

// Planned abilities that aren't in a saved build yet, one copy per Guardian on
// this device. Only an edit writes. Opening a page or a sync never does.
export function useAbilityCopies(
  account: Account,
  guardian: string,
  draft: Draft,
) {
  // The copy each Guardian writes to, and the plan this tab last knew in it.
  const held = useRef(
    new Map<string, { copy: Copy; value: AbilityDraft | null }>(),
  );
  // What was stored when the player was told about a problem. Replacing it
  // fails if something newer has arrived since, so that is never lost unseen.
  const noticed = useRef(new Map<string, Copy>());
  const [trouble, report] = useState<Trouble & { id: string }>();
  const fresh = (id: string) => openAbilityDraft(localStorage, account, id);
  function hold(id: string, copy: Copy, value: AbilityDraft | null) {
    held.current.set(id, { copy, value });
  }
  function settle(id: string) {
    noticed.current.delete(id);
    report((now) => (now?.id === id ? undefined : now));
  }
  function notice(id: string, kind: Kind) {
    try {
      const now = fresh(id);
      noticed.current.set(id, now);
      const plan = stored(now);
      report({
        id,
        kind,
        other:
          now.initial.status === "unreadable"
            ? "unreadable"
            : plan && !same(plan, held.current.get(id)?.value ?? null)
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
  const fail = (id: string, error: unknown) =>
    notice(id, abilityDraftFailure(error));
  // What was left for a Guardian. Call it once, before their first edit.
  function recall(id: string): AbilityDraft | undefined {
    try {
      const copy = fresh(id);
      hold(id, copy, stored(copy));
      return stored(copy) ?? undefined;
    } catch {
      // Storage is blocked. The first edit says so.
    }
  }
  function write(id: string, next: AbilityDraft | null) {
    try {
      const old = held.current.get(id);
      let copy = old?.copy;
      if (!copy) {
        if (!next) return;
        // Storage was blocked before. Don't write over a plan nobody has seen.
        copy = fresh(id);
        if (stored(copy) && !same(stored(copy), next))
          return notice(id, "changed");
      }
      if (next) copy.save(next);
      // Bytes nobody could read stay until the player replaces them.
      else if (old?.value || copy.initial.status !== "unreadable") copy.clear();
      hold(id, copy, next);
      settle(id);
    } catch (error) {
      fail(id, error);
    }
  }
  const changed = useEffectEvent((e: StorageEvent) => {
    const old = held.current.get(guardian);
    if (!old || (e.key && e.key !== old.copy.key)) return;
    try {
      const now = fresh(guardian);
      const plan = stored(now);
      if (plan && same(plan, mine(draft))) {
        hold(guardian, now, plan);
        settle(guardian);
      } else if (now.initial.status === "none") {
        hold(guardian, now, null);
        if (trouble?.id === guardian) notice(guardian, trouble.kind);
      } else notice(guardian, "changed");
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
    // Follows the abilities of a draft. Without a plan the copy goes.
    keep: (id: string, from: Draft) => write(id, mine(from)),
    drop: (id: string) => write(id, null),
    trouble: trouble?.id === guardian ? trouble : undefined,
    // Puts this tab's plan in place of the one the player was told about. It is
    // a single write, so what is stored survives when that fails.
    replace() {
      const next = mine(draft);
      const copy = noticed.current.get(guardian);
      if (!copy) return write(guardian, next);
      try {
        if (next) copy.replace(next);
        else copy.clear();
        hold(guardian, copy, next);
        settle(guardian);
      } catch (error) {
        fail(guardian, error);
      }
    },
    // The stored plan, for this tab to use from now on.
    take() {
      try {
        const copy = fresh(guardian);
        const plan = stored(copy);
        if (!plan) return notice(guardian, "changed");
        hold(guardian, copy, plan);
        settle(guardian);
        return plan;
      } catch (error) {
        fail(guardian, error);
      }
    },
    dismiss: () => report(undefined),
  };
}
