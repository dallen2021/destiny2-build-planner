// Build the read-only Database from the same English SQLite manifest as the sample.
// node scripts/index-gear.mjs /path/to/world_sql_content_….content <manifest version>
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const dir = "src/lib/planner/";
const sample = JSON.parse(readFileSync(dir + "sample-manifest.json", "utf8"));
if (!process.argv[2] || process.argv[3] !== sample.version)
  throw Error(
    "Provide the English world file and matching sample manifest version.",
  );
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const queries = new Map();
function get(table, hash) {
  if (!hash) return {};
  if (!queries.has(table))
    queries.set(
      table,
      db.prepare("SELECT json FROM Destiny" + table + "Definition WHERE id=?"),
    );
  const row = queries.get(table).get(hash | 0);
  return row ? JSON.parse(row.json) : {};
}
function* records(table) {
  for (const { json } of db
    .prepare("SELECT json FROM Destiny" + table + "Definition")
    .iterate())
    yield JSON.parse(json);
}
const label = (x) => x?.displayProperties?.name;
const icon = (x) =>
  x?.displayProperties?.icon?.startsWith("/common/")
    ? x.displayProperties.icon
    : null;
const glyph = (x) => get("Icon", x.displayProperties?.iconHash).foreground;
const meta = {
  version: sample.version,
  stats: {},
  damage: {},
  setIcons: {},
  samples: {},
  plugs: {},
};
for (const s of records("Stat"))
  if (label(s))
    meta.stats[s.hash] = {
      name: label(s),
      icon: icon(s),
      description: s.displayProperties.description || undefined,
    };
for (const d of records("DamageType"))
  if (label(d)) meta.damage[label(d)] = { hash: d.hash, icon: icon(d) };
for (const set of records("EquipableItemSet"))
  for (const p of set.setPerks ?? []) {
    const d = get("SandboxPerk", p.sandboxPerkHash);
    if (label(d) && icon(d)) meta.setIcons[label(d)] = icon(d);
  }
// Curated upgrade foregrounds. Never use the frame, tier or MW background as a stat icon.
// This allowlist intentionally does not conflate Accuracy and Aim Assistance.
for (const [stat, h] of Object.entries({
  2961396640: 3353797898,
  3614673599: 3928770367,
  2523465841: 4105787909,
  4188031367: 4283235143,
  1240592695: 150943607,
  4006394725: 154072939,
  943549884: 518224747,
  4043523819: 1486919755,
  155624089: 1590375901,
  447667954: 2203506848,
  1591432999: 892374263,
  1842278586: 3557020689,
  3085395333: 251185977,
  602570185: 799543677,
})) {
  const p = get("InventoryItem", h);
  if (
    !p.investmentStats?.some((s) => String(s.statTypeHash) === stat) ||
    !glyph(p)
  )
    throw Error("Review icon " + h);
  if (!meta.stats[stat].icon)
    Object.assign(meta.stats[stat], { icon: glyph(p), sourcePlug: h });
}
const output = { version: sample.version, items: [], plugs: {}, groups: {} };
const conversions = { version: sample.version, curves: [], weapons: {} };
const curveIds = new Map();

// The client only needs a shared display table and the raw investment for
// each affected stat. Do not reverse-engineer raw values from a rounded bar.
function displayAt(points, raw, magazine) {
  const end = points.findIndex((p) => p.value >= raw);
  if (end < 0) return null;
  const right = points[end];
  if (right.value === raw) return right.weight;
  if (!end) return null;
  const left = points[end - 1];
  const width = right.value - left.value;
  const numerator =
    left.weight * (right.value - raw) + right.weight * (raw - left.value);
  const low = Math.floor(numerator / width);
  // Bungie's definition baselines round ties to even. Where the magazine
  // rounding conventions disagree, withhold that particular value.
  if (2 * (numerator - low * width) === width) {
    if (magazine && low % 2 === 0) return null;
    return low % 2 === 0 ? low : low + 1;
  }
  return Math.round(numerator / width);
}

function indexConversions(definition, row, scales) {
  const affected = new Set();
  for (const socket of row.sockets) {
    for (const id of [socket.active, ...socket.pool]) {
      const plug = output.plugs[id];
      if (!plug || plug.enhanced) continue;
      for (const key of Object.keys(plug.investments ?? {})) affected.add(+key);
    }
  }
  if (!affected.size) return;
  const group = get("StatGroup", row.group);
  for (const [i, { hash, linear, max }] of scales.entries()) {
    if (linear || !affected.has(hash) || row.values[i] == null) continue;
    const investments = (definition.investmentStats ?? []).filter(
      (s) => s.statTypeHash === hash,
    );
    if (investments.length !== 1 || investments[0].isConditionallyActive)
      continue;
    const raw = investments[0].value;
    const points = group.scaledStats[i].displayInterpolation;
    if (
      !Number.isInteger(raw) ||
      raw < 0 ||
      raw > max ||
      !points?.length ||
      points.some(
        (p, j) =>
          !Number.isInteger(p.value) ||
          !Number.isInteger(p.weight) ||
          (j && p.value <= points[j - 1].value),
      )
    )
      continue;
    const key = JSON.stringify([hash, max, points]);
    if (!curveIds.has(key)) {
      const magazine = meta.stats[hash]?.name === "Magazine";
      const display = Array.from({ length: max + 1 }, (_, n) =>
        displayAt(points, n, magazine),
      );
      curveIds.set(key, conversions.curves.length);
      conversions.curves.push({ hash, display });
    }
    const curve = curveIds.get(key);
    if (conversions.curves[curve].display[raw] !== row.values[i]) continue;
    (conversions.weapons[row.hash] ??= []).push([curve, raw]);
  }
}
const samples = new Map(sample.items.map((i) => [i.hash, i]));
function plug(id) {
  if (!id) return;
  if (output.plugs[id]) return output.plugs[id];
  const d = get("InventoryItem", id);
  if (!label(d) || d.redacted || !d.plug) return;
  const changes = Object.fromEntries(
    (d.investmentStats ?? [])
      .filter(
        (s) =>
          s.value &&
          !s.isConditionallyActive &&
          meta.stats[s.statTypeHash] &&
          s.statTypeHash !== 3578062600,
      )
      .map((s) => [s.statTypeHash, s.value]),
  );
  const cat = d.plug.plugCategoryIdentifier;
  return (output.plugs[id] = {
    plugHash: id,
    name: label(d),
    category: cat,
    description: d.displayProperties.description || null,
    icon: icon(d),
    cost: d.plug.energyCost?.energyCost,
    investments: Object.keys(changes).length ? changes : undefined,
    enhanced: d.itemTypeDisplayName?.startsWith("Enhanced") || undefined,
  });
}
const groups = new Map();
function scales(id) {
  if (groups.has(id)) return groups.get(id);
  const stats = (get("StatGroup", id).scaledStats ?? []).map((s) => ({
    hash: s.statHash,
    max: s.maximumValue,
    numeric: s.displayAsNumeric,
    linear:
      s.displayInterpolation?.length >= 2 &&
      s.displayInterpolation.every((p) => p.value === p.weight),
  }));
  groups.set(id, stats);
  return (output.groups[id] = stats);
}
const sets = new Map();
function pool(id) {
  if (!id) return [];
  if (!sets.has(id))
    sets.set(
      id,
      (get("PlugSet", id).reusablePlugItems ?? []).filter(
        (p) => p.currentlyCanRoll !== false,
      ),
    );
  return sets.get(id);
}
const allowedBuckets = [
  1498876634, 2465295065, 953998645, 3448274439, 3551918588, 14239492, 20886954,
  1585787867,
];
const trustStandard = new Set([
  "Arrowhead Brake",
  "Chambered Compensator",
  "Corkscrew Rifling",
  "Extended Barrel",
  "Fluted Barrel",
  "Full Bore",
  "Hammer-Forged Rifling",
  "Polygonal Rifling",
  "Smallbore",
  "Accurized Rounds",
  "Appended Mag",
  "Tactical Mag",
  "Extended Mag",
  "Steady Rounds",
  "Alloy Magazine",
  "Flared Magwell",
]);
for (const d of records("InventoryItem")) {
  if (
    ![2, 3].includes(d.itemType) ||
    !allowedBuckets.includes(d.inventory?.bucketTypeHash) ||
    d.redacted ||
    !label(d) ||
    !icon(d) ||
    !d.equippable
  )
    continue;
  const armor = d.itemType === 2;
  const slots = [],
    sampleItem = samples.get(d.hash),
    group = d.stats?.statGroupHash;
  const stats = scales(group);
  const collectible = get("Collectible", d.collectibleHash);
  // A collectible can instead say that a random roll cannot be reclaimed.
  // Neither that warning nor a different edition's source is a drop source.
  const source = collectible.sourceString?.trim();
  const row = {
    hash: d.hash,
    source:
      !collectible.redacted &&
      collectible.itemHash === d.hash &&
      source &&
      !/^Random Perks:/i.test(source)
        ? source
        : undefined,
    name: label(d),
    type: d.itemTypeDisplayName,
    kind: armor ? "armor" : "weapon",
    icon: icon(d),
    bucket: d.inventory.bucketTypeHash,
    rarity: d.inventory.tierTypeName,
    classType: d.classType,
    flavor: d.flavorText,
    art: d.screenshot,
    watermark: d.iconWatermark,
    group,
    damage: label(get("DamageType", d.defaultDamageTypeHash)),
    ammo: d.equippingBlock?.ammoType,
    values: armor
      ? undefined
      : stats.map((s) => d.stats?.stats?.[s.hash]?.value ?? null),
    sockets: slots,
  };
  const slotsByIndex = new Map();
  for (const c of d.sockets?.socketCategories ?? [])
    for (const k of c.socketIndexes)
      slotsByIndex.set(k, label(get("SocketCategory", c.socketCategoryHash)));
  for (const [index, s] of (d.sockets?.socketEntries ?? []).entries()) {
    const section = slotsByIndex.get(index);
    if (!section || !s.defaultVisible || /COSMETIC/.test(section)) continue;
    const fixed = plug(s.singleInitialItemHash);
    const cat = fixed?.category ?? "";
    if (/tracker|enhancers|memento|counter/.test(cat)) continue;
    if (armor && cat !== "intrinsics") continue;
    const candidates = pool(s.randomizedPlugSetHash ?? s.reusablePlugSetHash);
    const master = cat.includes("masterworks");
    const mod = section === "WEAPON MODS";
    const poolAllowed =
      !!s.randomizedPlugSetHash || master || mod || cat === "origins";
    const filter = (
      get("SocketType", s.socketTypeHash).plugWhitelist ?? []
    ).map((i) => i.categoryIdentifier);
    const options = [];
    if (poolAllowed)
      for (const e of candidates) {
        const p = plug(e.plugItemHash);
        if (
          !p ||
          !filter.includes(p.category) ||
          p.plugHash === fixed?.plugHash
        )
          continue;
        if (master) {
          if (!p.name.startsWith("Masterworked:")) continue;
          const stat = p.name.slice(14);
          if (
            !stats.some(
              (s) =>
                meta.stats[s.hash]?.name === stat ||
                (stat === "Target Acquisition" &&
                  meta.stats[s.hash]?.name === "Accuracy"),
            )
          )
            continue;
          if (
            row.type === "Hand Cannon" &&
            !["Handling", "Stability", "Range", "Reload Speed"].includes(stat)
          )
            continue;
        }
        if (
          row.type !== "Shotgun" &&
          ["Full Choke", "Rifled Barrel", "Assault Mag"].includes(p.name)
        )
          continue;
        if (master && options.some((id) => output.plugs[id].name === p.name))
          continue;
        if (
          d.hash === 810474118 &&
          (index === 1 || index === 2) &&
          !trustStandard.has(p.name)
        )
          continue;
        if (mod && !master && /^(Adept |Empty )/.test(p.name)) continue;
        if (!options.includes(p.plugHash)) options.push(p.plugHash);
      }
    if (!fixed && !options.length) continue;
    const first = fixed ?? output.plugs[options[0]];
    const role = master
      ? "Masterwork"
      : mod
        ? "Mod"
        : first.category === "intrinsics"
          ? "Intrinsic"
          : first.category === "origins"
            ? "Origin"
            : get("InventoryItem", first.plugHash).itemTypeDisplayName ||
              "Perk";
    slots.push({
      index,
      role,
      active: master ? undefined : fixed?.plugHash,
      pool: options,
    });
  }
  if (!armor) indexConversions(d, row, stats);
  output.items.push(row);
  if (sampleItem) {
    const traits = [];
    for (const t of sampleItem.traits ?? []) {
      const s = slots.find((s) =>
        [s.active, ...s.pool].some((h) => output.plugs[h]?.name === t.name),
      );
      if (!s) {
        console.warn("Missing trait", d.hash, t.name);
        continue;
      }
      const matches = [s.active, ...s.pool].filter((h) => h && output.plugs[h]);
      const hashes = [t.name, ...t.choices]
        .map((name) =>
          matches.find(
            (h) => output.plugs[h].name === name && !output.plugs[h].enhanced,
          ),
        )
        .filter(Boolean);
      if (hashes.length) traits.push({ index: s.index, hashes });
    }
    if (armor)
      for (const s of slots)
        if (s.role === "Intrinsic" && s.active)
          traits.push({ index: s.index, hashes: [s.active] });
    for (const t of traits)
      for (const h of t.hashes) meta.plugs[h] = output.plugs[h];
    meta.samples[d.hash] = {
      art: row.art,
      flavor: row.flavor || undefined,
      watermark: row.watermark,
      traits,
      scales: armor ? undefined : stats,
      ammo: row.ammo,
      values: row.values,
    };
  }
}
for (const p of pool(731468111)) {
  const d = get("InventoryItem", p.plugItemHash);
  if (
    d.plug?.plugCategoryIdentifier === "enhancements.v2_general" &&
    /^(Minor )?(Health|Melee|Grenade|Super|Class|Weapons) Mod$/.test(
      label(d),
    ) &&
    d.investmentStats?.some((s) => s.value === 5 || s.value === 10)
  )
    meta.plugs[d.hash] = plug(d.hash);
}
meta.plugs[1980618587] = plug(1980618587);
const used = new Set(
  output.items.flatMap((i) => i.sockets.flatMap((s) => [s.active, ...s.pool])),
);
for (const h in output.plugs) if (!used.has(+h)) delete output.plugs[h];
writeFileSync(dir + "game.json", JSON.stringify(meta));
// Many weapons use the same ordered set of (curve, raw investment)
// pairs. Keep one copy of each set. Store sorted hashes as differences
// so the initial page needn't ship thousands of long decimal JSON keys.
function packCurves({ version, curves, weapons }) {
  const sets = [];
  const ids = new Map();
  const deltas = [];
  const refs = [];
  let previous = 0;
  for (const hash of Object.keys(weapons).map(Number).sort((a, b) => a - b)) {
    const rows = weapons[hash];
    const key = JSON.stringify(rows);
    if (!ids.has(key)) {
      ids.set(key, sets.length);
      sets.push(rows);
    }
    deltas.push(hash - previous);
    refs.push(ids.get(key));
    previous = hash;
  }
  return { version, curves, sets, deltas, refs };
}
writeFileSync(dir + "weapon-curves.json", JSON.stringify(packCurves(conversions)));
writeFileSync(
  dir + "catalog.json.gz",
  gzipSync(JSON.stringify(output), { level: 9 }),
);
console.log(
  output.items.length,
  "definitions",
  Object.keys(output.plugs).length,
  "plugs",
  Object.keys(meta.samples).length,
  "sample definitions",
);
db.close();
