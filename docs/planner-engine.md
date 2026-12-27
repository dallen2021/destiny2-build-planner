# Planner engine

The Armory, item inspector, solver and saved library use the existing planner interfaces. This work requires no new client storage key, Bungie permission or deployment setting.

## Finding a roll

Pass ordinary text or field filters in the existing Armory search box. Capitalization, punctuation and diacritics are optional. Terms can match different fields in any order. Exact names and hashes come first. The fields are `name`, `type`, `slot`, `element`, `ammo`, `class`, `rarity` and `hash`. Use a hyphen to keep a multiword value in one filter.

| Search | Perk filter | What to check |
| --- | --- | --- |
| `solar hand cannon` | `Firefly, Explosive Payload` | Trust 810474118 is present. |
| `type:hand-cannon slot:energy element:solar` | | Try the next page and return to the first. |
| `class:hunter helmet exotic` | | Celestial Nighthawk is present. |
| `ikelos smg v1.0.3` | | The punctuation in the definition name is optional. |
| `810474118` | `Full Bore, Hammer-Forged Rifling` | No matches because both perks need the barrel socket. |

Each of up to four comma-separated perk terms must have a distinct slot. The matcher includes installed definitions and standard choices. Enhanced alternatives remain visible for inspection and cannot satisfy a search on their own. Public definition membership does not prove current acquisition, crafting or drop eligibility. A share link must resolve to the same public item and manifest before its changes apply.

## What a stat preview means

Use the existing distinction between a definition, an owned instance and a preview. A displayed magazine size is a Bungie API estimate. In-game scripts can apply additional effects. Retain the unavailable indication for an unsupported result.

- A public weapon starts at its definition. Apply the selected plugs' unconditional investments together, then convert the raw sum once using its specific Bungie stat group. For Trust, Appended Mag raises the underlying magazine investment from 51 to 71, which maps to a display change from 12 to 15.
- Owned weapons start at reported ItemStats. Replace installed contributions by difference. Rounded nonlinear stats and ambiguous changes at a cap cannot be reliably inverted.
- Armor options require the actual visible, enabled socket and its insertable alternatives. Replacement cost credits the installed plug once. The empty general socket is definition 1980618587. A missing cost on an unfamiliar general plug cannot be assumed to be zero. Sparse stats remain usable by the summary ranker. Mod simulation requires all six reported values.
- Gear set thresholds count different slots. Draft previews recompute perk activity independently of equipped state.
- Loading a build rechecks the saved instance, definition, slot, eligibility and outstanding changes. An already installed choice contributes through ItemStats. Missing or conflicting selections require manual replacement. The existing missing-items response carries the affected names. The saved document stays intact until the user saves.

## Reproducing the data

Use Node 22 and an English world SQLite file matching the version in `src/lib/planner/sample-manifest.json`. From the repository root run the following with the path substituted.

```sh
node scripts/index-gear.mjs /path/to/world.content "$(node -p "require('./src/lib/planner/sample-manifest.json').version")"
npm test -- src/lib/planner
```

Review `game.json`, `catalog.json.gz` and `weapon-curves.json` together. The full catalog stays server-side. The compact public curve table contains no account data. A curve must reproduce its definition's unmodified display value. Missing inputs, invalid ranges and ambiguous magazine rounding remain unavailable.

Bungie documents the [investment and display distinction](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyStatDefinition.html), [stat groups](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyStatGroupDefinition.html) and [limits of calculated stats](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemStatBlockDefinition.html). [DIM's stat calculations](https://github.com/DestinyItemManager/DIM/blob/e6f7ec0af14757faabf085ec2ed2cc936fddf206/src/app/inventory/store/stats.ts) provide a secondary reference for interpolation and rounding.

## Integration boundary

Run the full suite again after any coordinated integration with the separate search, Vault Clean and UI branches. In particular, check a roll link, an owned copy with a planned stat mod, and a saved build after applying one change in game. The current draft fixes subclass and combat mods. A future subclass or artifact editor needs agreed selection, eligibility and saved-build semantics before its effects can be included in optimization.
