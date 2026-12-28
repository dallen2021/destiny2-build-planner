# Subclass, artifact and build advice

## Library and UI handoff

The engine lives in `src/lib/planner/abilities/`. The ability editor can use these additions independently of the original gear controls. The API supplies progress, but an editor must explicitly attach a plan to include it in a saved build or armor search. Existing builds and the display-only `LibraryEntry.subclass` label keep their current meanings.

The public entry point is `@/lib/planner/abilities`. Importing it on demand keeps the English catalog off the initial page. The types in [types.ts](../src/lib/planner/abilities/types.ts) and the exports in [index.ts](../src/lib/planner/abilities/index.ts) define the library contract.

```ts
type AbilityPlan = {
  version: 1;
  manifestVersion: string;
  classType: 0 | 1 | 2;
  subclassHash: number;
  sockets: Record<number, number>; // manifest socket index -> plug hash
  artifact?: { artifactHash: number; perkHashes: number[] };
};
```

| Operation                                                                  | Consumer behavior                                                                                                                                                                                |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `abilityCatalog`                                                           | Look up `subclasses`, `plugs`, `artifacts` or the three reviewed `exotics` by public definition hash. Handle absent hashes. Use `asset(def.icon)` and the Bungie name and description.           |
| `createPlan(subclassHash)`                                                 | Choose a known subclass of the correct class first. Explicit manifest defaults seed a hypothetical draft. Missing defaults stay unset. Unknown hashes throw.                                     |
| `readEquippedSubclass(item, manifestVersion)`                              | Seed from the active character only. Returns null on incomplete, incompatible or disabled selections. Offer manual planning when unavailable.                                                    |
| `editPlan(plan, edit)`                                                     | Preview an immutable change. Use `{kind:"socket",index,plugHash}`, with null to clear, or `{kind:"artifact",perkHash,selected}` after choosing an artifact. Keep the previous draft for undo.    |
| `evaluatePlan(plan, context)`                                              | Read `issues`, `selected`, `fragments`, `stats`, `artifact` and `recommendations`. Recompute after each edit, gear change or roll change. If identity validation fails, resolved views are null. |
| `suggestFragments(plan, {totals, targets, priority, priorities}, context)` | Preview the returned `edits`, `delta` and remaining `gaps` as one change. Null means there is no safe improvement from supported additions.                                                      |

Pass the guardian's `characterClass`, only the draft's selected `gear: Item[]`, and `mods: draft.mods`. Optional `equipped: {item, manifestVersion}` must refer to the original same-character subclass item from the same inventory refresh. The engine recognizes choices already installed in a visible, enabled socket even after the alternative disappears from the pool. Supply `artifactPoints` as the **total** simulated budget, or pass validated `artifactProgress` from the adapter below. Progress takes precedence. A missing budget stays unknown.

## Persistence and search handoff

Use the following calls from the lazy editor. The lightweight storage helpers are also available from `@/lib/planner/abilities/records` without loading the catalog.

1. `openAbilityDraft(localStorage, data, character.id)` provides a per-membership and per-character working copy. Read `initial` once. Its status is `none`, `stored` with a cloned `value`, or `unreadable`. Save after explicit edits with `store.save({ plan, artifactPoints })` and clear with `store.clear()`. Use the same handle until switching scope. On a storage event for `store.key` or a failed write, preserve unsaved choices and offer a reload. Opening and inventory refreshes never write. Keep legacy and sample accounts separate.

   When a user explicitly replaces an unreadable copy or chooses their own plan after a conflict, call `store.replace(next)` on the handle for the **version they chose to replace**. This checks the schema, class and last observed storage bytes, then calls `setItem` once. Never clear before replacing. A failed write leaves the previous bytes intact and the handle usable for retry. Reserve `clear()` for a removal. These are optimistic checks. Web Storage cannot guarantee exclusion between tabs writing at the same instant.

   Use `abilityDraftFailure(error)` in the catch block for open, save, replace or clear. It returns `changed` for a stale handle, `unreadable` for a routine save over damaged or unsupported bytes, `invalid` for an invalid draft or Guardian, `full` for a browser quota error and `unavailable` for other failures such as denied storage access. No additional read is needed to classify the failure. Keep unsaved edits in memory. On `changed`, show the new conflict before offering another replacement.

2. `withAbilityDraft(draft, { plan, artifactPoints })` returns a new gear draft. Pass it through the same history, reconciliation and snapshot calls as a gear edit. Only include a player-entered simulation budget. Send `null` as the second argument to explicitly detach. An omitted selection cannot silently replace a previously attached plan. Handle `checkBuildSave(...).abilityError` when present.
3. For saved builds use `readAbilityDraft(entry.draft)` with the same three statuses. Keep unsupported data for recovery. Prefer the build's own plan to any working copy, and never bind an unrelated working copy to an older gear build. Re-evaluate stored choices after sync. A readable plan can still have issues or stale hashes.
4. Use `character.artifactProgress` from the current inventory in the evaluation context. Omission means unknown. Never persist this field, token data or the equipped item. Only seed active picks on explicit request or initial creation. Keep an edited plan during refresh.
5. In `ask(d, tryId)`, after resolving the armor request, add `abilitySource: abilitySource(data, hero, d)`. Use the same attached draft and same inventory response, including the raw equipped subclass. Keep the original `offset` unmodified. Rebuild the request after sync and edits. Drop stale results before applying. The source is optional for ordinary gear drafts.
6. `abilitySearchStatus(request)` returns `{error}` or `{offset, adjustmentDelta?}`. Show the error before running. Use the returned offset only to calculate the plan preview with `totals(checked, active, status.offset)`. Keep original equipped totals. Pass the **original request** to the worker. The solver validates the selection, Guardian and original adjustment before applying the signed delta once to each search, including both alternatives in Try. Matches already include the delta. Keep the attached plan through apply and undo.

A different subclass on the same Guardian can be projected. The manifest indexer checks for base subclass stats and each layout is evaluated against its own socket definitions. The proposed layout is hypothetical. Its available options do not prove the player has unlocked every choice.

The catalog stays out of initial and worker bundles. The editor resolves the adjustment on demand. A partial inventory, ambiguous subclass, absent socket readings, conditional source change or incompatible definition withholds plan-aware search. A gear-only search remains available via explicit detachment. Artifact combat effects never grant extra armor points.

## Interaction guidance

- Group sockets using each subclass's actual indexes and roles. Five base roles cover Super, class ability, movement, melee and grenade. Prismatic also has Transcendence and a Transcendence grenade. Render fixed entries as read-only. Match perks by hash, including distinct versions of similarly named abilities.
- Show selectable options and current picks separately. Present conditional effects next to their triggers. Explain unavailable data, and distinguish planned choices from observed equipped ones. The public pool cannot establish ownership or unlocks.
- Show the fragment budget as used and capacity. It comes from the selected aspects and fragment costs. Six physical sockets do not establish six usable points. If remaining goes negative, keep the affected choices visible and let the player remove them. Do not hide invalid picks just because the resolved `selected` map omits them. Read the original plan and `issues` for repair.
- Artifact rows expose each tier's required spend and shortfall. Each perk has `selected` for this plan, `active` for Bungie evidence (null when unknown), and a preview state of `hidden`, `locked`, `invalid`, `unverified`, `full`, `available` or `planned`. Availability here only means the draft can afford the perk. Keep full trigger text available by focus, touch and hover. Suppress hidden perks from normal browsing, retaining a way to clear a stale choice.
- Show mismatches first, followed by existing interactions and suggestions. Each recommendation has an ID, kind, status, reason, public evidence hashes and sometimes a single preview edit or possible Champion counter. Resolve evidence from the plan, gear, selected plug, intrinsic and artifact definitions. Suggestions can compete for the same open slot or point. Preview one and recompute before offering the next. Never auto-equip or spend anything.
- Design for keyboard and touch. Retain focus when a choice updates, announce budget or validation changes, and pair icons with names and a non-color selection marker. Check narrow screens and reduced motion.

## Stat and recommendation boundaries

Use the existing planner vector order of Weapons, Health, Class, Grenade, Super and Melee. Display order is independent. `stats.sources` preserves socket index, plug hash, stat hash, signed value and the conditional flag. `stats.unconditional` is the planned fragment subtotal. Character adjustment already includes residual effects. The optimizer adds only `stats.adjustmentDelta` to the original adjustment. It is a preview of the planned subtotal minus the equipped subtotal. A missing or incompatible baseline, invalid selections or a changed set of conditional stat sources withhold it.

Target search expects current raw totals including already selected fragments. It enumerates affordable additions, preserves every occupied slot, and ignores conditional or negative investments. With optional [per-stat ranks](armor-optimizer.md#ranking-contract) it uses the same balanced goals as the armor solver, including ranked zeroes for maximization. In legacy mode it minimizes total points missing, then the priority deficit, then new picks, then favors existing synergies. This optimizes additions with the current aspects and gear fixed. An unranked target of zero leaves that stat unconstrained even when the total is negative. Skip suggestions when reliable current totals are unavailable.

The authored rules distinguish producers from consumers. For example, Weighted Throwing Knife needs a scorched target. A selected Incandescent can supply Scorch. A weapon merely offering Incandescent supplies no evidence. Rules cover selected interactions across all six subclass families, three reviewed armor intrinsics, weapon traits, helmet Ammo Finders and all 35 indexed artifact perks. Missing advice does not imply incompatibility. Champion counters remain potential matches. Intrinsic priority, encounter rules, activation uptime and exact damage or energy savings require separate evidence. No combat proc or discount changes the armor solver.

## Evidence and refresh

This is an English snapshot from the same public world SQLite file as the planner gear data, version `245114.26.10.13.2000-1-bnet.66137`. It includes 18 subclasses, 411 distinct nonempty plugs, 75 aspects, 99 fragments and Implement of Curiosity (`2894222926`). The artifact's presence in this snapshot does not establish the live season. Its tier gates are 0, 3, 5, 7 and 10 points. The planner assumes one point per pick and imposes no guessed account cap.

The generator combines inventory [socket entries](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemSocketEntryDefinition.html), socket type whitelists, reusable sets, [plug energy](https://bungie-net.github.io/multi/schema_Destiny-Definitions-Items-DestinyItemPlugDefinition.html), [investments](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemInvestmentStatDefinition.html), keyword traits, sandbox perk descriptions and [artifact tiers](https://bungie-net.github.io/multi/schema_Destiny-Definitions-Artifacts-DestinyArtifactTierDefinition.html). The Super and melee element come from HUD damage type. Grenades use the English item type. The description's sandbox perk hash is present when that is the source.

The read-only inventory request now takes `profileProgression.data.seasonalArtifact` from [ProfileProgression 104](https://bungie-net.github.io/multi/schema_Destiny-Artifacts-DestinyArtifactProfileScoped.html) and `characterProgressions.data[characterId].seasonalArtifact` from [CharacterProgressions 202](https://bungie-net.github.io/multi/schema_Destiny-Artifacts-DestinyArtifactCharacterScoped.html). The route passes only those fields to `readArtifactProgress(profileArtifact, characterArtifact)`. It returns `{active, artifactPoints, visible}` or null. Partial tier data, differing artifact hashes, inconsistent point counts or invisible active picks cannot establish a baseline. Progress is omitted if either component is disabled or the definition version cannot be confirmed. Account-specific verification remains pending. Never store raw account responses in the plan.

For a refresh, use Node 22 and a matching English world file. Verify the supplied version matches the public manifest metadata. Regenerate the gear snapshot in a scratch directory to compare with the existing files first.

```sh
node scripts/index-abilities.mjs /path/to/english-world.content "$MANIFEST_VERSION"
npm test -- src/lib/planner/abilities
```

Recheck hashes, descriptions, gates, all pools and game rules before updating the reviewed version in `recommendations.ts`. Authored recommendations turn off for a new version until reviewed. Test with the same catalog on both sides of the handoff.

## UI acceptance cases for later integration

1. Gunslinger `2240888816` with Knock 'Em Down and On Your Mark has five points. Fill all five, switch On Your Mark to Gunpowder Gamble and verify the player can resolve a one-point overflow or undo.
2. Set Weighted Throwing Knife and Healing Grenade, then preview Trust `810474118` with and without Incandescent `4293542123`. With no other Scorch provider, only the selected trait supports the ignition recommendation.
3. Switch Prismatic Hunter `4282591831` from Silence and Squall to Storm's Edge with three prior artifact picks and an unspent point. Check Gravitic-Voltaic Charge. Remove one earlier pick and verify the locked tier and retained selections.
4. On Shadebinder `3291545503`, compare Whisper of Conduction with Whisper of Hunger. Show the lost 10 Health and 10 Super plus the 20 Melee penalty. Disable the adjustment for incomplete equipped data.
5. Repeat the workflows on desktop and mobile with keyboard and touch. Confirm that saving a legacy gear build, switching characters, refreshing inventory and running optimization cannot silently overwrite a plan or count its fragment stats twice.
