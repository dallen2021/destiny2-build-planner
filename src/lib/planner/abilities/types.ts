import type { Item, Draft } from "../model";

export type GuardianClass = 0 | 1 | 2;
export type Role =
  | "classAbility"
  | "movement"
  | "super"
  | "melee"
  | "grenade"
  | "transcendence"
  | "transcendenceGrenade"
  | "aspect"
  | "fragment";
export type Definition = {
  hash: number;
  name: string;
  icon: string | null;
  description: string | null;
  descriptionPerkHash?: number;
};
export type Investment = {
  statHash: number;
  value: number;
  conditional: boolean;
};
export type Plug = Definition & {
  role: Role;
  element?: string;
  keywords: { id: string; hash: number; name: string }[];
  investments: Investment[];
  capacity?: number;
  cost?: number;
  energyTypeHash?: number;
};
export type Socket = {
  index: number;
  role: Role;
  choices: number[];
  empty: number[];
  initial: number | null;
};
export type Subclass = Definition & {
  classType: GuardianClass;
  sockets: Socket[];
};
export type Tier = {
  tierHash: number;
  title: string;
  required: number;
  perks: Definition[];
};
export type Artifact = Definition & { tiers: Tier[] };
export type Catalog = {
  version: string;
  subclasses: Record<number, Subclass>;
  plugs: Record<number, Plug>;
  artifacts: Record<number, Artifact>;
  exotics: Record<
    number,
    Definition & { classType: GuardianClass; intrinsic: Definition }
  >;
};
export type ArtifactPlan = { artifactHash: number; perkHashes: number[] };
export type ArtifactProgress = {
  /** Actual available socket indices. Absent for legacy progressions. */
  enabled?: number[];
  active: ArtifactPlan;
  artifactPoints: number;
  visible: number[];
};
export type EquippedSnapshot = {
  item: Pick<
    Item,
    "itemHash" | "bucketHash" | "classType" | "isEquipped" | "sockets"
  >;
  manifestVersion: string;
};
export type AbilityPlan = {
  version: 1;
  manifestVersion: string;
  classType: GuardianClass;
  subclassHash: number;
  /** Key is the real Bungie socket index. Omit unset sockets. */
  sockets: Record<number, number>;
  /** Omission means no artifact selected for planning. */
  artifact?: ArtifactPlan;
};
/** User choices only. Live account evidence belongs to the current refresh. */
export type AbilityDraft = {
  /** Explicit future planning only. Legacy points never opt in. */
  simulateArtifact?: true;
  plan: AbilityPlan;
  /** Optional total point budget for a simulation, never copied from Bungie. */
  artifactPoints?: number;
};
export type AbilityContext = {
  simulateArtifact?: true;
  characterClass?: GuardianClass;
  /** Selected draft items only, never the entire inventory. */
  gear?: readonly Item[];
  mods?: Draft["mods"];
  /** Raw, same-character equipped item. Never substitute createPlan defaults. */
  equipped?: EquippedSnapshot;
  /** Manual total budget including allocated points, only for offline previews. */
  artifactPoints?: number;
  /** Optional validated account evidence from readArtifactProgress. */
  artifactProgress?: ArtifactProgress;
};
export type Issue = {
  code:
    | "invalid-plan"
    | "stale-manifest"
    | "unknown-subclass"
    | "wrong-class"
    | "unknown-socket"
    | "missing-choice"
    | "invalid-plug"
    | "duplicate-plug"
    | "fragment-energy"
    | "fragment-overflow"
    | "unknown-artifact"
    | "artifact-mismatch"
    | "hidden-perk"
    | "unknown-perk"
    | "duplicate-perk"
    | "tier-locked"
    | "invalid-budget"
    | "artifact-slots"
    | "over-budget";
  index?: number;
  hash?: number;
  tierHash?: number;
};
export type Edit =
  | { kind: "socket"; index: number; plugHash: number | null }
  | { kind: "artifact"; perkHash: number; selected: boolean };
export type Recommendation = {
  id: string;
  kind: "exotic" | "interaction" | "artifact" | "champion";
  status: "planned" | "suggested" | "mismatch";
  reason: string;
  /** Public definition hashes only, including trigger(s) and the benefit. */
  evidence: number[];
  edit?: Edit;
  champion?: "Barrier" | "Overload" | "Unstoppable";
};
