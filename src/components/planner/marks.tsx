import { memo } from "react";
import {
  ArrowUpFromDot,
  Ban,
  Eye,
  Hammer,
  Layers,
  LockKeyhole,
  Pin,
  Star,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import type { ItemTag } from "@/lib/destiny/tags";
import { game } from "@/lib/planner/gear";
import type { Item } from "@/lib/planner/model";
import frames from "./champion-frames.json";
import { GameImage, statesBeyond } from "./parts";

// Bungie's own icons, from DestinyBreakerTypeDefinition.
const breaker = "/common/destiny2_content/icons/DestinyBreakerTypeDefinition_";
export const champions = {
  Barrier: breaker + "07b9ba0194e85e46b258b04783e93d5d.png",
  Overload: breaker + "da558352b624d799cf50de14d7cb9565.png",
  Unstoppable: breaker + "825a438c85404efd6472ff9e97fc7251.png",
};
export type Champion = keyof typeof champions;
const byFrame = new Map<number, Champion>([
  ...frames.barrier.map((h) => [h, "Barrier"] as const),
  ...frames.overload.map((h) => [h, "Overload"] as const),
  ...frames.unstoppable.map((h) => [h, "Unstoppable"] as const),
]);
// The frame decides which Champion a weapon stuns. A frame newer than the
// table shows no icon instead of a guess.
export function champion(item: Item): Champion | undefined {
  if (item.kind !== "weapon") return;
  for (const s of item.sockets) {
    const found = byFrame.get(s.plugHash);
    if (found) return found;
  }
}
// The weapon frame or the armor archetype.
export function frameOf(item: Item) {
  return item.kind === "armor"
    ? item.inspector?.archetype
    : item.sockets.find(
        (s) => s.role === "Intrinsic" || s.category === "intrinsics",
      );
}
export function ElementIcon({ item }: { item: Item }) {
  const { name, icon } = item.damageType;
  return name ? (
    <GameImage
      // The live icon path is often a white copy on another host path.
      path={game.damage[name]?.icon ?? icon}
      className="element"
      alt={name}
    />
  ) : null;
}
export function ChampionIcon({ type }: { type?: Champion }) {
  return type ? (
    <GameImage path={champions[type]} className="champion" alt={type} />
  ) : null;
}
export function Season({ item }: { item: Item }) {
  const { ornamentWatermark, watermark, featuredWatermark } = item.iconLayers;
  return (
    <GameImage
      path={ornamentWatermark ?? watermark ?? featuredWatermark}
      className="tile-layer"
      lazy
    />
  );
}
export function Tier({ item }: { item: Item }) {
  const tier = item.gearTier ?? 0;
  return tier > 0 ? (
    <span className="pips" aria-hidden="true">
      {Array.from({ length: Math.min(5, tier) }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  ) : null;
}
export const tagIcons: Record<ItemTag, typeof Star> = {
  peak: Star,
  keep: ThumbsUp,
  review: Eye,
  slop: Trash2,
  infusion: ArrowUpFromDot,
  build: Layers,
};

export const isGear = (i: Item) => i.kind === "weapon" || i.kind === "armor";
// Two pieces a comparison can hold: one slot, and for armor one class.
export const canPair = (a: Item, b: Item) =>
  a.slotName === b.slotName &&
  a.kind === b.kind &&
  (a.kind !== "armor" || a.classType === b.classType);
// Consumables and modifications belong to the account. Bungie returns them with
// the vault, but they take no vault space.
const accountBuckets = new Set([1469714392, 3313201758]);
export const inAccount = (i: Item) => accountBuckets.has(i.bucketHash ?? 0);
export function whereabouts(item: Item, identify: (i: Item) => string) {
  if (inAccount(item)) return "Account";
  const place = identify(item);
  return [place, statesBeyond(item, place)].filter(Boolean).join(" · ");
}
type TileProps = {
  id: string;
  item: Item;
  label: string;
  tag?: ItemTag;
  stop: boolean;
  isOpen: boolean;
  faded: boolean;
  draft: boolean;
  picked: boolean;
  pinned: boolean;
  excluded: boolean;
};
// A vault holds over a thousand of these, so one only draws again when its own
// state changes. The board handles its clicks.
export const Tile = memo(function Tile({
  id,
  item,
  label,
  tag,
  stop,
  isOpen,
  faded,
  draft,
  picked,
  pinned,
  excluded,
}: TileProps) {
  const gear = isGear(item);
  const { masterworked, locked, crafted } = item.state;
  const Tag = tag && tagIcons[tag];
  return (
    <button
      type="button"
      className="tile"
      data-id={id}
      data-rarity={item.rarity?.toLowerCase()}
      data-kind={item.kind}
      data-masterwork={(gear && masterworked) || undefined}
      data-crafted={crafted || undefined}
      data-draft={draft || undefined}
      data-picked={picked || undefined}
      data-faded={faded || undefined}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      title={item.name}
      tabIndex={stop ? 0 : -1}
    >
      <span className="tile-art">
        <GameImage
          path={item.icon}
          className="tile-face"
          lazy
          fallback={<small aria-hidden="true">{item.name}</small>}
        />
        <GameImage path={item.iconLayers.overlay} className="tile-layer" lazy />
        {gear && (
          <>
            <Season item={item} />
            <Tier item={item} />
            <GameImage path={frameOf(item)?.icon} className="tile-frame" lazy />
            {crafted && <Hammer className="tile-crafted" size={12} />}
          </>
        )}
        {(pinned || excluded || locked) && (
          <span className="tile-corner">
            {pinned && <Pin size={12} />}
            {excluded && <Ban size={12} />}
            {locked && <LockKeyhole className="tile-locked" size={12} />}
          </span>
        )}
      </span>
      {(gear || item.quantity > 1) && (
        <span className="tile-bar" aria-hidden="true">
          {Tag && <Tag size={11} strokeWidth={2.6} />}
          <ChampionIcon type={champion(item)} />
          <ElementIcon item={item} />
          <b>{item.quantity > 1 ? item.quantity : item.power}</b>
        </span>
      )}
    </button>
  );
});
