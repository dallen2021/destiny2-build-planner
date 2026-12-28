import { useCallback, useEffect, useRef, useState } from "react";
import {
  failure,
  type ItemActionFailure,
  type ItemActionResponse,
  type PopupStep,
} from "@/lib/destiny/action-contract";
import type {
  CharacterSummary,
  DestinyInventoryApiPayload,
} from "@/lib/destiny/inventory";
import {
  planGearAction,
  type GearActionTarget,
} from "@/lib/destiny/item-actions";
import type { Item } from "@/lib/planner/model";

// One in-game move at a time. Bungie confirms each step, and the inventory on
// screen changes only when Bungie's own copy of it does.

export type Snapshot = Pick<
  DestinyInventoryApiPayload,
  | "itemActions"
  | "membershipId"
  | "characters"
  | "items"
  | "partial"
  | "itemSpace"
  | "mintedAt"
>;
export type Move = {
  id: string;
  name: string;
  steps: PopupStep[];
  // The age of the inventory the plan was made from.
  since: string | null;
  // Steps Bungie said yes to.
  confirmed: number;
  failure?: ItemActionFailure;
  // "unsure" waits for the user, because the inventory does not show it yet.
  state: "sending" | "checking" | "unsure" | "settled";
};

// Bungie asks for calm between writes. DIM waits this long too.
export const gap = 100;
const pause = (ms: number) =>
  new Promise((done) => setTimeout(done, Math.min(ms, 2 ** 31 - 1)));

// Bungie sends more digits than a Date holds, so equal milliseconds compare
// by the rest of the fraction.
export function newer(next?: string | null, last?: string | null) {
  if (!next || !last) return false;
  const difference = Date.parse(next) - Date.parse(last);
  if (difference) return difference > 0;
  const digits = (s: string) =>
    (s.match(/\.(\d+)/)?.[1] ?? "").replace(/0+$/, "");
  return digits(next) > digits(last);
}

export async function send(step: PopupStep): Promise<ItemActionResponse> {
  try {
    const res = await fetch("/api/destiny/item-actions", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(step),
      // Longer than the server waits for Bungie.
      signal: AbortSignal.timeout(30_000),
    });
    const reply = await res.json();
    const retryAfter = reply?.retryAfter > 0 ? +reply.retryAfter : undefined;
    if (res.ok && reply?.ok === true) return { ok: true, retryAfter };
    const known =
      reply?.ok === false && typeof reply.code === "string"
        ? failure(reply.code, retryAfter)
        : undefined;
    if (typeof known?.message === "string") return known;
    return failure("unknown", retryAfter);
  } catch {
    // The request may have reached Bungie, so nothing is known.
    return failure("unknown");
  }
}

// Whether the inventory shows what a step was meant to do.
function shows(step: PopupStep | undefined, item: Item | undefined) {
  if (!step || !item) return false;
  const here = item.characterId === step.characterId;
  switch (step.action) {
    case "set-lock":
      return !item.missingState && item.state.locked === step.locked;
    case "transfer-to-vault":
      return item.location === "vault";
    case "equip":
      return here && item.isEquipped;
    default:
      return here && item.location === "carried";
  }
}

// Compares a finished move with an inventory that was read after it.
export function settle(move: Move, data?: Snapshot): Move {
  const { steps, confirmed, since } = move;
  const item = data?.items.find((i) => i.id === move.id);
  const seen = (count: number) =>
    !!data &&
    data.membershipId === steps[0].membershipId &&
    newer(data.mintedAt, since) &&
    shows(steps[count - 1], item);
  if (move.failure?.code === "unknown") {
    if (!seen(confirmed + 1)) return { ...move, state: "unsure" };
    const last = confirmed + 1 === steps.length;
    return {
      ...move,
      confirmed: confirmed + 1,
      state: "settled",
      failure: last
        ? undefined
        : { ...move.failure, message: "The rest of the move wasn’t sent." },
    };
  }
  // Bungie turned down the first step, so nothing moved.
  if (!confirmed) return { ...move, state: "settled" };
  return { ...move, state: seen(confirmed) ? "settled" : "unsure" };
}

const doing: Record<PopupStep["action"], (who: string) => string> = {
  "pull-postmaster": () => "Collecting from the Postmaster",
  "transfer-to-vault": () => "Sending to the vault",
  "transfer-to-character": (who) => "Moving to your " + who,
  equip: (who) => "Equipping on your " + who,
  "set-lock": () => "Changing the lock",
};
function did(step: PopupStep, who: string) {
  switch (step.action) {
    case "set-lock":
      return step.locked ? "Locked" : "Unlocked";
    case "transfer-to-vault":
      return "In the vault";
    case "equip":
      return "Equipped on your " + who;
    default:
      return "On your " + who;
  }
}
// What to tell the user, in one or two short sentences.
export function describe(move: Move, characters: CharacterSummary[]) {
  const { steps, confirmed, failure, state } = move;
  const who = (step: PopupStep) =>
    characters.find((c) => c.id === step.characterId)?.className ?? "Guardian";
  if (state === "sending") {
    const step = steps[Math.min(confirmed, steps.length - 1)];
    return (
      doing[step.action](who(step)) +
      (steps.length > 1
        ? " · Step " + (steps.indexOf(step) + 1) + " of " + steps.length
        : "") +
      "…"
    );
  }
  const last = steps[confirmed - 1];
  const place = last && did(last, who(last)) + ".";
  const wait =
    failure?.retryAfter && state === "checking"
      ? "Bungie asked for a " + failure.retryAfter + " second wait."
      : "";
  return [
    place,
    failure?.message,
    wait,
    state === "checking" && !failure && "Refreshing your inventory…",
    state === "unsure" &&
      !failure &&
      "Your inventory here hasn’t caught up yet.",
  ]
    .filter(Boolean)
    .join(" ");
}

export type Moves = {
  move?: Move;
  // Why no move can start now.
  busy?: string;
  start: (item: Item, target: GearActionTarget) => void;
  again: () => void;
  dismiss: () => void;
};
// reload returns the inventory it read, or nothing if that failed. hold keeps
// every reload off for as long as Bungie asked.
export function useMoves(
  data: Snapshot | undefined,
  reload: () => Promise<Snapshot | undefined>,
  hold: (ms: number) => void,
  reading: boolean,
): Moves {
  const [move, setMove] = useState<Move>();
  // Set at once, so a double click sends one move.
  const running = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const sending = move?.state === "sending";
  // Leaving halfway could strand an item in the vault.
  useEffect(() => {
    if (!sending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending]);

  const check = useCallback(
    async (done: Move) => {
      running.current = true;
      setMove({ ...done, state: "checking" });
      const latest = await reload();
      running.current = false;
      setMove(settle(done, latest));
    },
    [reload],
  );
  async function start(item: Item, target: GearActionTarget) {
    if (!data || running.current || reading || move?.state === "unsure") return;
    const plan = planGearAction({ data, itemId: item.id, target });
    if (!plan.ok || !plan.steps.length) return;
    running.current = true;
    let now: Move = {
      id: item.id,
      name: item.name,
      steps: plan.steps,
      since: data.mintedAt,
      confirmed: 0,
      state: "sending",
    };
    setMove(now);
    let delay = 0;
    for (const step of plan.steps) {
      if (now.confirmed) await pause(Math.max(gap, delay));
      if (!open.current) return;
      const reply = await send(step);
      delay = (reply.retryAfter ?? 0) * 1000;
      if (!reply.ok) {
        now = { ...now, failure: reply };
        break;
      }
      now = { ...now, confirmed: now.confirmed + 1 };
      setMove(now);
    }
    if (delay) {
      hold(delay);
      setMove({ ...now, state: "checking" });
      await pause(delay + 50);
    }
    if (open.current) await check(now);
  }
  const busy =
    move && move.state !== "settled"
      ? move.state === "unsure"
        ? "Check the last move first."
        : "Wait for the current move to finish."
      : reading
        ? "Your inventory is refreshing."
        : undefined;
  return {
    move,
    busy,
    start: (item, target) => void start(item, target),
    again: () => {
      if (move?.state === "unsure" && !running.current) void check(move);
    },
    dismiss: () => {
      if (!running.current) setMove(undefined);
    },
  };
}
