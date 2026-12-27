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
- Loading a build rechecks the saved instance, definition, slot, eligibility and outstanding changes. An installed choice contributes through ItemStats. Only the exact saved copy can return automatically. Another roll of the same weapon requires an explicit selection.

## Character adjustments during a sync

The character sheet includes the currently equipped armor. For each stat the planner estimates the contribution from other sources by subtracting the five equipped pieces. An incomplete subtraction would carry missing armor points into every replacement. For example, the sample Hunter has 100 Weapons including 34 from Celestial Nighthawk. Equipping Wormhusk Crown with 26 Weapons should project 92. Inferring an adjustment without the original helmet would predict 126.

Call `armorBaseline(character, items)` from `src/lib/planner/model.ts` with the latest inventory, before applying draft swaps, filters or exclusions. It selects only that Guardian's equipped armor. It returns `{ rows, complete, offset }` in the existing Weapons-first order.

- Each row contains `name`, `reported` (character total), `armor` (equipped sum), `adjustment` (signed difference) and `unverifiedSlots`. Missing or ambiguous values are null. A reported zero is valid. An absent character stat can give a null adjustment even with all five pieces present.
- The existing `adjustment(character, equipped)` returns the same numeric `offset`. Unknown adjustments contribute zero for an armor-only estimate. A missing penalty can make that estimate too high. Use the row's nullable adjustment to distinguish unknown from zero. Recompute after each refresh.
- For a saved build, compute the baseline from the active Guardian's equipment and use `totals(result.gear, result.active, baseline.offset)` for the verified draft. Keep the completeness of the baseline separate from saved-item availability. A saved replacement can be present while the equipped piece is missing.
- Before rendering a target verdict or dispatching a search, call `armorGoalStatus(baseline, draft)`. Require `canVerifyTargets` for a verdict and `canOptimize` for a search, in addition to the existing gear and set checks. A missing priority alone can block ranking while leaving other minimums verifiable. Use `unverifiedTargets` and `unverifiedPriority` to explain what needs a refresh.
- The worker receives numeric offsets and armor. It can detect missing equipped stats, but a missing character stat and a genuine zero adjustment look the same by that point. Preserve the full armor pool including equipped pieces when sending a request. Standalone solver calls with explicit offsets remain available.

The [character stats](https://bungie-net.github.io/multi/schema_Destiny-Entities-Characters-DestinyCharacterComponent.html) and [item stats](https://bungie-net.github.io/multi/schema_Destiny-Entities-Items-DestinyItemStatsComponent.html) come from separate components. The difference is an estimate and does not attribute specific points to a fragment or effect.

Run `npm test -- src/lib/planner/{armor-baseline,solver-baseline}.test.ts` to check partial inventories, normalized profile data and optimizer messages.

## Restoring a build during a sync

Call `reconcileBuild(entry, inventory)` from `src/lib/planner/library.ts` when opening or previewing a build. Pass the latest inventory payload, including its characters and coverage flags. On subsequent refreshes call `reconcileBuild(entry, inventory, currentPlan)` with the edited plan so a retry preserves user changes. Keep the source entry available even when preparing a copy.

- Keep `plan` for edits, undo, dirty checks and saving. It retains unavailable selections, pins, and all planned sockets, including choices already installed in game.
- Use `totals(gear, active, offset)` for the verified selection. The `active` draft contains only outstanding socket changes on usable gear. Show incomplete totals while armor is unresolved and avoid applying optimizer results that would silently drop pending choices.
- Inspect `issues` by slot. A partial inventory or missing manifest definitions can leave an item pending. Retry with the next refresh. A complete scan can still report a missing copy. Both states preserve the reference. Other reasons distinguish identity conflicts, duplicate sightings, an absent Guardian, Postmaster gear, equip restrictions, unavailable mods and conflicting Exotics. Use `emptySlots` for slots with no selection and `partial` for coverage, even when every saved copy resolves.
- Before Save, Save copy or Update, reconcile again. Block unresolved issues. Pass `plan` and the verified `gear` to both `checkBuildSave` and `snapshot`. Saving `active` would discard pending selections or already installed mods. A new copy has no previous record of its own to check against.

The existing `restore(entry, items)` API still returns `{ draft, missing }`. It keeps absent references with valid saved identities in the draft and reports their names. An item array alone cannot distinguish an incomplete sync from a missing copy. Use the full reconciliation result for component failures, status labels and retrying installed choices. Neither function writes to storage.

## Saving a build after an inventory refresh

The optional `checkBuildSave(draft, selected, characterId, previous?)` helper in `src/lib/planner/library.ts` lets the planner check the current draft before submitting a save. Pass the actual selected items from the latest refresh, excluding hover previews. Use the saved entry as `previous` for Update build. Omit it for a new build or Save copy.

- When `ok` is false, keep the draft open. List `unresolvedSlots` and offer a refresh or explicit replacement. Recheck on submit, since inventory can change while the dialog is open.
- `orphanedPins` and `orphanedMods` flag choices on gear that has left the draft. Explain any removals before the user applies an optimizer result. Applying it and any agreed unpin should be one undoable edit.
- Continue to enforce the planner’s completeness and account checks. The helper checks selected references. It has no account sync status and does not require filling a never-selected weapon slot.
- `snapshot` keeps the draft intact and records metadata for verified copies. Use `readLocal(...).save` to persist the library. It rejects an unsafe change before writing, including a missing slot or a changed definition on the same instance. This protects existing builds even if the UI skips the check. The UI should handle expected validation problems before the generic storage error handler.

The saved format and keys are unchanged. Opening, exporting or deleting an older incomplete record remains possible. Saving a different build can carry that record forward unchanged. A previously lost hash cannot be reconstructed safely from the item's name alone.

Run `npm test -- src/lib/planner/{partial-restore,restore,save-safety}.test.ts` to check partial refreshes, legacy migration, explicit replacements, optimizer pins and concurrent edits.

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
