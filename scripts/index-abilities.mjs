// node scripts/index-abilities.mjs <English world SQLite file> <manifest version>
// This is separate from index-gear so the planner can load it on demand.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";

const root = "src/lib/planner/";
const { version, stats } = JSON.parse(readFileSync(root + "game.json", "utf8"));
if (!process.argv[2] || process.argv[3] !== version)
  throw Error("Supply the English world file for " + version);
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const queries = new Map();
function get(table, hash) {
  if (!hash) return;
  if (!queries.has(table))
    queries.set(
      table,
      db.prepare("SELECT json FROM Destiny" + table + "Definition WHERE id=?"),
    );
  const row = queries.get(table).get(hash | 0);
  if (!row) throw Error("Unknown " + table + " " + hash);
  return JSON.parse(row.json);
}
const item = (h) => get("InventoryItem", h);
const name = (d) => d.displayProperties.name;
const enabled = (d) => !d.redacted && !d.blacklisted;
const records = (table, where = "") =>
  Array.from(
    db
      .prepare(
        "SELECT json FROM Destiny" +
          table +
          "Definition " +
          where +
          " ORDER BY id",
      )
      .iterate(),
    (r) => JSON.parse(r.json),
  ).filter(enabled);
const damage = new Map(
  records("DamageType").map((d) => [d.enumValue, name(d)]),
);
// Only the planner armor hashes count. Class and Melee each share their
// display name with an unrelated definition in this manifest.
const statHashes = new Set([
  2996146975, 392767087, 1943323491, 1735777505, 144602215, 4244567218,
]);
for (const hash of statHashes) {
  if (!stats[hash] || name(get("Stat", hash)) !== stats[hash].name)
    throw Error("Recheck planner stat " + hash);
}
// Preserve the original hashes for artwork, descriptive text and stat sources.
function identity(d) {
  const { icon, description } = d.displayProperties;
  if (!name(d) || !enabled(d)) throw Error("Unavailable identity " + d.hash);
  return {
    hash: d.hash,
    name: name(d),
    icon: icon?.startsWith("/common/") ? icon : null,
    description: description || null,
  };
}
function effect(d) {
  const info = identity(d);
  if (!info.description) {
    const perks = (d.perks ?? [])
      .filter((p) => p.perkVisibility !== 2)
      .map((p) => get("SandboxPerk", p.perkHash))
      .filter((p) => p && enabled(p) && p.displayProperties.description);
    const perk =
      perks.find((p) => name(p) === info.name) ??
      (perks.length === 1 ? perks[0] : undefined);
    if (perk) {
      info.description = perk.displayProperties.description;
      info.descriptionPerkHash = perk.hash;
    }
  }
  return info;
}
const plugs = {},
  subclasses = {},
  artifacts = {},
  exotics = {};
const roles = {
  class_abilities: "classAbility",
  movement: "movement",
  supers: "super",
  melee: "melee",
  grenades: "grenade",
  transcendence: "transcendence",
  prism_grenade: "transcendenceGrenade",
  aspects: "aspect",
  totems: "aspect",
  fragments: "fragment",
  trinkets: "fragment",
};

function plug(d, role) {
  const capacity = d.plug.energyCapacity;
  const cost = d.plug.energyCost;
  const keywords = (d.traitIds ?? []).flatMap((id, index) => {
    if (!id.startsWith("keywords.")) return [];
    const hash = d.traitHashes[index];
    return [{ id, hash, name: name(get("Trait", hash)) }];
  });
  for (const { statTypeHash } of d.investmentStats ?? []) {
    // Fragment Cost and Aspect Energy Capacity are handled via plug energy.
    if (
      !statHashes.has(statTypeHash) &&
      ![119204074, 2223994109].includes(statTypeHash)
    )
      throw Error("Review unexpected subclass stat " + statTypeHash);
  }
  const investments = (d.investmentStats ?? [])
    .filter((s) => statHashes.has(s.statTypeHash))
    .map((s) => ({
      statHash: s.statTypeHash,
      value: s.value,
      conditional: s.isConditionallyActive,
    }));
  // The grenade records omit hudDamageType. Their English item type carries
  // the element even in the mixed Prismatic pools.
  const element =
    role === "grenade"
      ? [...damage.values()].find((n) =>
          d.itemTypeDisplayName?.startsWith(n + " Grenade"),
        )
      : ["super", "melee"].includes(role)
        ? damage.get(d.talentGrid?.hudDamageType)
        : undefined;
  if (
    (role === "aspect" && !capacity?.capacityValue) ||
    (role === "fragment" && !cost?.energyCost)
  )
    throw Error("Missing socket energy for " + d.hash);
  return {
    ...effect(d),
    role,
    element,
    keywords,
    investments,
    capacity: capacity?.capacityValue,
    cost: cost?.energyCost,
    energyTypeHash: capacity?.energyTypeHash ?? cost?.energyTypeHash,
  };
}
// An installed empty can differ from the one in the reusable plug set.
// Accept only inert placeholders in the socket's own category whitelist.
// Never expand the pool of selectable abilities from this wider lookup.
const placeholders = records(
  "InventoryItem",
  "WHERE json_extract(json, '$.displayProperties.name') IN ('Empty Aspect Socket', 'Empty Fragment Socket')",
).filter(
  (d) =>
    d.itemType === 19 &&
    d.plug &&
    !d.plug.energyCost &&
    !d.plug.energyCapacity &&
    !d.investmentStats?.length &&
    !Object.keys(d.stats?.stats ?? {}).length &&
    !d.perks?.length &&
    !d.traitIds?.length,
);
function socket(z, index) {
  const types = get("SocketType", z.socketTypeHash).plugWhitelist.map(
    (w) => w.categoryIdentifier,
  );
  const role = roles[types[0].split(".").at(-1)];
  if (!role || types.some((t) => roles[t.split(".").at(-1)] !== role))
    throw Error("Check socket " + types);
  const pool = [
    ...(get("PlugSet", z.reusablePlugSetHash)?.reusablePlugItems ?? []),
    ...(z.reusablePlugItems ?? []),
  ];
  const hashes = new Set(
    pool.filter((p) => p.currentlyCanRoll !== false).map((p) => p.plugItemHash),
  );
  if (z.singleInitialItemHash) hashes.add(z.singleInitialItemHash);
  const choices = [],
    empty = [];
  const aliases = placeholders.filter(
    (d) =>
      types.includes(d.plug.plugCategoryIdentifier) &&
      ((role === "aspect" && name(d) === "Empty Aspect Socket") ||
        (role === "fragment" && name(d) === "Empty Fragment Socket")),
  );
  for (const hash of hashes) {
    const d = item(hash);
    if (!enabled(d) || !types.includes(d.plug?.plugCategoryIdentifier))
      continue;
    if (
      ["aspect", "fragment"].includes(role) &&
      !d.traitIds?.includes("item.plug." + role)
    ) {
      if (!aliases.some((p) => p.hash === hash))
        throw Error("Check placeholder " + hash);
      empty.push(hash);
      continue;
    }
    plugs[hash] ??= plug(d, role);
    choices.push(hash);
  }
  for (const { hash } of aliases) if (!empty.includes(hash)) empty.push(hash);
  if (!choices.length) throw Error("Missing options " + types);
  return {
    index,
    role,
    choices,
    empty,
    initial: choices.includes(z.singleInitialItemHash)
      ? z.singleInitialItemHash
      : null,
  };
}
for (const d of records(
  "InventoryItem",
  "WHERE json_extract(json, '$.itemType') = 16",
)) {
  if (!d.equippable || d.inventory?.bucketTypeHash !== 3284755031) continue;
  // Cross-subclass projections compare all selected plugs. If a subclass
  // itself starts contributing stats, the projection must account for it.
  if (d.investmentStats?.length || Object.keys(d.stats?.stats ?? {}).length)
    throw Error("Review base subclass stats for " + d.hash);
  const sockets = d.sockets.socketEntries.map(socket);
  subclasses[d.hash] = { ...identity(d), classType: d.classType, sockets };
}
for (const d of records("Artifact")) {
  const tiers = d.tiers.map((t) => ({
    tierHash: t.tierHash,
    title: t.displayTitle,
    required: t.minimumUnlockPointsUsedRequirement,
    perks: t.items.map((z) => effect(item(z.itemHash))),
  }));
  artifacts[d.hash] = { ...identity(d), tiers };
}
// Explicitly reviewed interactions. Verify the named intrinsics are actually
// socketed on each armor definition when refreshing the snapshot.
for (const [armor, intrinsic] of [
  [3960926756, 2663272110],
  [3787517196, 2731901711],
  [4057875770, 4235122381],
]) {
  const d = item(armor);
  if (
    !d.sockets.socketEntries.some((z) => z.singleInitialItemHash === intrinsic)
  )
    throw Error("Recheck intrinsic on " + armor);
  exotics[armor] = {
    ...identity(d),
    classType: d.classType,
    intrinsic: effect(item(intrinsic)),
  };
}
db.close();
if (Object.keys(subclasses).length !== 18 || !Object.keys(artifacts).length)
  throw Error("Check coverage against the new manifest");
const data = { version, subclasses, plugs, artifacts, exotics };
writeFileSync(root + "abilities/catalog.json", JSON.stringify(data) + "\n");
console.log(
  Object.keys(subclasses).length,
  "subclasses,",
  Object.keys(plugs).length,
  "distinct plugs,",
  Object.values(artifacts).flatMap((a) => a.tiers.flatMap((t) => t.perks))
    .length,
  "artifact perks",
);
