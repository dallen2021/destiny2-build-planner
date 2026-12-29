import type { NormalizedPlug } from "../destiny/inventory";
import type { Item, Mod } from "./model";

// The English catalog also flags some mods as enhanced. Only weapon perk
// sockets support this preview. New roles need verification before use.
const perkRoles = new Set([
  "Arrow",
  "Barrel",
  "Battery",
  "Blade",
  "Bolt",
  "Bowstring",
  "Enhanced Trait",
  "Grip",
  "Guard",
  "Haft",
  "Launcher Barrel",
  "Magazine",
  "Origin",
  "Rail",
  "Stock",
  "Trait",
]);

export function canPreviewEnhanced(item: Item, index: number, hash: number) {
  if (
    item.location !== "catalog" ||
    item.itemInstanceId !== null ||
    item.kind !== "weapon" ||
    !hash
  )
    return false;

  const sockets = item.sockets.filter((s) => s.index === index);
  const [socket] = sockets;
  if (
    sockets.length !== 1 ||
    !socket.isVisible ||
    !socket.isEnabled ||
    !perkRoles.has(socket.role ?? "")
  )
    return false;

  const candidates = socket.reusablePlugs.filter((p) => p.plugHash === hash);
  const [perk] = candidates;
  if (
    candidates.length !== 1 ||
    !perk.enhanced ||
    !perk.category ||
    perk.index !== index ||
    !perk.isVisible ||
    !perk.isEnabled ||
    !perk.canInsert
  )
    return false;

  // The standard version may be the default. Names only corroborate an
  // existing pair, never select a hash. Golden Tricorn uses a suffix.
  // "Enhanced Battery" is the actual name of both versions.
  const name = perk.name.replace(/ Enhanced$/, "");
  const standard = (p: NormalizedPlug) =>
    !p.enhanced &&
    p.plugHash !== hash &&
    p.plugHash !== 0 &&
    p.index === index &&
    p.isEnabled &&
    p.isVisible &&
    p.category === perk.category &&
    p.name === name;
  return (
    standard(socket) ||
    socket.reusablePlugs.some((p) => p.canInsert && standard(p))
  );
}

// Search and roll previews must agree on which alternatives this copy offers.
export function usableAlternative(socket: NormalizedPlug, plug: NormalizedPlug) {
  return (
    socket.isEnabled &&
    socket.isVisible &&
    plug.index === socket.index &&
    plug.canInsert &&
    plug.isVisible &&
    plug.isEnabled
  );
}

export function validRoll(item: Item, mods: Mod[]) {
  return (
    new Set(mods.map((m) => m.index)).size === mods.length &&
    mods.every((m) =>
      item.sockets.some(
        (s) =>
          s.index === m.index &&
          s.reusablePlugs.some(
            (p) =>
              p.plugHash === m.hash &&
              usableAlternative(s, p) &&
              (item.location !== "catalog" ||
                !p.enhanced ||
                canPreviewEnhanced(item, s.index, p.plugHash)),
          ),
      ),
    )
  );
}
