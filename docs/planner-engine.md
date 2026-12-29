# Planner engine

The Database, item inspector, solver and saved library use the existing planner interfaces. This work requires no new client storage key, Bungie permission or deployment setting.

## Finding a roll

Pass ordinary text or field filters in the existing Database search box. Capitalization, punctuation and diacritics are optional. Terms can match different fields in any order. Exact names and hashes come first. The fields are `name`, `type`, `slot`, `element`, `ammo`, `class`, `rarity` and `hash`. Use a hyphen to keep a multiword value in one filter.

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
- For each draft, preview or optimizer result, call `armorProjection(baseline, pieces)` with exactly the pieces used for its totals. Its rows keep the signed adjustment and add `unverifiedDraftSlots`. Use `armorGoalStatus(projection, draft).canVerifyTargets` for a target verdict. Mark unverified totals with ~ and omit the delta when a changed piece lacks the reading. Show overflow as unknown unless the result projection is complete.
- Before dispatch, check `armorGoalStatus(baseline, draft).canOptimize` on the original baseline. Missing character adjustments for a minimum or the ranking stat block the search. An unpinned draft piece with missing readings can be replaced. Character-bound searches skip candidates missing a minimum or ranking stat and reject a pinned candidate that cannot be checked. Other stats can remain estimates. The standalone summary ranker retains its existing name-based behavior.
- Use `searchBlocked(result)` from `search.ts` to distinguish validation errors from an impossible combination. The visit count measures work. It cannot establish whether the settings were valid.
- The worker receives numeric offsets and armor. It can detect missing equipped stats, but a missing character stat and a genuine zero adjustment look the same by that point. Preserve the full armor pool including equipped pieces when sending a request. Standalone solver calls with explicit offsets remain available.

The [character stats](https://bungie-net.github.io/multi/schema_Destiny-Entities-Characters-DestinyCharacterComponent.html) and [item stats](https://bungie-net.github.io/multi/schema_Destiny-Entities-Items-DestinyItemStatsComponent.html) come from separate components. The difference is an estimate and does not attribute specific points to a fragment or effect.

Run `npm test -- src/lib/planner/{armor-baseline,solver-baseline}.test.ts` to check partial inventories, normalized profile data and optimizer messages.

## Restoring a build during a sync

Call `reconcileBuild(entry, inventory)` from `src/lib/planner/library.ts` when opening or previewing a build. Pass the latest inventory payload, including its characters and coverage flags. On subsequent refreshes call `reconcileBuild(entry, inventory, currentPlan)` with the edited plan so a retry preserves user changes. Keep the source entry available even when preparing a copy.

- The exported `Inventory` type describes the accepted payload. New drafts can use an entry with blank `id`, `saved` and `version` and the correct Guardian, draft and metadata maps. Each original selection needs a valid hash. An explicit replacement can resolve from a unique live copy on first selection. Remember that hash and name and keep them across retries. Any recorded hash mismatch gives an identity issue.
- Each selected slot has at most one issue. A missing Guardian produces a `guardian` issue per otherwise identifiable slot. Conflicting eligible Exotics are all withheld within their kind. Postmaster and unusable items stay in the plan and block writes until resolved.
- Reconciliation is repeatable with its own `plan`. Legacy mod numbers on sample items are translated even while the sample is absent. Live item hashes are left alone.
- Keep `plan` for edits, undo, dirty checks and saving. It retains unavailable selections, pins, and all planned sockets, including choices already installed in game.
- Use `totals(gear, active, offset)` for the verified selection. The `active` draft contains only outstanding socket changes on usable gear. Show incomplete totals while armor is unresolved and avoid applying optimizer results that would silently drop pending choices.
- Inspect `issues` by slot. A partial inventory or missing manifest definitions can leave an item pending. Retry with the next refresh. A complete scan can still report a missing copy. Both states preserve the reference. Other reasons distinguish identity conflicts, duplicate sightings, an absent Guardian, Postmaster gear, equip restrictions, unavailable mods and conflicting Exotics. Use `emptySlots` for slots with no selection and `partial` for coverage, even when every saved copy resolves.
- Before Save, Save copy or Update, reconcile again. Block unresolved issues. Pass `plan` and the verified `gear` to both `checkBuildSave` and `snapshot`. Saving `active` would discard pending selections or already installed mods. A new copy has no previous record of its own to check against.

The existing `restore(entry, items)` API still returns `{ draft, missing }`. It keeps absent references with valid saved identities in the draft and reports their names. An item array alone cannot distinguish an incomplete sync from a missing copy. Use the full reconciliation result for component failures, status labels and retrying installed choices. Neither function writes to storage.

## Saving a build after an inventory refresh

The optional `checkBuildSave(draft, selected, characterId, previous?)` helper in `src/lib/planner/library.ts` lets the planner check the current draft before submitting a save. Pass the actual selected items from the latest refresh, excluding hover previews. Use the saved entry as `previous` for Update build. Omit it for a new build or Save copy.

- When `ok` is false, keep the draft open. List `unresolvedSlots` and offer a refresh or explicit replacement. Recheck on submit, since inventory can change while the dialog is open.
- `ok` is false for unresolved slots, orphaned pins or mods, invalid goals (`goalError`) or an explicit `abilityError` (unreadable or accidentally omitted ability data). `orphanedPins` and `orphanedMods` flag pins or nonempty choices whose IDs are absent from the selection. An unresolved item can still be selected. Explain any removals before the user applies an optimizer result. Applying it and any agreed unpin should be one undoable edit.
- Continue to enforce the planner’s completeness and account checks. The helper checks selected references. It has no account sync status and does not require filling a never-selected weapon slot.
- `checkBuildSave` checks references. A plain, unchanged draft should snapshot successfully, but cloning can still throw for invalid non-cloneable input. Handle snapshot errors separately from storage failures.
- `snapshot` keeps the draft intact and records metadata for verified copies. Use `readLocal(...).save` to persist the library. It rejects an unsafe change before writing, including a missing slot or a changed definition on the same instance. This protects existing builds even if the UI skips the check. The UI should handle expected validation problems before the generic storage error handler.

The saved format and keys are unchanged. Opening, exporting or deleting an older incomplete record remains possible. Saving a different build can carry that record forward unchanged. A previously lost hash cannot be reconstructed safely from the item's name alone.

Run `npm test -- src/lib/planner/{partial-restore,restore,restoration-contract,save-safety}.test.ts` to check partial refreshes, legacy migration, explicit replacements, optimizer pins and concurrent edits.

## Reproducing the data

Use Node 22 and an English world SQLite file matching the version in `src/lib/planner/sample-manifest.json`. From the repository root run the following with the path substituted.

```sh
node scripts/index-gear.mjs /path/to/world.content "$(node -p "require('./src/lib/planner/sample-manifest.json').version")"
npm test -- src/lib/planner
```

Review `game.json`, `catalog.json.gz` and `weapon-curves.json` together. The full catalog stays server-side. The compact public curve table contains no account data. A curve must reproduce its definition's unmodified display value. Missing inputs, invalid ranges and ambiguous magazine rounding remain unavailable.

`next build` compiles the bundled catalog into `build/catalog.sqlite` before Next.js traces the catalog route. This disposable, read-only lookup file is ignored by Git. It contains the public search response, item definitions indexed by hash and name, and shared plug and stat data. Search doesn't read individual rolls. Item inspection reads the requested edition and its namesakes in manifest order.

Development and hosts missing the file build the same database in memory from `catalog.json.gz` on first use. A mismatched catalog version fails closed. When changing build packaging, check that `.next/server/app/api/destiny/catalog/route.js.nft.json` lists both files.

Bungie documents the [investment and display distinction](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyStatDefinition.html), [stat groups](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyStatGroupDefinition.html) and [limits of calculated stats](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemStatBlockDefinition.html). [DIM's stat calculations](https://github.com/DestinyItemManager/DIM/blob/e6f7ec0af14757faabf085ec2ed2cc936fddf206/src/app/inventory/store/stats.ts) provide a secondary reference for interpolation and rounding.

## Armor search

See the [optimizer handoff](armor-optimizer.md) for ranked maxima, tied goals, required Exotics, source diagnostics, Collections previews and UI integration.

Character-bound searches resolve item identities before filtering. An ambiguous instance cannot be selected automatically or satisfy a pin. The search considers legal set and Exotic combinations and calculates a bound for each remaining subset of stats. This accounts for competing choices such as using one socket for either Health or Grenade. A zero target means the player has set no minimum, including when signed adjustments push an estimate below zero.

A result contains at most three distinct gear combinations. Mod variants compete within each combination. Check `complete` before describing a result as exhaustive. Use `searchBlocked` for validation errors. A legal search can prove that the requirements are impossible with zero visits.

## Inventory search

Search uses the same visible, enabled sockets and insertable alternatives as roll previews. Installed-only search excludes alternatives. A disabled frame cannot supply a Champion filter. Compact names such as DARCI match punctuation in the original item name. Only stable item fields are cached. Selected gear, duplicate counts, tags, pins, exclusions, location labels and cleanup advice follow the current view.

## Vault Clean

The profile request includes an independent Guardian roster. The API checks it against the returned characters, inventories and equipment, plus the vault and gear component coverage. An incomplete inventory marks the existing `partial` flag. Missing or malformed in-game loadout coverage returns `loadoutItems: null`. An explicitly empty list is valid. Keep IDs as strings throughout.

Pass coverage failures to `reviewVault`. It preserves known protections and withholds advice on incomplete or conflicting copies. Such copies also stay out of duplicate scoring. The report is advisory and performs no item actions.

On a complete sync Vault Clean protects the actual copies in the Account Power calculation and in each Guardian’s complete max equippable outfit. A tie protects the chosen copy. Wearing a piece protects it but adds no score when comparing another roll. Copies without usable Power need verification.

The active draft, stashed drafts, saved builds, pins, in-game loadouts and drafts on this device can all supply protections. Vault Clean rechecks stored drafts when another tab changes them, without replacing the open draft. If any stored draft cannot be read, pause advice and keep all known protections.

## Subclass and artifact planning

The [ability planning library](ability-planning.md) can evaluate a separate draft and suggest fragments. It shares the planner's definition version, stat order and rules for already installed gear choices. Use verified totals and only the selected gear to evaluate a plan. Load the library on demand.

The armor solver holds selected ability choices fixed. See the [persistence and search contract](ability-planning.md#persistence-and-search-handoff) for attaching an ability plan, validating live artifact progression, and keeping the original armor offset separate from preview totals.

## Keeping planning fast

The UI keeps full item records for comparison, preview and applying a match.
Send `solverInput(request)` to the worker. It retains the whole candidate pool,
the equipped baseline, eligibility and set data. With mods enabled it also
retains stat and tuning options, insertion rules and energy. When adding a
solver rule, extend the narrow input if needed and compare both result sets.
`sameSearch` skips unchanged references and compares changed rows including the
display fields that an open result still uses.

The Database client requests `format=rows1` with the pinned index version.
The build writes both encodings to the server catalog for rolling upgrades.
The compact rows share repeated labels, icons, facets and watermarks. A pool
reference in two sockets still denotes two independent choices. Keep the
legacy index URL and response stable.

Inventory v3 is an optional representation for the current tab. Every refresh
authenticates, reads the profile and rebuilds the inventory. The server groups
the compact items in pages of 64 and numbers each page's plugs in first-use
order. A page key covers the membership, manifest, language, page position,
local plug definitions and exact item JSON. A new plug on one page can shift
the shared table without invalidating unrelated pages.

The first key in the v3 request header identifies the complete shared plug
table. The remaining keys identify individual pages. A response can omit
the table and any unchanged pages independently. For each changed page,
`pagePlugs` maps local positions to entries in the response's shared table.
The browser validates the scope and resolves references only against the
snapshot that made the request. It still receives fresh character stats,
artifact progress, loadout protections and action availability, subject to
the older-profile guard. Missing gear definitions or conflicting gear sightings
can make a snapshot partial. Partial snapshots and inventories over 32 pages
transfer in full. Ordinary JSON, compact v1 and global-table v2 remain available.

Keep snapshots and page keys in memory only. The page header is private.
Never put it in a URL or logs, forward it to Bungie, or use it to authorize
a move. Responses remain private and uncached.

On Node 22, `npm test` checks catalog and worker message sizes, snapshot reuse
and equivalence. `npm run build` also checks the actual home and worker chunks
against raw and gzip budgets. Recheck the manifest reader on a Next.js upgrade.
If a budget trips, compare the added modules or definitions with the previous
build before changing the limit. For timings use the same device, viewport,
public catalog and synthetic inventory, warm the code first and compare medians.
