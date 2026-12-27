# Subclass, artifact and build advice

## Library and UI handoff

The planning engine lives in `src/lib/planner/abilities/`. The current app does not import it. Claude owns the interface. Start with a separate in-memory plan per character. Coordinate the persistence format, optimizer connection and Bungie response changes before wiring them. Existing `Draft`, `LibraryEntry.subclass`, library versions, URL formats, inventory objects and worker messages keep their current meanings.

The public entry point is `@/lib/planner/abilities`. Importing it on demand keeps the English catalog off the initial page. The types in [types.ts](../src/lib/planner/abilities/types.ts) and the exports in [index.ts](../src/lib/planner/abilities/index.ts) define the library contract.

```ts
type AbilityPlan = {
  version: 1
  manifestVersion: string
  classType: 0 | 1 | 2
  subclassHash: number
  sockets: Record<number, number> // manifest socket index -> plug hash
  artifact?: { artifactHash: number, perkHashes: number[] }
}
```

| Operation | Consumer behavior |
| --- | --- |
| `abilityCatalog` | Look up `subclasses`, `plugs`, `artifacts` or the three reviewed `exotics` by public definition hash. Handle absent hashes. Use `asset(def.icon)` and the Bungie name and description. |
| `createPlan(subclassHash)` | Choose a known subclass of the correct class first. Explicit manifest defaults seed a hypothetical draft. Missing defaults stay unset. Unknown hashes throw. |
| `readEquippedSubclass(item, manifestVersion)` | Seed from the active character only. Returns null on incomplete, incompatible or disabled selections. Offer manual planning when unavailable. |
| `editPlan(plan, edit)` | Preview an immutable change. Use `{kind:"socket",index,plugHash}`, with null to clear, or `{kind:"artifact",perkHash,selected}` after choosing an artifact. Keep the previous draft for undo. |
| `evaluatePlan(plan, context)` | Read `issues`, `selected`, `fragments`, `stats`, `artifact` and `recommendations`. Recompute after each edit, gear change or roll change. If identity validation fails, resolved views are null. |
| `suggestFragments(plan, {totals, targets, priority}, context)` | Preview the returned `edits`, `delta` and remaining `gaps` as one change. Null means there is no safe improvement from supported additions. |

Pass the guardian's `characterClass`, only the draft's selected `gear: Item[]`, and `mods: draft.mods`. Optional `equipped: {item, manifestVersion}` must refer to the original same-character subclass item from the same inventory refresh. The engine recognizes choices already installed in a visible, enabled socket even after the alternative disappears from the pool. Supply `artifactPoints` as the **total** simulated budget, or pass validated `artifactProgress` from the adapter below. Progress takes precedence. A missing budget stays unknown.

## Interaction guidance

- Group sockets using each subclass's actual indexes and roles. Five base roles cover Super, class ability, movement, melee and grenade. Prismatic also has Transcendence and a Transcendence grenade. Render fixed entries as read-only. Match perks by hash, including distinct versions of similarly named abilities.
- Show selectable options and current picks separately. Present conditional effects next to their triggers. Explain unavailable data, and distinguish planned choices from observed equipped ones. The public pool cannot establish ownership or unlocks.
- Show the fragment budget as used and capacity. It comes from the selected aspects and fragment costs. Six physical sockets do not establish six usable points. If remaining goes negative, keep the affected choices visible and let the player remove them. Do not hide invalid picks just because the resolved `selected` map omits them. Read the original plan and `issues` for repair.
- Artifact rows expose each tier's required spend and shortfall. Each perk has `selected` for this plan, `active` for Bungie evidence (null when unknown), and a preview state of `hidden`, `locked`, `invalid`, `unverified`, `full`, `available` or `planned`. Availability here only means the draft can afford the perk. Keep full trigger text available by focus, touch and hover. Suppress hidden perks from normal browsing, retaining a way to clear a stale choice.
- Show mismatches first, followed by existing interactions and suggestions. Each recommendation has an ID, kind, status, reason, public evidence hashes and sometimes a single preview edit or possible Champion counter. Resolve evidence from the plan, gear, selected plug, intrinsic and artifact definitions. Suggestions can compete for the same open slot or point. Preview one and recompute before offering the next. Never auto-equip or spend anything.
- Design for keyboard and touch. Retain focus when a choice updates, announce budget or validation changes, and pair icons with names and a non-color selection marker. Check narrow screens and reduced motion.

## Stat and recommendation boundaries

Use the existing planner vector order of Weapons, Health, Class, Grenade, Super and Melee. Display order is independent. `stats.sources` preserves socket index, plug hash, stat hash, signed value and the conditional flag. `stats.unconditional` is the planned fragment subtotal. Character adjustment already includes residual effects. Only `stats.adjustmentDelta` could be added **once** to the original adjustment in a future integration. It is a preview of the planned subtotal minus the equipped subtotal. A missing or incompatible baseline, invalid selections or a changed set of conditional stat sources withhold it. The live optimizer is untouched.

Target search expects current raw totals including already selected fragments. It enumerates affordable additions, preserves every occupied slot, and ignores conditional or negative investments. It minimizes total points missing, then the priority deficit, then new picks, then favors existing synergies. This optimizes additions with the current aspects and gear fixed. A target of zero leaves that stat unconstrained even when the total is negative. Skip suggestions when reliable current totals are unavailable.

The authored rules distinguish producers from consumers. For example, Weighted Throwing Knife needs a scorched target. A selected Incandescent can supply Scorch. A weapon merely offering Incandescent supplies no evidence. Rules cover selected interactions across all six subclass families, three reviewed armor intrinsics, weapon traits, helmet Ammo Finders and all 35 indexed artifact perks. Missing advice does not imply incompatibility. Champion counters remain potential matches. Intrinsic priority, encounter rules, activation uptime and exact damage or energy savings require separate evidence. No combat proc or discount changes the armor solver.

## Evidence and refresh

This is an English snapshot from the same public world SQLite file as the planner gear data, version `245114.26.10.13.2000-1-bnet.66137`. It includes 18 subclasses, 411 distinct nonempty plugs, 75 aspects, 99 fragments and Implement of Curiosity (`2894222926`). The artifact's presence in this snapshot does not establish the live season. Its tier gates are 0, 3, 5, 7 and 10 points. The planner assumes one point per pick and imposes no guessed account cap.

The generator combines inventory [socket entries](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemSocketEntryDefinition.html), socket type whitelists, reusable sets, [plug energy](https://bungie-net.github.io/multi/schema_Destiny-Definitions-Items-DestinyItemPlugDefinition.html), [investments](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemInvestmentStatDefinition.html), keyword traits, sandbox perk descriptions and [artifact tiers](https://bungie-net.github.io/multi/schema_Destiny-Definitions-Artifacts-DestinyArtifactTierDefinition.html). The Super and melee element come from HUD damage type. Grenades use the English item type. The description's sandbox perk hash is present when that is the source.

The existing profile request omits both progression components. A later read-only integration would take `profileProgression.data.seasonalArtifact` from [ProfileProgression 104](https://bungie-net.github.io/multi/schema_Destiny-Artifacts-DestinyArtifactProfileScoped.html) and `characterProgressions.data[characterId].seasonalArtifact` from [CharacterProgressions 202](https://bungie-net.github.io/multi/schema_Destiny-Artifacts-DestinyArtifactCharacterScoped.html). Pass only those two fields to `readArtifactProgress(profileArtifact, characterArtifact)`. It returns `{active, artifactPoints, visible}` or null. Partial tier data, differing artifact hashes, inconsistent point counts or invisible active picks cannot establish a baseline. Validate against real read-only samples before integration. Never store raw account responses in the plan.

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
