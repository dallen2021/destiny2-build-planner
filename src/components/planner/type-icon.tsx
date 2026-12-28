import { GameImage } from "./parts";
import { ammoIcons, weaponIcons } from "./game-icons";

// The silhouettes sit on a half-transparent frame. Doubling the alpha and
// taking one away leaves only the glyph, on any background. Render this once
// on each page that shows them.
export function GlyphFilter() {
  return (
    <svg className="glyph-filter" width="0" height="0" aria-hidden="true">
      <filter id="glyph" colorInterpolationFilters="sRGB">
        <feComponentTransfer>
          <feFuncA type="linear" slope="2" intercept="-1.02" />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}
export function TypeIcon({ type }: { type?: string | null }) {
  const path = weaponIcons[type ?? ""];
  return path ? (
    <span className="type-icon" aria-hidden="true">
      <GameImage path={path} lazy />
    </span>
  ) : null;
}
export function AmmoIcon({ ammo }: { ammo?: string | null }) {
  const path = ammoIcons[ammo ?? ""];
  return path ? (
    <span className="type-icon ammo" aria-hidden="true">
      <GameImage path={path} lazy />
    </span>
  ) : null;
}
