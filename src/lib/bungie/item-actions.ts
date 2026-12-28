import { z } from "zod";
import {
  failure,
  isDestinyId,
  type ClientItemAction,
  type EquipResult,
  type ItemActionCode,
  type ItemActionResponse,
  type ItemActionsState,
} from "../destiny/action-contract";
import type { StoredSession } from "../session/session";
import { BungieApiError } from "./client";
import { gameActionsEnabled } from "./config";

// A normal OAuth response may have no scope. Ready means the app may ask.
// Bungie enforces the actual grant on each endpoint.
export function itemActionsState(session: StoredSession): ItemActionsState {
  if (!gameActionsEnabled()) return "off";
  return session.itemActionsReauth ? "reauth" : "ready";
}

const id = z.string().refine(isDestinyId);
const base = { membershipId: id, characterId: id };
const schema = z.discriminatedUnion("action", [
  z.strictObject({
    ...base,
    action: z.enum([
      "transfer-to-vault",
      "transfer-to-character",
      "pull-postmaster",
    ]),
    itemId: id,
    itemReferenceHash: z.uint32().positive(),
    stackSize: z.int32().positive().optional(),
  }),
  z.strictObject({ ...base, action: z.literal("equip"), itemId: id }),
  z.strictObject({
    ...base,
    action: z.literal("set-lock"),
    itemId: id,
    locked: z.boolean(),
  }),
  z.strictObject({
    ...base,
    action: z.literal("equip-set"),
    itemIds: z
      .array(id)
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
]) satisfies z.ZodType<ClientItemAction>;

export function parseAction(input: unknown): ClientItemAction | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

// Exceptions.PlatformErrorCodes. Never reflect the upstream message, IDs,
// token errors or traces. A throttle delay by itself doesn't identify a failure.
const errors: Partial<Record<number, ItemActionCode>> = {
  99: "reauth",
  2108: "reauth",
  2111: "reauth",
  2115: "reauth",
  2119: "reauth",
  2120: "reauth",
  1634: "location",
  1671: "location",
  1637: "full",
  1642: "full",
  1656: "equipped",
  1641: "exotic",
  1623: "missing",
  1646: "missing",
  31: "busy",
  35: "busy",
  36: "busy",
  37: "busy",
  51: "busy",
  54: "busy",
  55: "busy",
  56: "busy",
  57: "busy",
  1672: "busy",
  1638: "refused",
  1639: "refused",
  1640: "refused",
  1655: "refused",
  1660: "refused",
  1663: "refused",
  1673: "refused",
  2105: "refused",
};

export function actionError(err: unknown) {
  if (!(err instanceof BungieApiError)) return failure("unknown");
  const code =
    typeof err.errorCode === "number" ? errors[err.errorCode] : undefined;
  return failure(
    code ??
      (err.status === 429
        ? "busy"
        : err.status === 401
          ? "reauth"
          : err.status === 403
            ? "refused"
            : "unknown"),
    err.retryAfter,
  );
}

export const actionHttpStatus = {
  off: 403,
  reauth: 401,
  account: 409,
  invalid: 400,
  location: 409,
  full: 409,
  equipped: 409,
  exotic: 409,
  missing: 409,
  busy: 429,
  refused: 403,
  partial: 409,
  unverified: 409,
  unknown: 502,
} satisfies Record<ItemActionCode, number>;

// EquipItems can ignore requested IDs. Require an exact one-to-one result
// and keep input order so callers can reconcile a partial or ambiguous set.
const bulk = z.object({
  equipResults: z.array(
    z.object({
      itemInstanceId: id,
      equipStatus: z.int32(),
    }),
  ),
});

export function actionOutcome(
  step: ClientItemAction,
  response: unknown,
  retryAfter?: number,
): {
  reply: ItemActionResponse;
  scopeDenied: boolean;
} {
  const success = { ok: true as const, ...(retryAfter ? { retryAfter } : {}) };
  if (step.action !== "equip-set") {
    // The outer envelope has already confirmed PlatformErrorCodes.Success.
    // The documented payload of each single-item operation is an int32.
    const valid = z.int32().safeParse(response).success;
    return {
      reply: valid ? success : failure("unknown", retryAfter),
      scopeDenied: false,
    };
  }
  const parsed = bulk.safeParse(response);
  if (!parsed.success)
    return { reply: failure("unknown", retryAfter), scopeDenied: false };
  const statuses = new Map<string, number | null>();
  const expected = new Set(step.itemIds);
  let unexpected = false;
  let scopeDenied = false;
  for (const { itemInstanceId, equipStatus } of parsed.data.equipResults) {
    if (!expected.has(itemInstanceId)) {
      unexpected = true;
      continue;
    }
    if (equipStatus === 2108) scopeDenied = true;
    statuses.set(
      itemInstanceId,
      statuses.has(itemInstanceId) ? null : equipStatus,
    );
  }
  const equipResults: EquipResult[] = step.itemIds.map((itemId) => {
    const status = statuses.get(itemId);
    const code =
      status === 1
        ? "ok"
        : status == null
          ? "unknown"
          : (errors[status] ?? "unknown");
    return { itemId, code };
  });
  const codes = new Set(equipResults.map((r) => r.code));
  if (!unexpected && codes.size === 1 && codes.has("ok"))
    return { reply: success, scopeDenied };
  const code = unexpected
    ? "unknown"
    : codes.size > 1
      ? "partial"
      : equipResults[0].code;
  return {
    reply: {
      ...failure(code === "ok" ? "unknown" : code, retryAfter),
      equipResults,
    },
    scopeDenied,
  };
}
