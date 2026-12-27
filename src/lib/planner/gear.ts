import type {
  NormalizedPlug,
  NormalizedSocket,
  NormalizedStat,
} from "../destiny/inventory";
import metadata from "./game.json";
import type { Item, Mod } from "./model";

// Display only. The saved arrays and solver stay Weapons-first.
export const order = [1, 5, 3, 4, 2, 0] as const;
export const armorHashes = [
  2996146975, 392767087, 1943323491, 1735777505, 144602215, 4244567218,
] as const;
export type Scale = {
  hash: number;
  max: number;
  numeric: boolean;
  linear: boolean;
};
type RefPlug = Omit<NormalizedPlug, "index" | "isEnabled" | "isVisible">;
type Metadata = {
  version: string;
  stats: Record<
    number,
    {
      name: string;
      icon: string | null;
      description?: string;
      sourcePlug?: number;
    }
  >;
  damage: Record<string, { hash: number; icon: string | null }>;
  setIcons: Record<string, string>;
  samples: Record<
    number,
    {
      art?: string;
      flavor?: string;
      watermark?: string;
      traits: { index: number; hashes: number[] }[];
      scales?: Scale[];
      ammo?: number;
      values?: (number | null)[];
    }
  >;
  plugs: Record<number, RefPlug>;
};
export const game = metadata as Metadata;
export function asset(path?: string | null) {
  return path?.startsWith("/common/") && !path.includes("missing_icon")
    ? "https://www.bungie.net" + path
    : undefined;
}
export const ammo = ["", "Primary", "Special", "Heavy"];
export function socket(
  index: number,
  installed: RefPlug | undefined,
  alternatives: RefPlug[],
  role?: string,
): NormalizedSocket {
  const common = { isVisible: true, isEnabled: true, index };
  return {
    ...common,
    ...(installed ?? {
      name: "No selection",
      description: null,
      icon: null,
      category: alternatives[0]?.category ?? null,
      plugHash: 0,
    }),
    role,
    reusablePlugHashes: alternatives.map((p) => p.plugHash),
    reusablePlugs: alternatives.map((p) => ({
      ...p,
      ...common,
      canInsert: true,
    })),
  };
}
export function scaledStats(
  scales: Scale[],
  values: (number | null)[],
): NormalizedStat[] {
  return scales.flatMap(({ hash, max, linear, numeric }, i) =>
    values[i] == null || !game.stats[hash]
      ? []
      : [
          {
            hash,
            maximum: max,
            linear,
            name: game.stats[hash].name,
            value: values[i]!,
            display: numeric ? ("number" as const) : ("bar" as const),
            sortOrder: i,
          },
        ],
  );
}
export function labelSocket(s: NormalizedSocket) {
  if (s.role) return s.role;
  const key = s.category ?? "";
  if (key.includes("intrinsic")) return "Intrinsic";
  if (key.includes("tuning")) return "Tuning";
  if (key.includes("barrel")) return "Barrel";
  if (key.includes("grip")) return "Grip";
  if (key.includes("stock")) return "Stock";
  if (key.includes("magazine")) return "Magazine";
  if (key.includes("origin")) return "Origin";
  if (key.includes("shader")) return "Shader";
  if (/ornament|skin/.test(key)) return "Ornament";
  if (/tracker/.test(key)) return "Tracker";
  if (/masterwork/.test(key)) return "Masterwork";
  if (/enhancement|mod/.test(key)) return "Mod";
  return "Trait";
}
export function choice(s: NormalizedSocket, mods: Mod[] = []): NormalizedPlug {
  const change = mods.find((m) => m.index === s.index);
  return s.reusablePlugs.find((p) => p.plugHash === change?.hash) ?? s;
}
export function validRoll(item: Item, mods: Mod[]) {
  return (
    new Set(mods.map((m) => m.index)).size === mods.length &&
    mods.every((m) =>
      item.sockets.some(
        (s) =>
          s.index === m.index &&
          s.isEnabled &&
          s.isVisible &&
          s.reusablePlugs.some(
            (p) => p.plugHash === m.hash && p.canInsert && p.isEnabled,
          ),
      ),
    )
  );
}
export function replaceChoice(
  mods: Mod[],
  s: NormalizedSocket,
  p: NormalizedPlug,
) {
  const other = mods.filter((m) => m.index !== s.index);
  return s.plugHash === p.plugHash
    ? other
    : [...other, { index: s.index, hash: p.plugHash }];
}
// ItemStats for an instance already includes its installed roll. Definition values
// omit perks. Only project deltas on stat groups with identity interpolation.
export function projectWeapon(item: Item, mods: Mod[] = [], catalog = false) {
  const changes = new Map<number, number>();
  function add(p: NormalizedPlug, factor: number) {
    for (const [key, n] of Object.entries(p.investments ?? {}))
      changes.set(+key, (changes.get(+key) ?? 0) + n * factor);
  }
  for (const s of item.sockets) {
    if (!s.isVisible || !s.isEnabled) continue;
    const p = choice(s, mods);
    if (!catalog && s === p) continue;
    if (!catalog) add(s, -1);
    add(p, 1);
  }
  return item.stats.map((stat) => {
    const delta = changes.get(stat.hash) ?? 0,
      max = stat.maximum;
    const unsupported =
      !!delta &&
      (!stat.linear || !max || (!catalog && stat.value >= max && delta < 0));
    return {
      ...stat,
      unsupported,
      value:
        !unsupported && delta && max
          ? Math.max(0, Math.min(stat.value + delta, max))
          : stat.value,
    };
  });
}
export function selectedRoll(item: Item, mods: Mod[] = []) {
  return item.sockets
    .filter(
      (s) =>
        s.isVisible &&
        s.isEnabled &&
        /^(Trait|Origin|Intrinsic)$/.test(labelSocket(s)),
    )
    .map((s) => choice(s, mods));
}
export function formatDelta(n: number) {
  return n > 0 ? "+" + n : String(n);
}
export function itemStates(i: Item) {
  return [
    i.isEquipped ? "Equipped" : i.location,
    i.state.masterworked && "Masterwork",
    i.state.locked && "Locked",
    i.state.crafted && "Crafted",
    i.state.enhanced && "Enhanced",
  ]
    .filter(Boolean)
    .join(" · ");
}
