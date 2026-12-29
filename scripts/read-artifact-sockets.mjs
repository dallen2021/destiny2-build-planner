// node scripts/read-artifact-sockets.mjs <English world SQLite> <manifest version>
// Local, read-only extraction. Never equate DestinyArtifactDefinition with
// equippable item definitions. Refuse new socket layouts until reviewed.
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const [, , file, version] = process.argv;
assert(file && version);
const db = new DatabaseSync(file, { readOnly: true });
const items = db.prepare(
  "SELECT json FROM DestinyInventoryItemDefinition WHERE id=?",
);
const perks = db.prepare(
  "SELECT json FROM DestinySandboxPerkDefinition WHERE id=?",
);
const sets = db.prepare("SELECT json FROM DestinyPlugSetDefinition WHERE id=?");
const get = (table, key) => JSON.parse(table.get(key | 0).json);
const all = db.prepare(
  "SELECT json FROM DestinyInventoryItemDefinition WHERE json LIKE '%1506418338%'",
);
const artifacts = [];
for (const row of all.iterate()) {
  const d = JSON.parse(row.json);
  const entries = d.sockets?.socketEntries;
  if (
    d.inventory?.bucketTypeHash !== 1506418338 ||
    !d.equippable ||
    !entries?.length
  )
    continue;
  const tiers = [],
    slots = [],
    seen = new Set();
  const { name, icon, description } = d.displayProperties;
  for (const [index, s] of entries.entries()) {
    const hashes = get(sets, s.reusablePlugSetHash)
      .reusablePlugItems.map((x) => x.plugItemHash)
      .filter((h) => h !== 1235188590);
    assert.equal(s.singleInitialItemHash, 1235188590);
    if (s.socketTypeHash === 1383699646) {
      assert.deepEqual(hashes, [3967741860]);
      continue;
    }
    assert([...seen].every((h) => hashes.includes(h)));
    const added = hashes.filter((h) => !seen.has(h));
    if (added.length) {
      const definitions = added.map((h) => {
        const v = get(items, h);
        assert.equal(v.plug.plugCategoryIdentifier, "artifact_perks");
        const p = v.displayProperties;
        const perk = v.perks?.find((x) => x.perkVisibility === 0)?.perkHash;
        const text =
          p.description ||
          (perk && get(perks, perk).displayProperties?.description);
        assert(p.name && p.icon);
        seen.add(h);
        return {
          hash: h,
          name: p.name,
          icon: p.icon,
          description: text || null,
          ...(perk && { descriptionPerkHash: perk }),
        };
      });
      tiers.push({
        tierHash: s.socketTypeHash,
        title: "Group " + (tiers.length + 1),
        required: 0,
        perks: definitions,
      });
    }
    slots.push({ index, group: tiers.length - 1 });
  }
  assert(slots.length && tiers.length);
  artifacts.push({ hash: d.hash, name, icon, description, tiers, slots });
}
db.close();
assert(artifacts.length);
artifacts.sort((a, b) => a.hash - b.hash);
writeFileSync(
  new URL(
    "../src/lib/planner/abilities/socket-artifacts.json",
    import.meta.url,
  ),
  JSON.stringify({ version, artifacts }) + "\n",
);
console.log(
  artifacts.map((d) => [
    d.name,
    d.slots.length,
    d.tiers.flatMap((t) => t.perks).filter((p) => !p.description).length,
  ]),
);
