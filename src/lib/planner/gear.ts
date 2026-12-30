import type {
  NormalizedPlug,
  NormalizedSocket,
  NormalizedStat,
} from "../destiny/inventory";
import metadata from "./game.json";
import conversions from "./weapon-curves.json";
import type { Item, Mod } from "./model";
import { validRoll } from "./roll-validation";

export { armorHashes } from "./model";
export { canPreviewEnhanced, validRoll } from "./roll-validation";

// Display only. The saved arrays and solver stay Weapons-first.
export const order = [1, 5, 3, 4, 2, 0] as const;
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
// Decode the weapon-to-curve mapping only when a Database roll needs it.
// Different editions still have independent hashes, even for shared rows.
let byWeapon: Map<number, number[][]> | undefined;
export function weaponCurves(): ReadonlyMap<
  number,
  readonly (readonly number[])[]
> {
  if (!byWeapon) {
    const { deltas, refs, sets } = conversions;
    let hash = 0;
    byWeapon = new Map();
    for (let i = 0; i < deltas.length; i++) {
      hash += deltas[i];
      byWeapon.set(hash, sets[refs[i]]);
    }
  }
  return byWeapon;
}

// Only public definitions have an exact unrounded investment in our snapshot.
// Never infer one for an owned copy from the displayed value alone.
function convertedStat(item: Item, stat: NormalizedStat, delta: number) {
  if (item.location !== "catalog" || conversions.version !== game.version)
    return undefined;
  for (const [curveIndex, raw] of weaponCurves().get(item.itemHash) ?? []) {
    const { hash, display } = conversions.curves[curveIndex];
    if (
      hash !== stat.hash ||
      display.length !== (stat.maximum ?? 0) + 1 ||
      display[raw] !== stat.value
    )
      continue;
    return display[Math.max(0, Math.min(raw + delta, display.length - 1))];
  }
}

// ItemStats for an instance already includes its installed roll. Definition
// values omit perks. Sum all investment deltas before applying a display curve.
export function projectWeapon(item: Item, mods: Mod[] = [], catalog = false) {
  if (mods.length && !validRoll(item, mods))
    return item.stats.map((s) => ({ ...s, unsupported: true, value: s.value }));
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
    let preview: number | null | undefined;
    if (!delta) preview = stat.value;
    else if (stat.linear && max) {
      const clipped =
        !catalog &&
        ((stat.value >= max && delta < 0) || (stat.value <= 0 && delta > 0));
      if (!clipped) preview = Math.max(0, Math.min(stat.value + delta, max));
    } else if (catalog && stat.linear === false) {
      preview = convertedStat(item, stat, delta);
    }
    return {
      ...stat,
      unsupported: preview == null,
      value: preview ?? stat.value,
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
    i.state.crafted && !i.state.enhanced && "Crafted",
    i.state.enhanced && "Enhanced",
  ]
    .filter(Boolean)
    .join(" · ");
}

// Normal and reduced-cost Font mods in armorHashes order. This is an
// Armor Charge preview only. Never add it to reported stats or search goals.
const fonts = [
  [4046357305, 1901221009],
  [686455429, 3075302157],
  [1193713026, 1672155562],
  [1781551382, 1255614814],
  [1130820873, 3461249873],
  [633101315, 2771425787],
];
export function equippedFonts(items: readonly Item[]) {
  const stacks = fonts.map(() => 0);
  for (const item of items) {
    if (item.kind !== "armor" || !item.isEquipped) continue;
    for (const s of item.sockets) {
      if (!s.isEnabled) continue;
      const index = fonts.findIndex((pair) => pair.includes(s.plugHash));
      if (index >= 0) stacks[index]++;
    }
  }
  return stacks.map((count) => ({
    count,
    bonus: [0, 20, 40, 50][Math.min(3, count)],
  }));
}
