# Armor optimizer integration

The engine supports ranked stat goals and an optional required Exotic. Older builds keep their single priority until the player chooses ranks. The signed-in Collections route needs a real account smoke test. All solver results are plans. Nothing here equips, moves, buys, unlocks or dismantles an item.

## Controls for the planner

1. In `src/components/planner/optimize.tsx` keep the numeric target for each stat. Add a rank beside **every** stat. Use an unranked option and 1 through 6, with 1 highest. Repeated ranks and skipped numbers are valid. Label a ranked stat with a blank or zero target **Maximize**. A positive target is a stopping point. Keep the original single priority for older builds until the player chooses ranks.
2. Offer an optional required Exotic by definition. Use the real icon and name, the slot, number of owned copies and any verified Collections option from `armorPool(request).exotics`. This list is computed before pins and the Exotic constraint. Show a missing saved choice by hash with a way to clear it. A pin still means one exact owned instance.
3. Link the active Guardian's [ability editor](ability-planning.md#persistence-and-search-handoff) from the same form. Show planned subclass, aspects, fragments, signed stat adjustments and any reason a change cannot be projected. Preserve pending goal edits while changing abilities. Use the actual plan on Save, Optimize and both Try paths. Do not silently revert to equipped abilities.
4. In `planner.tsx` the goals callback copies fields individually. Include `priorities: d.priorities` and `exoticHash: d.exoticHash` even when clearing. Preserve the whole current plan, weapon perks, history, undo and installed mods. Apply the same rules to saved-build previews, library imports, exports and draft dirty checks. An invalid form can report `checkBuildSave(...).goalError`.
5. Pass all armor from the inventory response to `ask`, independent of inventory search, filters or visibility. Retain the existing protection for ambiguous or changed IDs and Slop tags in `request.excluded`. Include original equipped items even when excluded. Pass the original offset and the optional bound `abilitySource`. Rebuild the request after a refresh. Discard stale results and any previous account's Collections data. Show the incomplete inventory warning for partial syncs.
6. In `stat-check.tsx` include every `unverifiedPriorities` label when present, falling back to the legacy `unverifiedPriority`. Call `armorGoalStatus(originalBaseline, submittedDraft)` before dispatch and `abilitySearchStatus(request)` for an attached plan. A missing reading for a ranked maximum matters just as much as a positive target.

## Ranking contract

`Draft.priorities?: number[]` uses the existing storage order, **Weapons, Health, Class, Grenade, Super, Melee**. Each entry is an integer from 0 to 6. Retain the existing `priority` integer from 0 to 5, which is a stat index. Absent or all-zero ranks retain the old optimizer behavior. Positive ranks supersede that index. `Draft.exoticHash?: number` is a positive unsigned 32-bit armor definition hash. Omit it for no restriction.

| Player intent                                                | targets               | priorities      |
| ------------------------------------------------------------ | --------------------- | --------------- |
| Balance Weapons, Health and Grenade as high as possible      | `[0,0,0,0,0,0]`       | `[1,1,0,1,0,0]` |
| Reach Weapons 200 first, then balance Health and Grenade     | `[200,200,0,200,0,0]` | `[1,2,0,2,0,0]` |
| Get Health to 90, then maximize Super, then work on Class 60 | `[0,90,60,0,0,0]`     | `[0,1,3,0,2,0]` |

Within each rank the solver reduces the largest remaining gap first, then the next largest. Maximization uses 200 as the effective cap. With three equal maxima, 180/180/180 beats 195/190/160. For unequal targets the gaps are measured in points against the individual goals. Unranked positive targets form the last tier. Unranked zeroes have no target. The fragment suggester follows the same order. The existing ranking options for edits and energy break ties after ranked objectives. For equivalent outcomes the solver prefers owned armor and then Legendary or Exotic quality over leveling gear, before overflow and ordinary edit costs. A lower rarity can still win on requested stats, explicit ranking, pinning or limited availability.

Keep `result.matches` in solver order when ranks are active. The current exact-only filter can hide a better maximum that trades off a lower goal. `match.missing` and fragment `gaps` describe positive targets only. Present maxima by their achieved values. Use `complete` to distinguish a proved answer from the best found so far. `searchBlocked(result)` distinguishes bad inputs from no legal set, including proofs with zero visits.

## Tuning a piece

Empty Tuning Mod Socket (2121121504) contributes zero. The reviewed manifest lists thirty signed tuning plugs and one Balanced Tuning plug (3122197216). Only the alternatives reported as insertable on that exact socket participate. The [DIM conditional stat check](https://github.com/DestinyItemManager/DIM/blob/6b5e0fcd0f687af9f9808b6a15058f478156917e/src/app/inventory/store/stats-conditional.ts) applies Balanced Tuning to the three zero-base stats. Check the six conditional +1 investments, three distinct intrinsic rolls, installed contributions and all six reported stats before simulating this bonus. Retain the original reading if any check fails.

For example, a masterworked piece with base rolls of 26 Weapons, 25 Grenade and 20 Melee can have 5 Health, 5 Class and 5 Super. Balanced Tuning brings those three to 6. Switching to +5 Weapons / −5 Grenade leaves 31 Weapons, 20 Grenade and the original three 5s. The inventory response keeps separate plug variants when two copies of the same item have different base rolls.

## Search performance and verification

The worker shares identical stat readings, planning restrictions, energy and set metadata, and mod alternatives within a single request. Installed sockets also require the same ordered list of reusable alternatives. Each reading retains its hash, name and signed value. The message keeps every item identity for conflict checks, even though only armor needs to send stat and socket data. Socket position, insertion rights, enablement, visibility, cost and stat contributions must agree. A new search starts with an empty cache.

The solver keeps the original slot order for ties. It skips a mod change if the unchanged piece has the same requested stats, at least as much free energy and no more overflow. In fewest-edits mode the search can stop scanning more expensive choices only once the third result (or the last available distinct loadout) meets every minimum. A higher-ranked stat can still justify more edits.

Two armor pieces can sometimes trade mod changes without changing the build. The solver checks that both pieces independently support both changes and that their stat deltas, energy costs and edit counts agree. It keeps the first assignment in search order. Effects outside the 32-entry index still take the ordinary search path. Cached point ceilings share the 4 MiB allowance with the row filters.

For six ranked goals, the solver considers how many points a suffix can give up while still catching the third build. For example, a helmet might offer the strongest Grenade stat only by losing eight points across the other stats. If only two total points can be lost, the solver can exclude that trade. It computes ceilings for total losses of zero through eleven points, then falls back to the wider bounds. A compact bitset indexes each choice by its distance from a ceiling. When the cutoff improves, intersect the masks again before visiting more siblings. A missing index only costs extra work.

For the final two slots, a ceiling can hide an impossible roll. If the build needs 12 more Health but the next reachable value is 20, those eight extra points must fit alongside the other five goals. For each stat the solver records the least total lost to reach each exact value, using only legal continuations. It then gives each stat the entire loss allowance independently. If even those optimistic minimums exceed the available total, the branch cannot win. This table shares the 4 MiB budget and falls back to the usual checks for fractional stats, spans of 96 or more points or larger allowances.

For tied ranks, joint bounds allow a better worst gap even if the sum of the gaps increases. For example, gaps of 4/4/4 beat 5/2/1. The final scorer still compares the full ordered gaps. Run `npm test -- src/lib/planner/performance.test.ts src/lib/planner/search.test.ts` to check the worker size, top three builds and search visit counts on fixed synthetic inventories. These tests allow extra time for slower machines. A large search with six equal maxima can still hit the interactive budget, in which case `complete` stays false.

### Continuing an interrupted search

**Continue search** spends another time slice on the selected result. The normal search gets 1,600 ms per slice. A trial gets 1,100 ms per side, and continuing one side keeps the other result. The worker resumes the interrupted node first and then the unvisited siblings at each level. It retains the best builds, legal suffixes and cached bounds in memory. Closing results or replacing the submitted search ends that worker. An interrupted result stays provisional until its remaining branches have been checked or ruled out.

See the [performance scorecard](performance-scorecard.md) for the comparison fixtures and regression limits.

## Explaining the armor pool

Import `armorPool`, `resolveArmorMatch`, `collectionKey` and types `ArmorCandidate`, `CollectionRoll`, `CollectionSource` from `@/lib/planner/armor-pool`. The request and result types remain in `@/lib/planner/search`.

- `armorPool(request)` returns `{rows, exotics, error}`. Count eligible rows by `item.slotName` and `source`. The sources are `equipped`, `carried`, `vault`, `otherGuardian`, `postmaster` and `collections`. Show a way to inspect omitted pieces, especially when a slot has only one option.
- A row has `id`, `item`, `source`, optional `reason`, optional `missingStats` and, for a Collections row, `roll`. Reasons are `identity`, `postmaster`, `class`, `unavailable`, `excluded` (player exclusion), `filtered` (request exclusion such as Slop or unverified identity), `stats`, `pin` and `exotic`. A row with no reason is a candidate. Set requirements and the one-Exotic rule still constrain complete sets. Show any blocking error before claiming a search ran.
- [Vault instances lack a specific wearer](https://github.com/Bungie-net/api/issues/674). A false `canEquip` by itself does not rule out stored armor for a plan. The optimizer, draft and saved builds check the chosen class, real instance, slot and stats. A full destination or a current activity restriction can wait until transfer. A unique Exotic conflict can be resolved by a valid replacement set.
- The [item component](https://bungie-net.github.io/multi/schema_Destiny-Entities-Items-DestinyItemComponent.html) identifies unopened packages directly. In the Vault, bit 16 (formerly `ItemNotOnCharacter`) can disagree with an explicit `isWrapper: false`. For an unequipped Vault copy without a character, planning and Guardian Power can clear that bit alone when the item confirms it is ordinary gear. A missing reading cannot clear the flag. A wrapper item or template stays out of both planning and Power reports.
- The [equip failure flags](https://bungie-net.github.io/multi/schema_Destiny-EquipFailureReason.html) still exclude blocked, wrapped, unloaded, level-gated or unlock-gated pieces, including combined and unknown restrictions. The pool gives the reason on each affected row. Postmaster and ambiguous copies stay excluded. The original `canEquip` and transfer flags are preserved for live checks.

## Optional Collections previews

Send same-origin JSON to `POST /api/destiny/collections`. The body keeps the Guardian ID out of browser URLs. The server uses the selected membership and checks its Guardian roster. Every upstream gameplay request is a GET. The server caches public definitions only.

1. On explicit opt-in send `{characterId: hero, manifestVersion: data.manifestVersion}`. Keep the ID a decimal string. The response has `characterId`, `classType`, `manifestVersion` and `groups: {nodeHash, name, exotics, count}[]`. Counts are candidate definitions. The class Exotic group sorts first. Choose a group before loading rolls. Avoid background scans across all groups.
2. Add the numeric `nodeHash` to request one group. The response has `nodeHash`, `collections: CollectionSource` and `skipped: {restricted, unknown, missingStats}`. Only pass the matching scoped response in `request.collections`, with `request.manifestVersion` from the original inventory. Omit Collections by default and for sample accounts. Discard late responses after scope or inventory changes. If combining groups, deduplicate identical item hashes and reject conflicting readings.
3. A source contains `characterId`, `classType`, `manifestVersion` and `rolls`. Each roll provides `itemHash`, `collectibleHash`, `classType`, `slotName`, `name`, `icon`, `rarity` and six `stats`. The [Bungie node details API](https://bungie-net.github.io/multi/operation_get_Destiny2-GetCollectibleNodeDetails.html) keys collectible state by collectible hash and stats by item hash. The planner requires an acquisition cost definition, matching armor, state zero and all six reported readings. No static rolls are inferred. Unsupported or incomplete data can yield zero candidates. Show skipped counts and allow owned-only retry. Handle 401/403, 409 stale scope, 429 with Retry-After and server failures.
4. Replace the results viewer's unconditional instance lookup with `resolveArmorMatch(submittedRequest, match, originalBaseline)`. A null result requires rechecking. Otherwise render `chosen` in slot order, `owned` for owned-only details and `projection` for stat evidence. When `requiresAcquisition` is true, label the preview, show the pieces to acquire in game, and disable Use in draft. Require a refresh and a new owned search before applying. A synthetic `collection:<itemHash>` key is local to one result. Never persist, tag, pin, pass to an item action, or insert it into inventory. There are no simulated sockets, upgrades, set perks or energy for these pieces. Show unknown set changes and energy where relevant.

## Review checks

- Exercise the three rows above by keyboard and touch. Confirm that changing the rank changes the first result even when the set misses a lower target. Check lower goals, signed fragment changes, clearing all ranks and old saved builds.
- Put a common cloak on the Guardian, an equivalent Legendary in the vault and a stronger copy on another Guardian. Compare the answer, then pin, exclude, tag and unpin each. Check source counts against the eligible rows.
- Require one Exotic with multiple copies. Compare Try with and without a copy. Test an incompatible pin, missing readings, two Exotics and a Postmaster copy. Check Apply, Undo, Save, refresh and reopen.
- Check a restricted, incomplete, available and stale Collections response. Verify that only the projected result requires acquisition. Confirm no private IDs in URLs, no access tokens in responses, and no inventory actions.
