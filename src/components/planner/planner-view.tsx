import type { Item } from "@/lib/planner/model";
import { GameImage } from "./parts";
import { TypeIcon } from "./type-icon";

// Bungie's glyph for each armor slot, from the "Empty Mod Socket" plugs in
// DestinyInventoryItemDefinition. The manifest has no icon for weapon slots, so
// those show the type of the weapon.
const icons = "/common/destiny2_content/icons/";
export const armorSlotIcons: Record<string, string> = {
  Helmet: icons + "5af87586c92c673aa783543d8fd2d8fd.jpg",
  Gauntlets: icons + "9f217880c3b0cfa3cb17ac4929a99e18.jpg",
  Chest: icons + "66684f6d81e57eb6cc60fc9fb56168e1.jpg",
  Legs: icons + "915767bb1f39b166087173954d600f36.jpg",
  "Class Item": icons + "c5f0d737d0cdaf3e1e45167a2096a07c.jpg",
};

// The slot glyphs are light on an opaque gray frame. Brightness becomes the
// alpha, which leaves only the glyph. Render this once.
export function SlotGlyphFilter() {
  return (
    <svg className="glyph-filter" width="0" height="0" aria-hidden="true">
      <filter id="slot-glyph" colorInterpolationFilters="sRGB">
        <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2.2 0 0 0 -0.75" />
      </filter>
    </svg>
  );
}
export function SlotGlyph({ slot, item }: { slot: string; item?: Item }) {
  const path = armorSlotIcons[slot];
  return path ? (
    <span className="slot-glyph" aria-hidden="true">
      <GameImage path={path} />
    </span>
  ) : (
    <TypeIcon type={item?.family} />
  );
}
