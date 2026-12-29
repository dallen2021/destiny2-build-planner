import {
  failure,
  isDestinyId,
  type ItemActionFailure,
  type PopupStep,
} from "./action-contract";
import {
  isGearBucketHash,
  type DestinyInventoryApiPayload,
  type ItemLocation,
  type NormalizedDestinyItem,
} from "./inventory";
import { indexItemCopies } from "./item-copies";

export type ItemActionType =
  | "transfer-to-vault"
  | "transfer-to-character"
  | "equip"
  | "equip-set"
  | "pull-postmaster"
  | "set-lock";

export type ItemInstruction =
  | {
      action: "transfer-to-vault" | "transfer-to-character" | "pull-postmaster";
      characterId: string;
      itemId: string;
      itemReferenceHash: number;
      stackSize?: number;
    }
  | {
      action: "equip";
      characterId: string;
      itemId: string;
    }
  | {
      action: "equip-set";
      characterId: string;
      itemIds: string[];
    }
  | {
      action: "set-lock";
      characterId: string;
      itemId: string;
      locked: boolean;
    };

export type ItemActionRequest = ItemInstruction & { membershipType: number };
export type BungieItemActionCommand = {
  body: Record<string, boolean | number | string | string[]>;
  path: string;
};

export type ItemDropTarget = {
  characterId: string;
  location: Extract<ItemLocation, "carried" | "equipped" | "vault">;
};

export function buildDestinyItemActionCommand(
  request: ItemActionRequest,
): BungieItemActionCommand {
  switch (request.action) {
    case "transfer-to-vault":
    case "transfer-to-character":
      return {
        body: {
          characterId: request.characterId,
          itemId: request.itemId,
          itemReferenceHash: request.itemReferenceHash,
          membershipType: request.membershipType,
          stackSize: request.stackSize ?? 1,
          transferToVault: request.action === "transfer-to-vault",
        },
        path: "/Destiny2/Actions/Items/TransferItem/",
      };

    case "pull-postmaster":
      return {
        body: {
          characterId: request.characterId,
          itemId: request.itemId,
          itemReferenceHash: request.itemReferenceHash,
          membershipType: request.membershipType,
          stackSize: request.stackSize ?? 1,
        },
        path: "/Destiny2/Actions/Items/PullFromPostmaster/",
      };

    case "equip":
      return {
        body: {
          characterId: request.characterId,
          itemId: request.itemId,
          membershipType: request.membershipType,
        },
        path: "/Destiny2/Actions/Items/EquipItem/",
      };

    case "equip-set":
      return {
        body: {
          characterId: request.characterId,
          itemIds: request.itemIds,
          membershipType: request.membershipType,
        },
        path: "/Destiny2/Actions/Items/EquipItems/",
      };

    case "set-lock":
      return {
        body: {
          characterId: request.characterId,
          itemId: request.itemId,
          membershipType: request.membershipType,
          state: request.locked,
        },
        path: "/Destiny2/Actions/Items/SetLockState/",
      };
  }
}

// Destiny.TransferStatuses is a bitmask.
const EQUIPPED = 1;
const NO_ROOM = 4;
function isWorn(item: NormalizedDestinyItem) {
  return (
    item.isEquipped ||
    item.location === "equipped" ||
    Boolean((item.state.transferStatus ?? 0) & EQUIPPED)
  );
}
type MoveStep = Exclude<ItemInstruction, { action: "equip-set" | "set-lock" }>;
function movementSteps(
  item: NormalizedDestinyItem,
  target: ItemDropTarget,
): MoveStep[] {
  const itemId = item.itemInstanceId;
  const owner = item.characterId;
  if (
    !itemId ||
    itemId === "0" ||
    itemId !== item.id ||
    item.location === "catalog" ||
    isWorn(item) ||
    (item.location !== "vault" && !owner)
  )
    return [];

  const steps: MoveStep[] = [];
  const transfer = {
    itemId,
    itemReferenceHash: item.itemHash,
    stackSize: item.quantity,
  };
  if (item.location === "postmaster" && owner)
    steps.push({ ...transfer, action: "pull-postmaster", characterId: owner });

  // A Postmaster belongs to the original Guardian. Pull there first, then
  // follow exactly the carried -> vault -> receiving Guardian path.
  const characterId = target.characterId;
  const crossesVault =
    item.location === "vault" ||
    target.location === "vault" ||
    owner !== characterId;
  if (crossesVault && item.location !== "vault" && owner)
    steps.push({
      ...transfer,
      action: "transfer-to-vault",
      characterId: owner,
    });
  if (crossesVault && target.location !== "vault")
    steps.push({ ...transfer, action: "transfer-to-character", characterId });
  if (target.location === "equipped")
    steps.push({ action: "equip", itemId, characterId });
  return steps;
}

// Kept for the read-only legacy workspace. The popup uses planGearAction.
export function planItemDropTransaction({
  item,
  membershipType,
  target,
}: {
  item: NormalizedDestinyItem;
  membershipType: number;
  target: ItemDropTarget;
}): ItemActionRequest[] {
  return movementSteps(item, target).map((step) => ({
    ...step,
    membershipType,
  }));
}

export type GearActionTarget =
  | ItemDropTarget
  | { location: "lock"; characterId: string; locked: boolean };
type ActionInventory = Pick<
  DestinyInventoryApiPayload,
  | "itemActions"
  | "membershipId"
  | "characters"
  | "items"
  | "partial"
  | "itemSpace"
>;
type GearActionPlan = ItemActionFailure | { ok: true; steps: PopupStep[] };

// Plan from one inventory snapshot. No move, including an intermediate pull,
// is offered before all known destination and equipment checks pass.
export function planGearAction({
  data,
  itemId,
  target,
}: {
  data: ActionInventory;
  itemId: string;
  target: GearActionTarget;
}): GearActionPlan {
  if (data.itemActions === "reauth") return failure("reauth");
  if (data.itemActions !== "ready") return failure("off");
  const { membershipId, characters, items, itemSpace } = data;
  if (!isDestinyId(membershipId)) return failure("account");
  if (data.partial) return failure("unverified");
  const guardian = characters.find((c) => c.id === target.characterId);
  if (!guardian || !isDestinyId(guardian.id)) return failure("invalid");
  const item = indexItemCopies(items).get(itemId);
  if (
    !item ||
    !isDestinyId(itemId) ||
    item.itemInstanceId !== itemId ||
    item.location === "catalog"
  )
    return failure("missing");
  const slot = item.slot.hash;
  if (
    item.state.displayOnly ||
    (item.kind !== "armor" && item.kind !== "weapon") ||
    slot == null ||
    !isGearBucketHash(slot) ||
    item.quantity !== 1 ||
    !Number.isInteger(item.itemHash) ||
    item.itemHash < 1 ||
    item.itemHash > 0xffffffff
  )
    return failure("invalid");
  const owner = item.characterId;
  if (
    item.location !== "vault" &&
    (!isDestinyId(owner) || !characters.some((c) => c.id === owner))
  )
    return failure("unverified");

  if (target.location === "lock") {
    if (item.state.canLock !== true || item.missingState)
      return failure("refused");
    const characterId = item.location === "vault" ? guardian.id : owner!;
    return {
      ok: true,
      steps:
        item.state.locked === target.locked
          ? []
          : [
              {
                action: "set-lock",
                characterId,
                locked: target.locked,
                itemId,
                membershipId,
              },
            ],
    };
  }
  if (isWorn(item)) return failure("equipped");

  if (target.location === "equipped") {
    const blocking =
      item.rarity === "Exotic" &&
      items.find(
        (other) =>
          other.characterId === guardian.id &&
          other.isEquipped &&
          other.kind === item.kind &&
          other.rarity === "Exotic" &&
          other.slot.hash !== slot,
      );
    if (blocking)
      return {
        ...failure("exotic"),
        message:
          "Replace " +
          blocking.name +
          " first. Only one Exotic " +
          (item.kind === "armor" ? "armor piece" : "weapon") +
          " can be equipped.",
      };
    if (
      !item.state.canEquip ||
      (item.classType !== 3 &&
        item.classType !== guardian.classType &&
        !(item.kind === "weapon" && item.classType == null))
    )
      return failure("refused");
  }
  const steps = movementSteps(item, target);
  for (const step of steps) {
    if (step.action === "equip") continue;
    const space =
      step.action === "transfer-to-vault"
        ? itemSpace?.vault
        : itemSpace?.carried[step.characterId]?.[slot];
    if (space === 0) {
      const destination =
        step.action === "transfer-to-vault"
          ? "the vault"
          : "the " +
            item.slotName +
            " slot on your " +
            characters.find((c) => c.id === step.characterId)?.className;
      return {
        ...failure("full"),
        message: "Make room in " + destination + " first.",
      };
    }
    if ((item.state.transferStatus ?? 0) & NO_ROOM) return failure("full");
    if (space == null) return failure("unverified");
    if (step.action !== "pull-postmaster" && !item.state.canTransfer)
      return failure("refused");
  }
  return { ok: true, steps: steps.map((step) => ({ ...step, membershipId })) };
}
