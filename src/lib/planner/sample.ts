import manifest from "./sample-manifest.json";
import {
  ARMOR_SLOT_BY_BUCKET_HASH,
  WEAPON_SLOT_BY_BUCKET_HASH,
  type NormalizedPlug,
  type CharacterSummary,
} from "../destiny/inventory";
import { SLOTS, STATS, values, plus, type Item } from "./model";

// Names, icons, set membership and weapon definitions come from the public
// English manifest. These instances, rolls, costs and character stats are examples.
const heroes = ["Titan", "Hunter", "Warlock"];
const characters: CharacterSummary[] = ([1, 0, 2] as const).map((cls) => ({
  className: heroes[cls],
  classType: cls,
  emblemBackgroundPath: null,
  id: "sample-" + cls,
  light: 400,
  stats: [],
}));
const exotic = [4057875770, 3960926756, 3787517196];
const activeWeapon = [347366834, 174192097, 1851777734];
const rolls = [
  [34, 5, 5, 23, 17, 5],
  [5, 32, 18, 26, 5, 5],
  [20, 5, 5, 34, 23, 5],
  [26, 20, 5, 32, 5, 5],
  [5, 31, 24, 5, 18, 5],
  [5, 24, 5, 17, 5, 32],
  [5, 5, 18, 5, 32, 22],
  [29, 5, 5, 5, 25, 18],
  [5, 23, 32, 5, 5, 16],
  [5, 17, 5, 5, 28, 33],
  [18, 5, 5, 23, 34, 5],
];
const plug = (
  name: string,
  index: number,
  category: string,
  hash: number,
): NormalizedPlug => ({
  name,
  index,
  category,
  plugHash: hash,
  description: null,
  icon: null,
  isVisible: true,
  isEnabled: true,
  canInsert: true,
});
const mods = STATS.flatMap((name, i) =>
  [5, 10].map((n) => ({
    ...plug(
      (n === 5 ? "Minor " : "") + name + " Mod",
      0,
      "enhancements.v2_general",
      1000 + i * 20 + n,
    ),
    changes: { [name]: n },
    cost: n === 5 ? 1 : 3,
  })),
);
const items: Item[] = [];
for (const raw of manifest.items) {
  const isWeapon = raw.kind === 3;
  const armor = raw.kind === 2;
  const slot =
    ARMOR_SLOT_BY_BUCKET_HASH[raw.bucket] ??
    WEAPON_SLOT_BY_BUCKET_HASH[raw.bucket] ??
    "Subclass";
  const index = SLOTS.indexOf(slot);
  const setIndex = manifest.sets.findIndex((s) => s.members.includes(raw.hash));
  const set = manifest.sets[setIndex];
  const target =
    characters.find((c) => c.classType === raw.cls) ?? characters[0];
  const special = exotic[raw.cls];
  const specialSlot = manifest.items.find((i) => i.hash === special)?.bucket;
  // Mix the first two sets in opposite orders on the sample Hunter.
  const firstSet = raw.cls === 1 ? 1 : 0;
  const equippedSet = index < 3 ? firstSet : 1 - firstSet;
  const worn = armor
    ? raw.hash === special ||
      (specialSlot !== raw.bucket && setIndex === equippedSet)
    : isWeapon
      ? activeWeapon.includes(raw.hash)
      : true;
  const tier = worn || setIndex < 2 ? 5 : 3 + (raw.hash % 3);
  const roll =
    rolls[
      worn ? index : (Math.max(setIndex, 0) * 3 + index + 3) % rolls.length
    ];
  const stats = armor
    ? STATS.map((name, i) => ({ name, value: roll[i] }))
    : Object.entries(raw.stats ?? {}).map(([name, value]) => ({
        name,
        value: value as number,
      }));
  const id = "sample-" + raw.hash;
  const held = worn || setIndex === 2;
  const item: Item = {
    id,
    itemHash: raw.hash,
    itemInstanceId: id,
    icon: "/common/destiny2_content/icons/" + raw.icon,
    name: raw.name,
    rarity: raw.rarity,
    tier: raw.rarity,
    kind: armor ? "armor" : isWeapon ? "weapon" : "unknown",
    gearTier: tier,
    weaponTier: isWeapon ? tier : null,
    quantity: 1,
    power: 400,
    description: raw.label,
    classType: raw.cls as 0 | 1 | 2 | 3,
    className: heroes[raw.cls] ?? "Any",
    isEquipped: worn,
    location: worn ? "equipped" : held ? "carried" : "vault",
    characterId: held ? target.id : null,
    bucketHash: raw.bucket,
    bucket: { name: slot, hash: raw.bucket, scope: "character" },
    slotName: slot,
    slot: { hash: raw.bucket, name: slot, order: index },
    state: {
      adept: false,
      canTransfer: true,
      canEquip: true,
      locked: raw.hash % 11 === 1,
      masterworked: worn,
      enhanced: false,
      tracked: false,
      crafted: false,
    },
    iconLayers: {
      background: null,
      featuredWatermark: null,
      ornamentWatermark: null,
      overlay: null,
      shelvedWatermark: null,
      watermark: null,
    },
    damageType: {
      name: raw.damage ?? null,
      hash: null,
      color: null,
      icon: null,
    },
    masterwork: null,
    ornament: null,
    setData: null,
    perks: [],
    inspector: {
      energy: armor ? { capacity: 10, used: 7 + (raw.hash % 3) } : null,
      setBonus: set
        ? {
            name: set.name,
            requiredForFull: 4,
            equippedCount: 0,
            perks: set.perks.map((p) => ({ ...p, active: false })),
          }
        : null,
    },
    stats: stats.map((s, i) => ({
      ...s,
      hash: i + 1,
      sortOrder: i,
      display: "bar",
    })),
    statTotal: stats.reduce((s, v) => s + v.value, 0),
    sockets: armor
      ? [
          {
            ...plug("Empty Mod Socket", 0, "enhancements.v2_general", 999),
            cost: 0,
            reusablePlugHashes: mods.map((m) => m.plugHash),
            reusablePlugs: mods,
          },
        ]
      : (raw.traits ?? []).map((t, i) => ({
          ...plug(t.name, i, t.category, 200 + i),
          reusablePlugHashes: t.choices.map((_, j) => 300 + i + j),
          reusablePlugs: t.choices.map((n, j) =>
            plug(n, i, t.category, 300 + i + j),
          ),
        })),
  };
  items.push(item);
  if (raw.hash === 2171478765) {
    const other = item.sockets.map((s) => {
      const [alt] = s.reusablePlugs;
      return alt
        ? {
            ...alt,
            reusablePlugs: [
              plug(s.name, s.index, s.category ?? "", s.plugHash),
            ],
            reusablePlugHashes: [s.plugHash],
          }
        : s;
    });
    items.push({
      ...item,
      id: id + "-2",
      itemInstanceId: id + "-2",
      sockets: other,
      stats: item.stats.map((s) =>
        s.name === "Handling" ? { ...s, value: s.value + 6 } : s,
      ),
    });
  }
}
for (const c of characters) {
  if (c !== characters[0])
    for (const w of items.filter(
      (i) =>
        i.kind === "weapon" &&
        i.isEquipped &&
        i.characterId === characters[0].id,
    )) {
      const id = w.id + "-" + c.id;
      items.push({ ...w, id, itemInstanceId: id, characterId: c.id });
    }
  const worn = items.filter(
    (i) => i.kind === "armor" && i.isEquipped && i.characterId === c.id,
  );
  const total = worn.reduce(
    (s, i) => plus(s, values(i)),
    [10, 10, 0, -10, 10, 0],
  );
  c.stats = STATS.map((name, i) => ({
    name,
    hash: i + 1,
    value: total[i],
    sortOrder: i,
    display: "bar",
  }));
}
export const SAMPLE = {
  characters,
  items,
  manifestVersion: manifest.version,
  membershipType: 0,
  membershipId: "sample",
  fetchedAt: "",
  partial: false,
  manifestMissingDefinitionCount: 0,
};
