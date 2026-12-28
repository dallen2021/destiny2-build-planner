import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import type { AbilityDraft } from "@/lib/planner/abilities";
import {
  openAbilityDraft,
  readAbilityDraft,
} from "@/lib/planner/abilities/records";
import type { Draft } from "@/lib/planner/model";

type Account = Pick<
  DestinyInventoryApiPayload,
  "membershipType" | "membershipId" | "characters"
>;
export type Trouble = "changed" | "unreadable" | "full";

// Planned abilities that aren't in a saved build yet, one copy per Guardian on
// this device. Only an edit writes. Opening a page or a sync never does.
export function useAbilityCopies(
  account: Account,
  guardian: string,
  draft: Draft,
) {
  const open = useRef(new Map<string, ReturnType<typeof openAbilityDraft>>());
  const [trouble, report] = useState<{ id: string; kind: Trouble }>();
  function reopen(id: string) {
    const copy = openAbilityDraft(localStorage, account, id);
    open.current.set(id, copy);
    return copy;
  }
  // What was left for a Guardian. Call it once, before their first edit.
  function recall(id: string): AbilityDraft | undefined {
    try {
      const { initial } = reopen(id);
      return initial.status === "stored" ? initial.value : undefined;
    } catch {
      // Storage is blocked. Planning works without it.
    }
  }
  function write(id: string, next: AbilityDraft | null) {
    const copy = open.current.get(id);
    try {
      if (next) (copy ?? reopen(id)).save(next);
      // Bytes nobody could read stay until the user replaces them.
      else if (copy && copy.initial.status !== "unreadable") copy.clear();
      report((now) => (now?.id === id ? undefined : now));
    } catch (error) {
      try {
        const { status } = openAbilityDraft(localStorage, account, id).initial;
        report({
          id,
          kind:
            status === "unreadable"
              ? status
              : error instanceof DOMException
                ? "full"
                : "changed",
        });
      } catch {
        // Storage is blocked.
      }
    }
  }
  const mine = (from: Draft) => {
    const read = readAbilityDraft(from);
    return read.status === "stored" ? read.value : null;
  };
  const changed = useEffectEvent((e: StorageEvent) => {
    const copy = open.current.get(guardian);
    if (!copy || (e.key && e.key !== copy.key)) return;
    try {
      const { initial } = openAbilityDraft(localStorage, account, guardian);
      if (
        initial.status === "none" ||
        (initial.status === "stored" &&
          JSON.stringify(initial.value) === JSON.stringify(mine(draft)))
      )
        reopen(guardian);
      else report({ id: guardian, kind: "changed" });
    } catch {
      // Storage is blocked.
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
    trouble: trouble?.id === guardian ? trouble.kind : undefined,
    // Puts this tab's plan in place of whatever is stored now.
    replace() {
      try {
        const copy = reopen(guardian);
        copy.clear();
        reopen(guardian);
      } catch {
        // The write below reports it.
      }
      write(guardian, mine(draft));
    },
    take() {
      report(undefined);
      return recall(guardian);
    },
    dismiss: () => report(undefined),
  };
}
