import { ChevronsUp } from "lucide-react";
import type { NormalizedPlug } from "@/lib/destiny/inventory";
import { GameImage } from "./parts";

export function EnhancedMark() {
  return <ChevronsUp className="perk-enhanced" size={13} aria-hidden="true" />;
}

// A compact perk beside text. On a choice button the button itself owns
// the ring and checkmark. Always use the plug's flag, never the item's
// enhancement level or a name such as "Enhanced Battery".
export function PerkIcon({ plug }: { plug: NormalizedPlug }) {
  const icon = <GameImage path={plug.icon} />;
  if (!plug.enhanced) return icon;
  return (
    <span className="perk-emblem" aria-hidden="true">
      {icon}
      <EnhancedMark />
    </span>
  );
}
