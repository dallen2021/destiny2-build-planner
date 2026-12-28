import type { ItemInstruction } from "./item-actions";

export type ItemActionsState = "off" | "reauth" | "ready";

// Positive decimal int64 strings only. Number coercion loses real instance IDs.
export function isDestinyId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[1-9]\d{0,18}$/.test(id) &&
    (id.length < 19 || id <= "9223372036854775807")
  );
}

export type ClientItemAction = ItemInstruction & { membershipId: string };
export type PopupStep = Exclude<ClientItemAction, { action: "equip-set" }>;

const messages = {
  off: "In-game item actions are off.",
  reauth: "Sign in with Bungie again to allow item actions.",
  account:
    "The selected Destiny account changed. Reload inventory before trying again.",
  invalid: "Check the item and Guardian, then try again.",
  location: "Go to orbit or a social space, then try again.",
  full: "There is no room at the destination.",
  equipped: "Equip something else in that slot first.",
  exotic:
    "An equipped item conflicts with this one. Check the Exotic limit for this gear type.",
  missing: "This item may have moved. Refresh inventory before trying again.",
  busy: "Bungie is busy. Try again shortly.",
  refused: "Bungie does not allow this action for this item.",
  partial:
    "Could not confirm the whole set. Refresh inventory before continuing.",
  unverified: "Inventory is incomplete. Refresh before moving gear.",
  unknown:
    "Could not confirm the action. Refresh inventory before trying again.",
};
export type ItemActionCode = keyof typeof messages;
export type EquipResult = { itemId: string; code: ItemActionCode | "ok" };
export type ItemActionFailure = {
  ok: false;
  code: ItemActionCode;
  message: string;
  retryAfter?: number;
  equipResults?: EquipResult[];
};
export type ItemActionResponse =
  | { ok: true; retryAfter?: number }
  | ItemActionFailure;

export function failure(
  code: ItemActionCode,
  retryAfter?: number,
): ItemActionFailure {
  return {
    ok: false,
    code,
    message: messages[code],
    ...(retryAfter ? { retryAfter } : {}),
  };
}
