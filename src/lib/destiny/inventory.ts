import { installedEnhancementTier, weaponContributions } from "../planner/weapon-contributions";
import { gameLoadouts, type GameLoadout } from "./loadout-read";
import { installedTracker } from "./tracker";
import type { ItemActionsState } from "./action-contract";
import type { ItemSpace } from "./item-space";
import { characterIds, enabledData } from "./profile-coverage";
import type { ArtifactProgress } from "../planner/abilities/types";

export type DestinyClassType = 0 | 1 | 2 | 3;

export type DestinyInventoryItem = {
  bucketHash?: number;
  itemHash: number;
  itemInstanceId?: string;
  isWrapper?: boolean;
  location?: number;
  lockable?: boolean;
  overrideStyleItemHash?: number;
  quantity?: number;
  state?: number;
  transferStatus?: number;
};

export type DestinyDisplayProperties = {
  description?: string;
  icon?: string;
  name?: string;
};

export type DestinyItemDefinition = {
  stats?: { statGroupHash?: number };
  classType?: DestinyClassType;
  collectibleHash?: number;
  displayProperties?: DestinyDisplayProperties;
  displaySource?: string;
  equippable?: boolean;
  equippingBlock?: {
    ammoType?: number;
    equipmentSlotTypeHash?: number;
    uniqueLabel?: string;
  };
  flavorText?: string;
  iconWatermark?: string;
  iconWatermarkFeatured?: string;
  iconWatermarkShelved?: string;
  inventory?: {
    bucketTypeHash?: number;
    maxStackSize?:number;
    tierType?: number;
    tierTypeHash?: number;
    tierTypeName?: string;
  };
  investmentStats?: {
    isConditionallyActive?: boolean;
    statTypeHash?: number;
    value?: number;
  }[];
  isAdept?: boolean;
  isWrapper?: boolean;
  isFeaturedItem?: boolean;
  isHolofoil?: boolean;
  itemCategoryHashes?: number[];
  itemSubType?: number;
  itemType?: number;
  itemTypeAndTierDisplayName?: string;
  itemTypeDisplayName?: string;
  plug?: {
    uiPlugLabel?: string;
    energyCost?: { energyCost?: number };
    plugCategoryHash?: number;
    plugCategoryIdentifier?: string;
  };
  screenshot?: string;
  secondaryIcon?: string;
  secondaryOverlay?: string;
  secondarySpecial?: string;
  setData?: {
    itemList?: { itemHash?: number }[];
    questLineName?: string;
    requireOrderedSetItemAdd?: boolean;
    setIsFeatured?: boolean;
  };
  sockets?: {
    intrinsicSockets?: { plugItemHash?: number }[];
    socketEntries?: {
      randomizedPlugSetHash?: number;
      reusablePlugItems?: { plugItemHash?: number }[];
      reusablePlugSetHash?: number;
      singleInitialItemHash?: number;
      socketTypeHash?: number;
    }[];
  };
};

export type DestinyStatDefinition = {
  displayProperties?: DestinyDisplayProperties;
  hash?: number;
  index?: number;
  statCategory?: number;
};

export type DestinyInventoryBucketDefinition = {
  enabled?: boolean;
  bucketOrder?: number;
  category?: number;
  displayProperties?: DestinyDisplayProperties;
  hash?: number;
  itemCount?: number;
  location?: number;
  scope?: number;
};

export type DestinyDamageTypeDefinition = {
  color?: {
    alpha?: number;
    blue?: number;
    green?: number;
    red?: number;
  };
  displayProperties?: DestinyDisplayProperties;
  hash?: number;
  transparentIconPath?: string;
};

export type DestinySandboxPerkDefinition = {
  displayProperties?: DestinyDisplayProperties;
  hash?: number;
};

export type DestinyEquipableItemSetDefinition = {
  displayProperties?: DestinyDisplayProperties;
  hash?: number;
  setItems?: number[];
  setPerks?: {
    requiredSetCount?: number;
    sandboxPerkHash?: number;
  }[];
};

export type DestinyDefinitionBundle = {
  loadoutNames?:Record<string,{name?:string}>;
  loadoutIcons?:Record<string,{iconImagePath?:string}>;
  statGroups?: Record<string,{scaledStats?:{statHash:number; maximumValue:number; displayAsNumeric:boolean; displayInterpolation?:{value:number;weight:number}[]}[]}>;
  buckets?: Record<string, DestinyInventoryBucketDefinition>;
  damageTypes?: Record<string, DestinyDamageTypeDefinition>;
  equipableItemSets?: Record<string, DestinyEquipableItemSetDefinition>;
  inventoryItems: Record<string, DestinyItemDefinition>;
  sandboxPerks?: Record<string, DestinySandboxPerkDefinition>;
  stats?: Record<string, DestinyStatDefinition>;
};

type DestinyItemInstanceComponent = {
  canEquip?: boolean;
  cannotEquipReason?: number;
  unlockHashesRequiredToEquip?: number[];
  damageType?: number;
  damageTypeHash?: number;
  energy?: {
    energyCapacity?: number;
    energyType?: number;
    energyUnused?: number;
    energyUsed?: number;
  };
  gearTier?: number;
  itemLevel?: number;
  primaryStat?: { value?: number };
  quality?: number;
};

type DestinyItemSocketComponent = {
  sockets?: {
    enableFailIndexes?: number[];
    isEnabled?: boolean;
    isVisible?: boolean;
    plugHash?: number;
  }[];
};

type DestinyItemReusablePlugComponent = {
  plugs?: Record<string, { plugItemHash?: number; canInsert?: boolean; enabled?: boolean }[]>;
};

export type DestinyProfileResponse = {
  profileProgression?: {
    disabled?: boolean;
    data?: { seasonalArtifact?: unknown };
  };
  characterProgressions?: {
    disabled?: boolean;
    data?: Record<string, { seasonalArtifact?: unknown }>;
  };
  characterLoadouts?: {
    disabled?:boolean;
    data?:Record<string,{loadouts?:{nameHash?:number;iconHash?:number;items?:{itemInstanceId?:string}[]}[]}>;
  };
  characters?: {
    disabled?: boolean;
    data?: Record<
      string,
      {
        characterId?: string;
        genderType?: number;
        classType?: DestinyClassType;
        emblemBackgroundPath?: string;
        light?: number;
        stats?: Record<string, number>;
      }
    >;
  };
  characterEquipment?: {
    disabled?: boolean;
    data?: Record<string, { items?: DestinyInventoryItem[] }>;
  };
  characterRenderData?: {
    disabled?: boolean;
    data?: Record<
      string,
      {
        peerView?: {
          equipment?: {
            itemHash?: number;
            dyes?: { channelHash?: number; dyeHash?: number }[];
          }[];
        };
      }
    >;
  };
  characterInventories?: {
    disabled?: boolean;
    data?: Record<string, { items?: DestinyInventoryItem[] }>;
  };
  itemComponents?: {
    plugObjectives?: {
      disabled?:boolean;
      data?: Record<string,{objectivesPerPlug?: Record<string,{objectiveHash?:number; progress?:number;visible?:boolean}[]>}>;
    };
    instances?: {
      disabled?: boolean;
      data?: Record<string, DestinyItemInstanceComponent>;
    };
    reusablePlugs?: {
      disabled?: boolean;
      data?: Record<string, DestinyItemReusablePlugComponent>;
    };
    sockets?: {
      disabled?: boolean;
      data?: Record<string, DestinyItemSocketComponent>;
    };
    stats?: {
      disabled?: boolean;
      data?: Record<
        string,
        {
          stats?: Record<string, { value?: number }>;
        }
      >;
    };
  };
  responseMintedTimestamp?: string;
  profileCurrencies?: {
    disabled?: boolean;
    data?: {
      items?: DestinyInventoryItem[];
    };
  };
  profileInventory?: {
    disabled?: boolean;
    data?: {
      items?: DestinyInventoryItem[];
    };
  };
};

export type NormalizedStat = {
  /** Installed socket index and its signed marginal display points. */
  sources?: [number,number][];
  tierBonus?: number;
  intrinsicBonus?: number;
  reported?: number;
  capped?: boolean;
  description?: string;
  icon?: string | null;
  maximum?: number;
  linear?: boolean;
  /** Intrinsic value before mod/masterwork contributions (armor only). */
  base?: number;
  display: "bar" | "number";
  hash: number;
  name: string;
  sortOrder: number;
  value: number;
};

export type CharacterSummary = {
  gameLoadouts?:GameLoadout[];
  /** Only present when both Bungie components agree with the catalog. */
  artifactProgress?: ArtifactProgress;
  genderType?: number;
  className: string;
  classType: DestinyClassType | null;
  emblemBackgroundPath: string | null;
  id: string;
  light: number | null;
  stats: NormalizedStat[];
};

export type ItemLocation = "account" | "catalog" | "equipped" | "carried" | "vault" | "postmaster";
export type GearLocation = ItemLocation;
export type ItemKind =
  | "weapon"
  | "armor"
  | "finisher"
  | "ghost"
  | "ship"
  | "vehicle"
  | "engram"
  | "consumable"
  | "currency"
  | "mod"
  | "quest"
  | "unknown";
export type NormalizedItemKind = ItemKind;

export type NormalizedBucket = {
  disabled?: true;
  hash: number | null;
  name: string;
  scope: "character" | "account" | "unknown";
};

export type NormalizedSlot = {
  hash: number | null;
  name: string;
  order: number;
};

export type NormalizedDamageType = {
  color: string | null;
  hash: number | null;
  icon: string | null;
  name: string | null;
};

export type NormalizedIconLayers = {
  background: string | null;
  featuredWatermark: string | null;
  ornamentWatermark: string | null;
  overlay: string | null;
  shelvedWatermark: string | null;
  watermark: string | null;
};

export type NormalizedPlug = {
  investments?: Record<number,number>;
  enhanced?: boolean;
  cost?: number;
  changes?: Record<string, number>;
  canInsert?: boolean;
  category: string | null;
  description: string | null;
  icon: string | null;
  index: number;
  isEnabled: boolean;
  isVisible: boolean;
  name: string;
  plugHash: number;
};

export type NormalizedSocket = NormalizedPlug & {
  role?: string;
  reusablePlugHashes: number[];
  reusablePlugs: NormalizedPlug[];
};

export type NormalizedPerk = NormalizedPlug;

export type NormalizedSetData = {
  itemCount: number;
  itemHashes: number[];
  name: string | null;
};

export type NormalizedItemState = {
  adept: boolean;
  canEquip: boolean;
  cannotEquipReason?: number;
  isWrapper?: boolean;
  notEquippable?: true;
  displayOnly?: true;
  missingEquipUnlock?: true;
  canTransfer: boolean;
  transferStatus?: number;
  crafted: boolean;
  enhanced: boolean;
  enhancementTier?: number;
  canLock?: boolean;
  locked: boolean;
  masterworked: boolean;
  tracked: boolean;
};

export type NormalizedDestinyItem = {
  tracker?: ReturnType<typeof installedTracker>;
  stackLimit?:number;
  art?: string | null;
  baseArt?: string | null;
  family?: string;
  flavor?: string;
  missingState?: boolean;
  renderHash?: number;
  appliedDyes?: number[];
  bucket: NormalizedBucket;
  bucketHash: number | null;
  characterId: string | null;
  className: string;
  classType: DestinyClassType | null;
  damageType: NormalizedDamageType;
  description: string | null;
  gearTier: number | null;
  icon: string | null;
  iconLayers: NormalizedIconLayers;
  id: string;
  isEquipped: boolean;
  itemHash: number;
  itemInstanceId: string | null;
  kind: ItemKind;
  location: ItemLocation;
  masterwork: NormalizedPlug | null;
  name: string;
  ornament: NormalizedPlug | null;
  perks: NormalizedPerk[];
  power: number | null;
  quantity: number;
  rarity: string | null;
  setData: NormalizedSetData | null;
  slot: NormalizedSlot;
  slotName: string;
  sockets: NormalizedSocket[];
  statTotal: number;
  stats: NormalizedStat[];
  state: NormalizedItemState;
  tier: string | null;
  weaponTier: number | null;
  inspector?: ItemInspectorExtras | null;
};

/**
 * Optional, richer inspector display data. Currently supplied by the preview
 * fixture; server-side population from the manifest + instance components is a
 * follow-up. The Command inspector renders each section only when present.
 */
export type ItemInspectorExtras = {
  ammoType?: string | null;
  energy?: { capacity: number; used: number } | null;
  archetype?: {
    name: string;
    description: string | null;
    icon?: string | null;
    primaryStat: string | null;
    secondaryStat: string | null;
  } | null;
  setBonus?: {
    name: string;
    equippedCount: number;
    requiredForFull: number;
    perks: { icon?: string | null; name?: string; description: string; requiredCount: number; active: boolean }[];
  } | null;
  shader?: { name: string; icon: string | null } | null;
  ornament?: { name: string; icon: string | null } | null;
  source?: string | null;
  acquired?: string | null;
  reason?: string | null;
  instanceNumber?: number | null;
};

export type NormalizedArmorItem = NormalizedDestinyItem & { kind: "armor" };
export type NormalizedWeaponItem = NormalizedDestinyItem & { kind: "weapon" };

export type CurrencySummary = {
  description?: string;
  icon: string | null;
  itemHash: number;
  name: string;
  quantity: number;
};

export type NormalizedDestinyInventory = {
  partial?: boolean;
  armor: NormalizedArmorItem[];
  characters: CharacterSummary[];
  currencies: CurrencySummary[];
  items: NormalizedDestinyItem[];
  postmasterItems: NormalizedDestinyItem[];
  postmasterSummary: {
    itemCount: number;
    quantity: number;
  };
  vaultSummary: {
    itemCount: number;
    capacity?:number;
  };
  weapons: NormalizedWeaponItem[];
};

// Keep advisory protection independent of the read-only loadout summary. If a character's loadouts cannot be read, withhold suggestions.
export function protectedLoadoutItems(profile: DestinyProfileResponse) {
  const characters = characterIds(profile);
  const data = enabledData(profile.characterLoadouts);
  if (!characters || !data || Object.keys(data).length !== characters.length)
    return null;

  const ids = new Set<string>();
  for (const character of characters) {
    const loadouts = data[character]?.loadouts;
    if (!Array.isArray(loadouts)) return null;
    for (const entry of loadouts) {
      if (!Array.isArray(entry?.items)) return null;
      for (const item of entry.items) {
        // A nonzero 64-bit ID must survive JSON parsing without rounding.
        const id: unknown = item?.itemInstanceId;
        if (id === "0" || id === 0) continue;
        if (typeof id !== "string" || !/^[1-9]\d*$/.test(id)) return null;
        ids.add(id);
      }
    }
  }
  return Array.from(ids);
}

export type DestinyInventoryApiPayload = NormalizedDestinyInventory & {
  loadoutItems?:string[]|null;
  definitionSource: "manifest" | "manifest+entity-fallback";
  fetchedAt: string;
  manifestDefinitionCount: number;
  manifestLanguage: string;
  manifestMissingDefinitionCount: number;
  manifestVersion: string;
  membershipDisplayName?: string;
  membershipId: string;
  membershipType: number;
  itemActions: ItemActionsState;
  mintedAt: string | null;
  itemSpace?: ItemSpace;
};

export const ARMOR_SLOT_BY_BUCKET_HASH: Record<number, string> = {
  3448274439: "Helmet",
  3551918588: "Gauntlets",
  14239492: "Chest",
  20886954: "Legs",
  1585787867: "Class Item",
};

export const WEAPON_SLOT_BY_BUCKET_HASH: Record<number, string> = {
  1498876634: "Kinetic Weapons",
  2465295065: "Energy Weapons",
  953998645: "Power Weapons",
};

const DESTINY_ITEM_TYPE_ARMOR = 2;
const DESTINY_ITEM_TYPE_WEAPON = 3;
const DESTINY_ITEM_TYPE_ENGRAM = 8;
const DESTINY_ITEM_TYPE_CONSUMABLE = 9;
const DESTINY_ITEM_TYPE_QUEST = 12;
const DESTINY_ITEM_TYPE_MOD = 19;

const ITEM_STATE_LOCKED = 1;
const ITEM_STATE_TRACKED = 2;
const ITEM_STATE_MASTERWORK = 4;
const ITEM_STATE_CRAFTED = 8;
const ITEM_STATE_ENHANCED = 32;

const ITEM_LOCATION_POSTMASTER = 4;
const TRANSFER_STATUS_CAN_TRANSFER = 0;

const CLASS_NAME_BY_TYPE: Record<number, string> = {
  0: "Titan",
  1: "Hunter",
  2: "Warlock",
  3: "Any",
};

export const ARMOR_3_STAT_NAME_BY_HASH: Record<string, string> = {
  "2996146975": "Weapons",
  "392767087": "Health",
  "1943323491": "Class",
  "1735777505": "Grenade",
  "144602215": "Super",
  "4244567218": "Melee",
};

const ARMOR_3_STAT_ORDER_BY_NAME: Record<string, number> = {
  Weapons: 1,
  Health: 2,
  Class: 3,
  Grenade: 4,
  Super: 5,
  Melee: 6,
};

const LEGACY_ARMOR_STAT_NAME: Record<string, string> = {
  Discipline: "Grenade",
  Intellect: "Super",
  Mobility: "Weapons",
  Recovery: "Class",
  Resilience: "Health",
  Strength: "Melee",
};

function isDefinitionBundle(
  definitions: Record<string, DestinyItemDefinition> | DestinyDefinitionBundle,
): definitions is DestinyDefinitionBundle {
  return "inventoryItems" in definitions;
}

function normalizeDefinitions(
  definitions: Record<string, DestinyItemDefinition> | DestinyDefinitionBundle,
): DestinyDefinitionBundle {
  return isDefinitionBundle(definitions)
    ? definitions
    : { inventoryItems: definitions };
}

export function getArmorStatDisplayName(
  hash: string,
  manifestName?: string,
): string {
  if (ARMOR_3_STAT_NAME_BY_HASH[hash]) {
    return ARMOR_3_STAT_NAME_BY_HASH[hash];
  }

  if (manifestName && LEGACY_ARMOR_STAT_NAME[manifestName]) {
    return LEGACY_ARMOR_STAT_NAME[manifestName];
  }

  return manifestName?.trim() || "Unknown Stat";
}

function getClassName(classType: DestinyClassType | null | undefined): string {
  return classType == null ? "Unknown" : (CLASS_NAME_BY_TYPE[classType] ?? "Unknown");
}

function getByHash<T>(
  definitions: Record<string, T> | undefined,
  hash: number | null | undefined,
): T | null {
  if (hash == null) {
    return null;
  }

  return definitions?.[hash] ?? null;
}

function getInventoryDefinition(
  definitions: DestinyDefinitionBundle,
  itemHash: number,
): DestinyItemDefinition | null {
  return getByHash(definitions.inventoryItems, itemHash);
}

function getBucketHash(
  item: DestinyInventoryItem,
  definition: DestinyItemDefinition,
): number | null {
  return item.bucketHash ?? definition.inventory?.bucketTypeHash ?? null;
}

function getBucketScope(scope: number | undefined): NormalizedBucket["scope"] {
  if (scope === 0) {
    return "character";
  }

  if (scope === 1) {
    return "account";
  }

  return "unknown";
}

function normalizeBucket(
  bucketHash: number | null,
  definitions: DestinyDefinitionBundle,
): NormalizedBucket {
  const bucketDefinition = getByHash(definitions.buckets, bucketHash);

  return {
    hash: bucketHash,
    name:
      bucketDefinition?.displayProperties?.name?.trim() ||
      (bucketHash == null ? "Unknown Bucket" : `Bucket ${bucketHash}`),
    scope: getBucketScope(bucketDefinition?.scope),
    ...(bucketDefinition?.enabled === false ? { disabled: true as const } : {}),
  };
}

function normalizeSlot(
  bucketHash: number | null,
  bucket: NormalizedBucket,
  kind: ItemKind,
  definitions: DestinyDefinitionBundle,
): NormalizedSlot {
  const bucketDefinition = getByHash(definitions.buckets, bucketHash);
  const knownSlotName =
    bucketHash == null
      ? null
      : kind === "armor"
        ? ARMOR_SLOT_BY_BUCKET_HASH[bucketHash]
        : kind === "weapon"
          ? WEAPON_SLOT_BY_BUCKET_HASH[bucketHash]
          : null;

  return {
    hash: bucketHash,
    name: knownSlotName ?? bucket.name,
    order: bucketDefinition?.bucketOrder ?? 9999,
  };
}

export function isArmorBucketHash(bucketHash: number | undefined): boolean {
  return bucketHash != null && bucketHash in ARMOR_SLOT_BY_BUCKET_HASH;
}

export function isWeaponBucketHash(bucketHash: number | undefined): boolean {
  return bucketHash != null && bucketHash in WEAPON_SLOT_BY_BUCKET_HASH;
}

export function isGearBucketHash(bucketHash: number | undefined): boolean {
  return isArmorBucketHash(bucketHash) || isWeaponBucketHash(bucketHash);
}

function addItemDefinitionHash(hashes: Set<number>, item: DestinyInventoryItem) {
  hashes.add(item.itemHash);
  if (item.overrideStyleItemHash != null) {
    hashes.add(item.overrideStyleItemHash);
  }
}

export function collectArmorItemHashes(
  profile: DestinyProfileResponse,
): number[] {
  const hashes = new Set<number>();
  const addItem = (item: DestinyInventoryItem) => {
    if (isArmorBucketHash(item.bucketHash)) {
      hashes.add(item.itemHash);
    }
  };

  for (const inventory of Object.values(enabledData(profile.characterEquipment) ?? {})) {
    inventory.items?.forEach(addItem);
  }

  for (const inventory of Object.values(
    enabledData(profile.characterInventories) ?? {},
  )) {
    inventory.items?.forEach(addItem);
  }

  enabledData(profile.profileInventory)?.items?.forEach(addItem);

  return [...hashes];
}

function installedHashes(profile: DestinyProfileResponse) {
  const hashes = new Set<number>();

  for (const inventory of Object.values(enabledData(profile.characterEquipment) ?? {})) {
    inventory.items?.forEach((item) => addItemDefinitionHash(hashes, item));
  }

  for (const inventory of Object.values(
    enabledData(profile.characterInventories) ?? {},
  )) {
    inventory.items?.forEach((item) => addItemDefinitionHash(hashes, item));
  }

  enabledData(profile.profileInventory)?.items?.forEach((item) =>
    addItemDefinitionHash(hashes, item),
  );
  enabledData(profile.profileCurrencies)?.items?.forEach((item) =>
    addItemDefinitionHash(hashes, item),
  );

  const sockets = enabledData(profile.itemComponents?.sockets);
  for (const socketComponent of Object.values(sockets ?? {})) {
    if (!Array.isArray(socketComponent?.sockets)) continue;
    for (const socket of socketComponent.sockets) {
      if (socket?.plugHash) {
        hashes.add(socket.plugHash);
      }
    }
  }

  return hashes;
}

export function collectInventoryDefinitionHashes(
  profile: DestinyProfileResponse,
  alternatives: "all" | "planner" = "all",
): number[] {
  const hashes = installedHashes(profile);
  addReusableHashes(profile, hashes, alternatives);
  return [...hashes];
}

// The first pass includes every installed plug. Only skip a reusable pool
// when that same manifest proves it will be discarded by normalization.
export function plannerDefinitionRequest(profile: DestinyProfileResponse) {
  const hashes = installedHashes(profile);
  const base = [...hashes];
  function additional(
    installed: Readonly<Record<string, DestinyItemDefinition>>,
  ) {
    addReusableHashes(profile, hashes, "planner", installed);
    return [...hashes].slice(base.length);
  }
  return { base, additional, hashes };
}

function addReusableHashes(
  profile: DestinyProfileResponse,
  hashes: Set<number>,
  alternatives: "all" | "planner",
  definitions?: Readonly<Record<string, DestinyItemDefinition>>,
) {
  const sockets = enabledData(profile.itemComponents?.sockets);
  // The planner only expands alternatives for emitted, visible sockets.
  // Skip unused pools before reading their definitions from the world index.
  for (const [id, reusable] of Object.entries(
    enabledData(profile.itemComponents?.reusablePlugs) ?? {},
  )) {
    for (const [index, plugs] of Object.entries(reusable?.plugs ?? {})) {
      const installed = sockets?.[id]?.sockets?.[Number(index)];
      if (
        alternatives === "planner" &&
        (!installed ||
          installed.isVisible === false ||
          (installed.plugHash == null && !installed.isVisible) ||
          (installed.plugHash != null &&
            cosmeticCategory(
              definitions?.[installed.plugHash]?.plug?.plugCategoryIdentifier,
            )))
      )
        continue;
      if (!Array.isArray(plugs)) continue;
      for (const plug of plugs) {
        if (plug?.plugItemHash) {
          hashes.add(plug.plugItemHash);
        }
      }
    }
  }
}

function getKindFromText(value: string | undefined): ItemKind | null {
  const text = value?.toLowerCase() ?? "";

  if (!text) {
    return null;
  }

  if (text.includes("ghost")) {
    return "ghost";
  }

  if (text.includes("ship")) {
    return "ship";
  }

  if (text.includes("sparrow") || text.includes("vehicle")) {
    return "vehicle";
  }

  if (text.includes("engram")) {
    return "engram";
  }

  if (text.includes("mod")) {
    return "mod";
  }

  if (text.includes("quest") || text.includes("bounty")) {
    return "quest";
  }

  if (text.includes("currency")) {
    return "currency";
  }

  if (text.includes("consumable")) {
    return "consumable";
  }

  return null;
}

function getItemKind({
  bucket,
  bucketHash,
  definition,
}: {
  bucket: NormalizedBucket;
  bucketHash: number | null;
  definition: DestinyItemDefinition;
}): ItemKind {
  const bucketHashOrUndefined = bucketHash ?? undefined;

  if (
    isArmorBucketHash(bucketHashOrUndefined) ||
    definition.itemType === DESTINY_ITEM_TYPE_ARMOR
  ) {
    return "armor";
  }

  if (
    isWeaponBucketHash(bucketHashOrUndefined) ||
    definition.itemType === DESTINY_ITEM_TYPE_WEAPON
  ) {
    return "weapon";
  }

  const home=definition.inventory?.bucketTypeHash;
  if(home===3683254069 || definition.itemType===29)return "finisher";
  if(home===1469714392 || bucketHash===1469714392)
    return definition.itemTypeDisplayName==="Currency"?"currency":"consumable";
  if(home===3313201758 || bucketHash===3313201758)return "mod";

  if (definition.itemType === DESTINY_ITEM_TYPE_ENGRAM) {
    return "engram";
  }

  if (definition.itemType === DESTINY_ITEM_TYPE_CONSUMABLE) {
    return "consumable";
  }

  if (definition.itemType === DESTINY_ITEM_TYPE_QUEST) {
    return "quest";
  }

  if (definition.itemType === DESTINY_ITEM_TYPE_MOD) {
    return "mod";
  }

  return (
    getKindFromText(definition.itemTypeDisplayName) ??
    getKindFromText(definition.itemTypeAndTierDisplayName) ??
    getKindFromText(bucket.name) ??
    "unknown"
  );
}

function getStatDisplayMode(statName: string): NormalizedStat["display"] {
  return /rpm|rounds per minute|magazine|ammo/i.test(statName) ? "number" : "bar";
}

// Cache only definition-derived fields for this refresh. Armor labels and
// weapon display ceilings differ even when two kinds share a stat group.
// Each reading still gets its own object for value, base and contributions.
function createStatReader(definitions: DestinyDefinitionBundle) {
  type Templates = Map<string, NormalizedStat>;
  const groups = new Map<ItemKind, Map<number | undefined, Templates>>();
  return (
    kind: ItemKind,
    group: number | undefined,
    rawStats: Record<string, { value?: number }>,
  ) => {
    let byScale = groups.get(kind);
    if (!byScale) groups.set(kind, (byScale = new Map()));
    let templates = byScale.get(group);
    if (!templates) byScale.set(group, (templates = new Map()));
    return normalizeRawStats({ definitions, kind, rawStats, templates, group });
  };
}

function normalizeRawStats({
  definitions,
  kind,
  rawStats,
  templates,
  group,
}: {
  templates?: Map<string, NormalizedStat>;
  group?: number;
  kind?: ItemKind;
  definitions: DestinyDefinitionBundle;
  rawStats: Record<string, number | { value?: number }>;
}): NormalizedStat[] {
  const instance = kind !== undefined;
  const isArmor = !instance || kind === "armor";
  // Character stats are numbers. Instance stats wrap each number in a
  // component. Read either form in place, preserving explicit zeroes.
  const stats: NormalizedStat[] = [];
  for (const [hash, reading] of Object.entries(rawStats)) {
    if (instance !== (typeof reading === "object")) continue;
    const value = typeof reading === "number" ? reading : reading?.value;
    if (
      !Number.isFinite(value) ||
      value == null ||
      (value < 0 && !isArmor) ||
      (value === 0 &&
        kind !== "weapon" &&
        !(isArmor && ARMOR_3_STAT_NAME_BY_HASH[hash]))
    )
      continue;
    const prior = templates?.get(hash);
    if (prior) {
      stats.push({ ...prior, value });
      continue;
    }
    const statHash = Number(hash);
    const statDefinition = getByHash(definitions.stats, statHash);
    const manifestName = statDefinition?.displayProperties?.name;
    const name = isArmor
      ? getArmorStatDisplayName(hash, manifestName)
      : manifestName?.trim() || "Unknown Stat";
    const stat: NormalizedStat = {
      icon: statDefinition?.displayProperties?.icon,
      display: getStatDisplayMode(name),
      hash: statHash,
      name,
      sortOrder:
        (isArmor ? ARMOR_3_STAT_ORDER_BY_NAME[name] : undefined) ??
        statDefinition?.index ??
        statHash,
      value,
    };

    const info = getByHash(definitions.statGroups, group)?.scaledStats?.find(
      (s) => s.statHash === statHash,
    );
    if (info) {
      // The investment ceiling and the end of an offset display scale differ
      // (Cooling Efficiency is displayed as 40–140 for 0–100 investment).
      const curve = info.displayInterpolation;
      const end = curve?.at(-1);
      stat.maximum =
        kind === "weapon" &&
        !info.displayAsNumeric &&
        end?.value === info.maximumValue &&
        end.weight > end.value &&
        curve?.every((p) => p.weight - p.value === end.weight - end.value)
          ? end.weight
          : info.maximumValue;
      stat.display = info.displayAsNumeric ? "number" : "bar";
      stat.linear =
        !!info.displayInterpolation?.length &&
        info.displayInterpolation.every((p) => p.value === p.weight);
    }
    if (templates) templates.set(hash, { ...stat, value: 0 });
    stats.push(stat);
  }
  return stats.sort((a, b) => a.sortOrder - b.sortOrder);
}

const balancedTuning = 3122197216;
const tuningCategory = "core.gear_systems.armor_tiering.plugs.tuning.mods";

function plugTemplate(definitions: DestinyDefinitionBundle, plugHash: number) {
  const plugDefinition = getInventoryDefinition(definitions, plugHash);

  let changes: NormalizedPlug["changes"];
  let investments: NormalizedPlug["investments"];
  for (const stat of plugDefinition?.investmentStats ?? []) {
    if (stat.isConditionallyActive || !stat.statTypeHash || stat.value == null)
      continue;
    if (stat.value && stat.statTypeHash !== 3578062600)
      (investments ??= {})[stat.statTypeHash] = stat.value;
    const name = ARMOR_3_STAT_NAME_BY_HASH[stat.statTypeHash];
    if (name && plugHash !== balancedTuning)
      (changes ??= {})[name] = stat.value;
  }
  return {
    fields: {
      ...(changes && { changes: Object.freeze(changes) }),
      ...(investments && { investments: Object.freeze(investments) }),
      enhanced:
        plugDefinition?.itemTypeDisplayName?.startsWith("Enhanced") || undefined,
      cost: plugDefinition?.plug?.energyCost?.energyCost,
      category: plugDefinition?.plug?.plugCategoryIdentifier ?? null,
      description: plugDefinition?.displayProperties?.description ?? null,
      icon: plugDefinition?.displayProperties?.icon ?? null,
    },
    name: plugDefinition?.displayProperties?.name?.trim() || `Plug ${plugHash}`,
  };
}

// One manifest per normalization. Never cache socket flags, insertion rights
// or instance overrides alongside the definition's stat and display data.
function createPlugReader(definitions: DestinyDefinitionBundle) {
  const templates = new Map<number, ReturnType<typeof plugTemplate>>();
  return (
    plugHash: number,
    index: number,
    state: { isEnabled?: boolean; isVisible?: boolean },
  ): NormalizedPlug => {
    let template = templates.get(plugHash);
    if (!template) {
      template = plugTemplate(definitions, plugHash);
      templates.set(plugHash, template);
    }
    return {
      ...template.fields,
      index,
      isEnabled: state.isEnabled ?? true,
      isVisible: state.isVisible ?? true,
      name: template.name,
      plugHash,
    };
  };
}

// The planner never sends these alternatives. Skip expansion before walking
// the often large cosmetic pools. Installed plugs always stay on the item.
function cosmeticCategory(category?: string | null) {
  return /shader|ornament|skin|tracker|memento/i.test(category ?? "");
}

function plannerNeedsAlternatives(kind: ItemKind, active: NormalizedPlug) {
  return (
    active.isVisible &&
    !cosmeticCategory(active.category) &&
    (kind !== "armor" || /tuning.mods|v2_general/.test(active.category ?? ""))
  );
}

function normalizeSockets({
  readPlug,
  itemInstanceId,
  profile,
  isSubclass,
  plannerKind,
}: {
  readPlug: ReturnType<typeof createPlugReader>;
  itemInstanceId: string | undefined;
  profile: DestinyProfileResponse;
  isSubclass: boolean;
  plannerKind?: ItemKind;
}): NormalizedSocket[] {
  if (!itemInstanceId) {
    return [];
  }

  const socketComponent =
    enabledData(profile.itemComponents?.sockets)?.[itemInstanceId]?.sockets;
  if (!Array.isArray(socketComponent)) return [];
  const reusablePlugGroups =
    enabledData(profile.itemComponents?.reusablePlugs)?.[itemInstanceId]?.plugs ?? {};

  const result: NormalizedSocket[] = [];
  for (let index = 0; index < socketComponent.length; index++) {
    const socket = socketComponent[index];
    if (!socket) continue;
    if (socket.plugHash == null && !socket.isVisible) continue;
    const active = readPlug(socket.plugHash ?? 0, index, socket);
    const reusablePlugHashes: number[] = [];
    const reusablePlugs: NormalizedPlug[] = [];
    const alternatives = reusablePlugGroups[index];
    if (
      Array.isArray(alternatives) &&
      (!plannerKind || plannerNeedsAlternatives(plannerKind, active))
    ) {
      for (const plug of alternatives) {
        if (plug?.plugItemHash == null) continue;
        const alternative = readPlug(plug.plugItemHash, index, {
          isEnabled: plug.enabled,
        });
        alternative.canInsert = plug.canInsert === true && plug.enabled !== false;
        reusablePlugHashes.push(plug.plugItemHash);
        reusablePlugs.push(alternative);
      }
    }
    result.push({
      ...active,
      // Only an explicit enabled flag proves an equipped fragment is active.
      ...(isSubclass ? { isEnabled: socket.isEnabled === true } : {}),
      ...(socket.plugHash == null ? {name:"Empty socket"} : {}),
      reusablePlugHashes,
      reusablePlugs,
    });
  }
  return result;
}

function categoryIncludes(plug: NormalizedPlug, pattern: RegExp): boolean {
  return pattern.test(`${plug.category ?? ""} ${plug.name}`.toLowerCase());
}

function normalizePerks(sockets: NormalizedSocket[]): NormalizedPerk[] {
  return sockets
    .filter((socket) => {
      if (!socket.isVisible || !socket.isEnabled) {
        return false;
      }

      return !categoryIncludes(
        socket,
        /shader|ornament|skin|masterwork|tracker|memento/,
      );
    })
    .slice(0, 12);
}

function findPlugByCategory(
  sockets: readonly NormalizedSocket[],
  pattern: RegExp,
): NormalizedPlug | null {
  return sockets.find((socket) => categoryIncludes(socket, pattern)) ?? null;
}

// A tracker also lives under "masterworks". Only installed upgrades,
// including exotic catalysts, can represent the item's masterwork.
function installedMasterwork(sockets: NormalizedSocket[]) {
  return sockets.find(({ category, isEnabled }) =>
    isEnabled &&
    !!category &&
    !/tracker|empty|\.weapons\.kills/i.test(category) &&
    /(?:^|[._])masterworks?(?:$|[._])/i.test(category),
  ) ?? null;
}

function normalizeSetData(
  definition: DestinyItemDefinition,
): NormalizedSetData | null {
  const itemHashes =
    definition.setData?.itemList
      ?.map((item) => item.itemHash)
      .filter((itemHash): itemHash is number => itemHash != null) ?? [];

  if (itemHashes.length === 0 && !definition.setData?.questLineName) {
    return null;
  }

  return {
    itemCount: itemHashes.length,
    itemHashes,
    name: definition.setData?.questLineName ?? null,
  };
}

function normalizeColor(
  color: DestinyDamageTypeDefinition["color"],
): string | null {
  if (!color) {
    return null;
  }

  return `rgb(${color.red ?? 0}, ${color.green ?? 0}, ${color.blue ?? 0})`;
}

function normalizeDamageType({
  definitions,
  instance,
}: {
  definitions: DestinyDefinitionBundle;
  instance: DestinyItemInstanceComponent | undefined;
}): NormalizedDamageType {
  const hash = instance?.damageTypeHash ?? null;
  const definition = getByHash(definitions.damageTypes, hash);

  return {
    color: normalizeColor(definition?.color),
    hash,
    icon:
      definition?.transparentIconPath ??
      definition?.displayProperties?.icon ??
      null,
    name: definition?.displayProperties?.name ?? null,
  };
}

function normalizeIconLayers(
  definition: DestinyItemDefinition,
): NormalizedIconLayers {
  return {
    background: definition.secondarySpecial ?? null,
    featuredWatermark: definition.iconWatermarkFeatured ?? null,
    ornamentWatermark: null,
    overlay: definition.secondaryOverlay ?? null,
    shelvedWatermark: definition.iconWatermarkShelved ?? null,
    watermark: definition.iconWatermark ?? null,
  };
}

function hasStateBit(state: number | undefined, bit: number): boolean {
  return Boolean((state ?? 0) & bit);
}

function normalizeItemState({
  definition,
  instance,
  item,
}: {
  definition: DestinyItemDefinition;
  instance: DestinyItemInstanceComponent | undefined;
  item: DestinyInventoryItem;
}): NormalizedItemState {
  return {
    adept: Boolean(definition.isAdept),
    // Omitted is distinct from a confirmed ordinary copy. Only send the
    // negative verdict when it resolves a conflicting ItemWrapped flag.
    ...(definition.isWrapper === true || item.isWrapper === true
      ? { isWrapper: true }
      : item.isWrapper === false && ((instance?.cannotEquipReason ?? 0) & 16)
        ? { isWrapper: false }
        : {}),
    canEquip: instance?.canEquip ?? Boolean(definition.equippingBlock),
    ...(instance?.canEquip === false && instance.cannotEquipReason != null
      ? { cannotEquipReason: instance.cannotEquipReason }
      : {}),
    // Keep the live verdict untouched. A planner evaluating account-level
    // gear also needs to know about explicit restrictions, not the unlock IDs.
    ...(definition.equippable === false ? { notEquippable: true } : {}),
    // Unlock hashes explain a failed equip check. A contradictory list
    // cannot override success or an explicit zero reason in the Vault.
    // Without a reason, retain a denied copy's reported prerequisite.
    ...(instance?.canEquip !== true &&
    (instance?.cannotEquipReason == null ||
      (instance.cannotEquipReason & 4) !== 0) &&
    instance?.unlockHashesRequiredToEquip?.some((hash) => hash > 0)
      ? { missingEquipUnlock: true }
      : {}),
    canTransfer:
      item.transferStatus == null ||
      item.transferStatus === TRANSFER_STATUS_CAN_TRANSFER,
    transferStatus: item.transferStatus,
    crafted: hasStateBit(item.state, ITEM_STATE_CRAFTED),
    enhanced: hasStateBit(item.state, ITEM_STATE_ENHANCED),
    canLock: item.lockable,
    locked: hasStateBit(item.state, ITEM_STATE_LOCKED),
    masterworked: hasStateBit(item.state, ITEM_STATE_MASTERWORK),
    tracked: hasStateBit(item.state, ITEM_STATE_TRACKED),
  };
}

function getItemLocation({
  bucket,
  bucketLocation,
  isEquipped,
  item,
  source,
}: {
  bucket: NormalizedBucket;
  bucketLocation?: number;
  isEquipped: boolean;
  item: DestinyInventoryItem;
  source: "character" | "profile";
}): ItemLocation {
  if (isEquipped) {
    return "equipped";
  }

  if (
    item.location === ITEM_LOCATION_POSTMASTER ||
    bucketLocation === ITEM_LOCATION_POSTMASTER ||
    bucket.name.toLowerCase().includes("postmaster")
  ) {
    return "postmaster";
  }

  // ProfileInventories includes both the General vault and account buckets.
  // The instance's current bucket wins over its definition's destination.
  if(source==="profile"){
    if(bucketLocation===2 || item.bucketHash===138197802)return "vault";
    if(bucket.scope==="account" || item.bucketHash===1469714392 || item.bucketHash===3313201758)return "account";
    return "vault"; // legacy definitions without bucket metadata
  }
  return "carried";
}

/**
 * Sets each armor stat's `base` (the intrinsic roll) by subtracting the stat
 * contributions of inserted mod/masterwork plugs, so the inspector can show the
 * base segment + the green delta from mods.
 */
function applyArmorStatBases({
  definitions,
  sockets,
  stats,
}: {
  definitions: DestinyDefinitionBundle;
  sockets: NormalizedSocket[];
  stats: NormalizedStat[];
}): void {
  // Hidden armor_stats rolls are intrinsic. Armor 3.0 masterwork and
  // Balanced Tuning affect only the zero-base stats, before any other mods.
  const active = sockets.filter((s) => s.isEnabled && s.plugHash);
  if (!active.length) return;
  const rolls = active.filter((s) => s.category === "armor_stats");
  const intrinsic = new Map<number, number>();
  for (const roll of rolls) {
    for (const [hash, n] of Object.entries(roll.investments ?? {})) {
      if (ARMOR_3_STAT_NAME_BY_HASH[hash] && n > 0)
        intrinsic.set(Number(hash), (intrinsic.get(Number(hash)) ?? 0) + n);
    }
  }
  const complete = rolls.length === 3 && intrinsic.size === 3;
  // Resolve the active sockets once per piece, keeping the source order.
  // A conditional investment can invalidate one stat without hiding the rest.
  const sources = new Map<number, [number, number][]>();
  const unknown = new Set<number>();
  for (const socket of active) {
    if (
      !categoryIncludes(socket, /mod|masterwork|enhancement/) ||
      categoryIncludes(socket, /shader|ornament|intrinsic/)
    )
      continue;
    const def = getInventoryDefinition(definitions, socket.plugHash);
    for (const {
      statTypeHash: hash,
      value,
      isConditionallyActive,
    } of def?.investmentStats ?? []) {
      if (hash == null || value === 0) continue;
      if (value == null || !Number.isSafeInteger(value)) {
        unknown.add(hash);
        continue;
      }
      if (isConditionallyActive) {
        if (
          !complete ||
          (socket.category !== "v460.plugs.armor.masterworks" &&
            socket.plugHash !== balancedTuning)
        ) {
          unknown.add(hash);
          continue;
        }
        if (intrinsic.has(hash)) continue;
      }
      let list = sources.get(hash);
      if (!list) sources.set(hash, (list = []));
      list.push([socket.index, value]);
    }
  }
  for (const stat of stats) {
    const parts = sources.get(stat.hash);
    const base = stat.value - (parts?.reduce((n, [, v]) => n + v, 0) ?? 0);
    if (
      unknown.has(stat.hash) ||
      base < 0 ||
      (complete && base !== (intrinsic.get(stat.hash) ?? 0))
    )
      continue;
    stat.base = base;
    if (parts) stat.sources = parts;
  }

  // Balanced Tuning uses the same three zero-base stats as the masterwork.
  // The installed roll and the reported stats must independently agree.
  // Do not write per-piece values into the shared definition template.
  if (
    !complete ||
    rolls.some((roll) => Object.keys(roll.investments ?? {}).length !== 1)
  )
    return;
  const tuning = active.filter((s) => s.category === tuningCategory);
  if (tuning.length !== 1) return;
  const socket = tuning[0];
  const balanced = [socket, ...socket.reusablePlugs].filter(
    (p) => p.plugHash === balancedTuning && p.category === tuningCategory,
  );
  if (!balanced.length) return;
  const investments = getInventoryDefinition(
    definitions,
    balancedTuning,
  )?.investmentStats;
  if (!investments || investments.length !== 6) return;
  const changes: Record<string, number> = {};
  const seen = new Set<number>();
  for (const {
    statTypeHash: hash,
    value,
    isConditionallyActive,
  } of investments) {
    if (
      !hash ||
      !ARMOR_3_STAT_NAME_BY_HASH[hash] ||
      seen.has(hash) ||
      value !== 1 ||
      !isConditionallyActive
    )
      return;
    seen.add(hash);
    const row = stats.find((s) => s.hash === hash);
    if (row?.base == null || !Number.isSafeInteger(row.base)) return;
    if (!row.base) changes[ARMOR_3_STAT_NAME_BY_HASH[hash]] = value;
  }
  if (Object.keys(changes).length !== 3) return;
  const verified = Object.freeze(changes);
  for (const plug of balanced) plug.changes = verified;
}

const AMMO_TYPE_LABEL: Record<number, string> = {
  1: "Primary",
  2: "Special",
  3: "Heavy",
};

/**
 * Best-effort inspector extras derived from data we already fetch (item def +
 * instance components). Energy/archetype only apply to armor; ammo to weapons.
 * Set-bonus and stat deltas are populated elsewhere (cross-item / mod math).
 */
function buildInspectorExtras({
  definition,
  instance,
  kind,
  sockets,
}: {
  definition: DestinyItemDefinition;
  instance: DestinyItemInstanceComponent | undefined;
  kind: ItemKind;
  sockets: NormalizedSocket[];
}): ItemInspectorExtras | null {
  const extras: ItemInspectorExtras = {};

  const ammoType = definition.equippingBlock?.ammoType;
  if (kind === "weapon" && ammoType && AMMO_TYPE_LABEL[ammoType]) {
    extras.ammoType = AMMO_TYPE_LABEL[ammoType];
  }

  const energy = instance?.energy;
  if (energy?.energyUsed != null && (energy.energyCapacity ?? 0) > 0) {
    extras.energy = {
      capacity: energy.energyCapacity ?? 0,
      used: energy.energyUsed ?? 0,
    };
  }

  if (kind === "armor" || kind === "weapon") {
    const shader = sockets.find(
      (s) =>
        s.isEnabled &&
        categoryIncludes(s, /shader/i) &&
        !/^(?:Plug \d+|Default Shader|Empty Shader Socket)$/i.test(s.name),
    );
    if (shader) extras.shader = { name: shader.name, icon: shader.icon };
  }
  if (kind === "armor") {
    const intrinsic = findPlugByCategory(sockets, /armor_archetypes/) ?? findPlugByCategory(sockets, /archetype/);
    const ornament = findPlugByCategory(sockets, /ornament|skin/);
    if (ornament) extras.ornament = {name:ornament.name, icon:ornament.icon};
    if (intrinsic) {
      // A tuned roll can change stat rank without changing the archetype.
      const description = intrinsic.description ?? "";
      const primaryMatch = description.match(/primary stat:\s*([a-z]+)/i);
      const secondaryMatch = description.match(/secondary stat:\s*([a-z]+)/i);
      extras.archetype = {
        name: intrinsic.name,
        description: intrinsic.description,
        icon: intrinsic.icon,
        primaryStat: primaryMatch?.[1] ?? null,
        secondaryStat: secondaryMatch?.[1] ?? null,
      };
    }
  }

  const source = definition.displaySource?.trim();
  if (source) {
    extras.source = source;
  }

  return Object.keys(extras).length > 0 ? extras : null;
}

function normalizeItem({
  characterId,
  definitions,
  readPlug,
  readStats,
  isEquipped,
  item,
  profile,
  plannerOnly,
  source,
}: {
  characterId: string | null;
  definitions: DestinyDefinitionBundle;
  readPlug: ReturnType<typeof createPlugReader>;
  readStats: ReturnType<typeof createStatReader>;
  isEquipped: boolean;
  item: DestinyInventoryItem;
  profile: DestinyProfileResponse;
  plannerOnly: boolean;
  source: "character" | "profile";
}): NormalizedDestinyItem | null {
  const definition = getInventoryDefinition(definitions, item.itemHash);
  if (!definition) {
    return null;
  }

  const styleOverrideDefinition = item.overrideStyleItemHash
    ? getInventoryDefinition(definitions, item.overrideStyleItemHash)
    : null;
  const bucketHash = getBucketHash(item, definition);
  const bucket = normalizeBucket(bucketHash, definitions);
  const reportedKind = getItemKind({ bucket, bucketHash, definition });
  // Festival masks can have item type None in General. Require agreement
  // from both helmet fields so that cosmetic plugs never become gear.
  const mask =
    definition.itemType === 0 &&
    definition.equippable === true &&
    definition.inventory?.bucketTypeHash === 3448274439 &&
    definition.equippingBlock?.equipmentSlotTypeHash === 3448274439;
  const kind = mask ? "armor" : reportedKind;
  const slotHash = definition.equippingBlock?.equipmentSlotTypeHash ?? definition.inventory?.bucketTypeHash;
  const slot = normalizeSlot(isGearBucketHash(slotHash) ? slotHash! : bucketHash, bucket, kind, definitions);
  const itemInstanceId = item.itemInstanceId;
  const instance = itemInstanceId
    ? enabledData(profile.itemComponents?.instances)?.[itemInstanceId]
    : undefined;
  const sockets = normalizeSockets({
    readPlug,
    itemInstanceId,
    profile,
    isSubclass: bucketHash === 3284755031,
    plannerKind: plannerOnly ? kind : undefined,
  });
  let stats = itemInstanceId
    ? readStats(
        kind,
        definition.stats?.statGroupHash,
        enabledData(profile.itemComponents?.stats)?.[itemInstanceId]?.stats ?? {},
      )
    : [];
  const state = normalizeItemState({ definition, instance, item });
  if (mask && reportedKind !== "armor") state.displayOnly = true;
  if (kind === "weapon") {
    const enhancementTier = installedEnhancementTier(sockets);
    if (enhancementTier) {
      state.enhanced = true;
      state.enhancementTier = enhancementTier;
    }
    weaponContributions(
      stats, definition, definitions, sockets, state, instance?.gearTier ?? null,
    );
    // A value clamped to zero may become positive after the masterwork.
    // Preserve explicitly reported zero Zoom and Recoil Direction on glaives.
    if (stats.some((s) => s.value === 0))
      stats = stats.filter(
        (s) => s.value !== 0 || s.hash === 3555269338 || s.hash === 2715839340,
      );
  }
  if (kind === "armor") {
    applyArmorStatBases({ definitions, sockets, stats });
  }
  const location = getItemLocation({
    bucket,
    bucketLocation: getByHash(definitions.buckets, bucketHash)?.location,
    isEquipped,
    item,
    source,
  });
  const classType = definition.classType ?? null;
  const gearTier = instance?.gearTier ?? null;
  const tracker = kind === "weapon" ? installedTracker(profile,itemInstanceId,sockets) : undefined;
  const ornament = kind === "weapon" ? sockets.find(s =>
    s.isEnabled && s.isVisible &&
    definitions.inventoryItems[s.plugHash]?.itemCategoryHashes?.includes(3124752623)
  ) ?? null : findPlugByCategory(sockets, /ornament|skin/);
  const rarity = definition.inventory?.tierTypeName ?? null;

  return {
    bucket,
    bucketHash,
    characterId,
    className: getClassName(classType),
    classType,
    damageType: normalizeDamageType({ definitions, instance }),
    description:
      definition.displayProperties?.description ??
      definition.flavorText ??
      null,
    gearTier,
    art:styleOverrideDefinition?.screenshot??definition.screenshot,
    baseArt:definition.screenshot,
    family:definition.itemTypeDisplayName,
    flavor:definition.flavorText,
    missingState: !Number.isSafeInteger(item.state) || undefined,
    renderHash: item.overrideStyleItemHash || item.itemHash,
    appliedDyes: isEquipped && characterId && kind==="armor" ?
      enabledData(profile.characterRenderData)?.[characterId]?.peerView?.equipment
        ?.find(e=>e.itemHash===item.itemHash || (item.overrideStyleItemHash && e.itemHash===item.overrideStyleItemHash))
        ?.dyes?.flatMap(d=>d.dyeHash ? [d.dyeHash] : []) : undefined,
    icon:
      styleOverrideDefinition?.displayProperties?.icon ??
      definition.displayProperties?.icon ??
      null,
    iconLayers: normalizeIconLayers(definition),
    id: itemInstanceId ?? `${item.itemHash}:${characterId ?? "profile"}`,
    isEquipped: location === "equipped",
    itemHash: item.itemHash,
    itemInstanceId: itemInstanceId ?? null,
    kind,
    location,
    masterwork: installedMasterwork(sockets),
    name: definition.displayProperties?.name ?? `Unknown item ${item.itemHash}`,
    ornament,
    ...(tracker && { tracker }),
    ...((definition.inventory?.maxStackSize ?? 0)>1 && {stackLimit:definition.inventory?.maxStackSize}),
    perks: normalizePerks(sockets),
    power: instance?.primaryStat?.value ?? null,
    quantity: item.quantity ?? 1,
    rarity,
    setData: normalizeSetData(definition),
    slot,
    slotName: slot.name,
    sockets,
    statTotal: stats.reduce((total, stat) => total + (kind !== "armor" || ARMOR_3_STAT_NAME_BY_HASH[String(stat.hash)] ? stat.value : 0), 0),
    stats,
    state,
    tier: rarity,
    weaponTier: kind === "weapon" ? gearTier : null,
    inspector: buildInspectorExtras({ definition, instance, kind, sockets }),
  };
}

function normalizeCharacterStats(
  definitions: DestinyDefinitionBundle,
  rawStats: Record<string, number> | undefined,
): NormalizedStat[] {
  return normalizeRawStats({
    definitions,
    rawStats: rawStats ?? {},
  }).map(s=>{
    const description=definitions.stats?.[s.hash]?.displayProperties?.description;
    return description?{...s,description}:s;
  });
}

function normalizeCurrency(
  item: DestinyInventoryItem,
  definitions: DestinyDefinitionBundle,
): CurrencySummary | null {
  const definition = getInventoryDefinition(definitions, item.itemHash);
  if (!definition) {
    return null;
  }

  return {
    icon: definition.displayProperties?.icon ?? null,
    itemHash: item.itemHash,
    name: definition.displayProperties?.name ?? `Currency ${item.itemHash}`,
    description: definition.displayProperties?.description?.trim() || definition.flavorText?.trim() || undefined,
    quantity: item.quantity ?? 0,
  };
}

export function getItemStatValue(
  item: Pick<NormalizedDestinyItem, "stats">,
  statName: string,
): number {
  return item.stats.find((stat) => stat.name === statName)?.value ?? 0;
}

export function getItemStatTotals(
  items: readonly Pick<NormalizedDestinyItem, "stats">[],
): Record<string, number> {
  const totals: Record<string, number> = {};

  for (const item of items) {
    for (const stat of item.stats) {
      totals[stat.name] = (totals[stat.name] ?? 0) + stat.value;
    }
  }

  return totals;
}

/**
 * Cross-item pass: for each equipped armor piece in an Armor 3.0 set, count how
 * many set members are equipped on the same character and attach the set-bonus
 * (2-/4-piece) state to the item's inspector extras.
 */
function applySetBonuses(
  items: NormalizedDestinyItem[],
  definitions: DestinyDefinitionBundle,
): void {
  const sets = definitions.equipableItemSets;
  if (!sets) {
    return;
  }

  const setByItemHash = new Map<number, DestinyEquipableItemSetDefinition>();
  for (const setDefinition of Object.values(sets)) {
    for (const memberHash of setDefinition.setItems ?? []) {
      setByItemHash.set(memberHash, setDefinition);
    }
  }
  if (setByItemHash.size === 0) {
    return;
  }

  // Count distinct equipped slots per Guardian, as the draft does. A
  // duplicate manifest entry or a second sighting cannot add another slot.
  type Definition = DestinyEquipableItemSetDefinition;
  const worn = new Map<Definition, Map<string, Set<string>>>();
  for (const item of items) {
    if (item.kind !== "armor" || !item.isEquipped || !item.characterId)
      continue;
    const set = setByItemHash.get(item.itemHash);
    if (!set) continue;
    let guardians = worn.get(set);
    if (!guardians) worn.set(set, (guardians = new Map()));
    let slots = guardians.get(item.characterId);
    if (!slots) guardians.set(item.characterId, (slots = new Set()));
    slots.add(item.slotName);
  }

  // Resolve and sort each set once per snapshot. A missing threshold
  // cannot establish an active bonus, even on a fully equipped Guardian.
  function describe(set: Definition) {
    const perks = (set.setPerks ?? [])
      .flatMap((perk) => {
        const n = perk.requiredSetCount;
        if (n == null || !Number.isSafeInteger(n) || n <= 0) return [];
        const display =
          perk.sandboxPerkHash == null
            ? undefined
            : definitions.sandboxPerks?.[perk.sandboxPerkHash]
                ?.displayProperties;
        return [
          {
            requiredCount: n,
            icon: display?.icon,
            description: display?.description ?? "",
            name: display?.name,
          },
        ];
      })
      .sort((a, b) => a.requiredCount - b.requiredCount);
    return {
      perks,
      name: set.displayProperties?.name ?? "Armor Set",
      requiredForFull:
        perks.at(-1)?.requiredCount ?? new Set(set.setItems).size,
    };
  }
  const templates = new Map<Definition, ReturnType<typeof describe>>();
  for (const item of items) {
    if (item.kind !== "armor") continue;
    const set = setByItemHash.get(item.itemHash);
    if (!set) continue;
    let template = templates.get(set);
    if (!template) templates.set(set, (template = describe(set)));
    const equippedCount = item.characterId
      ? (worn.get(set)?.get(item.characterId)?.size ?? 0)
      : 0;
    item.inspector = {
      ...item.inspector,
      setBonus: {
        equippedCount,
        name: template.name,
        requiredForFull: template.requiredForFull,
        perks: template.perks.map((p) => ({
          ...p,
          active: equippedCount >= p.requiredCount,
        })),
      },
    };
  }
}

export function normalizeDestinyInventory(
  profile: DestinyProfileResponse,
  inputDefinitions:
    | Record<string, DestinyItemDefinition>
    | DestinyDefinitionBundle,
  alternatives: "all" | "planner" = "all",
): NormalizedDestinyInventory {
  const definitions = normalizeDefinitions(inputDefinitions);
  const readPlug = createPlugReader(definitions);
  const readStats = createStatReader(definitions);
  const plannerOnly = alternatives === "planner";
  const characters = Object.values(enabledData(profile.characters) ?? {}).map(
    (character): CharacterSummary => {
      const classType = character.classType ?? null;

      return {
        className: getClassName(classType),
        classType,
        emblemBackgroundPath: character.emblemBackgroundPath ?? null,
        id: character.characterId ?? "",
        genderType: character.genderType,
        light: character.light ?? null,
        stats: normalizeCharacterStats(definitions, character.stats),
        gameLoadouts: gameLoadouts(
          profile,
          character.characterId ?? "",
          definitions,
        ),
      };
    },
  );
  const items: NormalizedDestinyItem[] = [];
  let missingGear = false;
  // An unresolved definition is absent from the normalized items and
  // cannot be caught by checking their instance components afterwards.
  function include(
    item: DestinyInventoryItem,
    characterId: string | null,
    isEquipped: boolean,
  ) {
    const normalized = normalizeItem({
      characterId,
      definitions,
      readPlug,
      readStats,
      isEquipped,
      item,
      plannerOnly,
      profile,
      source: characterId === null ? "profile" : "character",
    });
    if (normalized) items.push(normalized);
    else if (
      isGearBucketHash(item.bucketHash) ||
      (item.itemInstanceId && (characterId === null || item.bucketHash == null))
    )
      missingGear = true;
  }

  for (const [characterId, equipment] of Object.entries(
    enabledData(profile.characterEquipment) ?? {},
  )) {
    for (const item of equipment.items ?? []) include(item, characterId, true);
  }

  for (const [characterId, inventory] of Object.entries(
    enabledData(profile.characterInventories) ?? {},
  )) {
    for (const item of inventory.items ?? []) include(item, characterId, false);
  }

  for (const item of enabledData(profile.profileInventory)?.items ?? []) {
    include(item, null, false);
  }

  const postmasterItems = items.filter(
    (item) => item.location === "postmaster",
  );
  const currencies = (enabledData(profile.profileCurrencies)?.items ?? [])
    .map((item) => normalizeCurrency(item, definitions))
    .filter((item): item is CurrencySummary => Boolean(item));

  applySetBonuses(items, definitions);
  // One physical stack consumes one slot. Do not infer the denominator by
  // adding the number of cards we happened to render to the free space.
  const storage = Object.values(definitions.buckets ?? {}).filter(
    (b) => b.scope === 1 && b.location === 2,
  );
  const vault = storage.length === 1 ? storage[0] : undefined;
  const stored = enabledData(profile.profileInventory)?.items;
  const counted =
    vault?.hash &&
    vault.itemCount &&
    Array.isArray(stored) &&
    stored.every((i) => Number.isInteger(i?.bucketHash))
      ? {
          itemCount: stored.filter((i) => i.bucketHash === vault.hash).length,
          capacity: vault.itemCount,
        }
      : undefined;

  return {
    ...(missingGear ? { partial: true } : {}),
    armor: items.filter(
      (item): item is NormalizedArmorItem => item.kind === "armor",
    ),
    characters,
    currencies,
    items,
    postmasterItems,
    postmasterSummary: {
      itemCount: postmasterItems.length,
      quantity: postmasterItems.reduce(
        (total, item) => total + item.quantity,
        0,
      ),
    },
    vaultSummary: counted ?? {
      itemCount: items.filter((item) => item.location === "vault").length,
    },
    weapons: items.filter(
      (item): item is NormalizedWeaponItem => item.kind === "weapon",
    ),
  };
}

export const normalizeArmorInventory = normalizeDestinyInventory;
