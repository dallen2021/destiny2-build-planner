import { memo } from "react";
import {
  ArrowUpFromDot,
  Ban,
  Check,
  Eye,
  Hammer,
  Layers,
  LockKeyhole,
  Pin,
  Star,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { isItemTag, type ItemTag } from "@/lib/destiny/tags";
import { game } from "@/lib/planner/gear";
import { SLOTS, WEAPONS, type Item } from "@/lib/planner/model";
import frames from "./champion-frames.json";
import { ammoIcons, weaponIcons } from "./game-icons";
import { ClassIcon, GameImage, statesBeyond } from "./parts";
import { frameOf, tagOrder } from "./vault-view";

export { frameOf, tagOrder };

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
    if (!s.isEnabled) continue;
    const found = byFrame.get(s.plugHash);
    if (found) return found;
  }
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
const tagIcons: Record<ItemTag, typeof Star> = {
  peak: Star,
  keep: ThumbsUp,
  review: Eye,
  slop: Trash2,
  infusion: ArrowUpFromDot,
  build: Layers,
};
export function TagIcon({ tag, size }: { tag: ItemTag; size: number }) {
  const Icon = tagIcons[tag];
  return (
    <Icon
      size={size}
      strokeWidth={size < 13 ? 2.6 : undefined}
      // A star reads best as a solid one.
      fill={tag === "peak" ? "currentColor" : "none"}
      aria-hidden="true"
    />
  );
}
// Room for one tag. A dot says that there are more, and the tooltip names them.
export function TagMark({ tags, size }: { tags?: ItemTag[]; size: number }) {
  const all = tagOrder(tags);
  if (!all.length) return null;
  return (
    <span
      className="tag-mark"
      data-more={all.length > 1 || undefined}
      title={"Tagged " + all.join(", ")}
      aria-hidden="true"
    >
      <TagIcon tag={all[0]} size={size} />
    </span>
  );
}

// The game shows one number for a Guardian: the average of the eight pieces,
// each with the same weight, rounded down. No number while one is unknown.
export function totalPower(gear: Item[]) {
  let sum = 0;
  for (const slot of [...WEAPONS, ...SLOTS]) {
    const power = gear.find((i) => i.slotName === slot)?.power;
    if (power == null) return null;
    sum += power;
  }
  return Math.floor(sum / (WEAPONS.length + SLOTS.length));
}

export const isGear = (i: Item) => i.kind === "weapon" || i.kind === "armor";
// Two pieces a comparison can hold: one slot, and for armor one class.
export const canPair = (a: Item, b: Item) =>
  a.slotName === b.slotName &&
  a.kind === b.kind &&
  (a.kind !== "armor" || a.classType === b.classType);
// Consumables and modifications belong to the account. Bungie returns them with
// the vault, but they take no vault space.
const accountBuckets = new Set([1469714392, 3313201758]);
export const inAccount = (i: Item) =>
  i.location === "account" ||
  (i.location === "vault" && accountBuckets.has(i.bucketHash ?? 0));
export function whereabouts(item: Item, identify: (i: Item) => string) {
  if (inAccount(item)) return "Account";
  const place = identify(item);
  return [place, statesBeyond(item, place)].filter(Boolean).join(" · ");
}
// Frames, archetypes and sets share icons, so these show their name too.
export const namedGroups = ["frame", "archetype", "set"];
// The mark above the count of a group in the vault. Without art of its own a
// group shows its name.
export function GroupMark({
  by,
  name,
  item,
}: {
  by: string;
  name: string;
  item: Item;
}) {
  // Nearly every frame says "Frame" or "Weapon", which only takes room here.
  const text = (
    <span className="group-name">
      {name.replace(/(?<=.) (Frame|Weapon)$/, "")}
    </span>
  );
  const art = weaponIcons[name] ?? ammoIcons[name];
  switch (by) {
    case "type":
    case "ammo":
      return art ? (
        <span className="family-icon">
          <GameImage path={art} fallback={text} />
        </span>
      ) : (
        text
      );
    case "class":
      return item.classType == null || item.classType > 2 ? (
        text
      ) : (
        <ClassIcon cls={item.classType} />
      );
    case "element":
      return item.damageType.name ? <ElementIcon item={item} /> : text;
    case "frame":
    case "archetype":
      return (
        <>
          {name === "Exotic" ? (
            <i className="gem" data-rarity="exotic" />
          ) : (
            <GameImage path={frameOf(item)?.icon} />
          )}
          {text}
        </>
      );
    case "set":
      return (
        <>
          <GameImage path={item.inspector?.setBonus?.perks[0]?.icon} />
          {text}
        </>
      );
    case "rarity":
      return <i className="gem" data-rarity={name.toLowerCase()} />;
    case "tier":
      return item.gearTier ? <Tier item={item} /> : text;
    case "tag":
      return isItemTag(name) ? <TagIcon tag={name} size={24} /> : text;
    default:
      return text;
  }
}

type FaceProps = {
  item: Item;
  tags?: ItemTag[];
  pinned: boolean;
  excluded: boolean;
  // Says that a Guardian wears it, where the place alone doesn’t.
  worn?: boolean;
};
// The art and the bar. A search changes neither, so typing leaves them alone.
export const Face = memo(function Face({
  item,
  tags,
  pinned,
  excluded,
  worn,
}: FaceProps) {
  const gear = isGear(item);
  const { locked, crafted } = item.state;
  return (
    <>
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
            {crafted && !item.state.enhanced && (
              <Hammer className="tile-crafted" size={12} />
            )}
          </>
        )}
        {(pinned || excluded || locked || worn) && (
          <span className="tile-corner">
            {worn && <Check size={12} strokeWidth={3.5} />}
            {pinned && <Pin size={12} />}
            {excluded && <Ban size={12} />}
            {locked && <LockKeyhole className="tile-locked" size={12} />}
          </span>
        )}
      </span>
      {(gear || item.quantity > 1) && (
        <span
          className="tile-bar"
          data-tagged={!!tags?.length || undefined}
          aria-hidden="true"
        >
          <TagMark tags={tags} size={11} />
          <ChampionIcon type={champion(item)} />
          <ElementIcon item={item} />
          <b>{item.quantity > 1 ? item.quantity : item.power}</b>
        </span>
      )}
    </>
  );
});

type TileProps = Omit<FaceProps, "worn"> & {
  id: string;
  // Where it is, in words.
  place?: string;
  stop: boolean;
  isOpen: boolean;
  // Why it is faded.
  faded?: string;
  draft: boolean;
  picked: boolean;
  saved: boolean;
  // A move in game has it, and isn't settled yet.
  moving: boolean;
};
// A vault holds over a thousand of these, so one only draws again when its own
// state changes. The board handles its clicks.
export const Tile = memo(function Tile({
  id,
  item,
  place,
  tags,
  stop,
  isOpen,
  faded,
  draft,
  picked,
  pinned,
  excluded,
  saved,
  moving,
}: TileProps) {
  const gear = isGear(item);
  const { masterworked, crafted } = item.state;
  const label = [
    picked && "Comparing",
    moving && "Moving",
    faded,
    item.name,
    gear && (item.family ?? item.slotName),
    item.gearTier ? "Tier " + item.gearTier : "",
    gear && item.power != null && item.power + " Power",
    item.damageType.name,
    champion(item),
    item.kind === "armor" && frameOf(item)?.name,
    item.quantity > 1 && item.quantity + " held",
    place,
    draft && "In build",
    pinned && "Pinned",
    excluded && "Excluded",
    saved && "Saved",
    ...tagOrder(tags),
  ]
    .filter(Boolean)
    .join(" · ");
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
      data-faded={!!faded || undefined}
      data-moving={moving || undefined}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      // Gear has a summary of its own.
      title={gear ? undefined : item.name}
      tabIndex={stop ? 0 : -1}
    >
      <Face item={item} tags={tags} pinned={pinned} excluded={excluded} />
    </button>
  );
});
