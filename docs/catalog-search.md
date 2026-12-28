# Database search

The Database can search the public English item definitions in the browser. Fetch once when the Database opens. The initial planner and the armor worker do not need this index.

## Using the index

Pass the bundled `game.version` from `@/lib/planner/gear` to `GET /api/destiny/catalog?index=<version>`. Import the search functions from `@/lib/planner/catalog-search`. The server module `catalog.ts` reads the compressed catalog from disk.

```ts
const search = createCatalogSearch(index);
const { query, perks, kind } = catalogQuery(params);
const all = search(query, perks, kind);
const page = search(query, perks, kind, 40, 40);
```

Compile one search function per index. The result has `version`, the total `count` before pagination and the ordered `results`. Offset starts at zero. Omitting the last argument gives all remaining matches. A UI that requires exact type or rarity matches can apply its extra filter to all matches before slicing.

`CatalogIndex` contains `version`, `items` and a dictionary named `pools`. Each item has its definition hash, name, kind, type, slot, icon, rarity and classType, plus damage, ammo label and watermark when available. Each entry in an item's `pools` addresses a normalized search string for one socket. Two identical sockets can reference the same dictionary entry. They still count as two sockets. The search assigns each requested perk to a separate compatible socket. Search by the base perk name. The index includes defaults and standard alternatives. Weapon detail supplies the enhanced choices, icons and individual plug hashes.

## Enhanced weapon perk previews

Call `canPreviewEnhanced(item, socket.index, plug.plugHash)` from `src/lib/planner/gear.ts` when offering enhanced choices in the Database. A preview requires an enabled, visible alternative on a public weapon definition and a standard counterpart in the same socket and category. The default may be that counterpart. Use the enhanced flag and hash to distinguish the two, even when both are named “Enhanced Battery”. Mods, masterworks and intrinsic upgrades stay outside this preview.

Keep the existing `{ index, hash }` choices and pass the full roll to `rollLink`. On opening a link, use `parseRoll` with the exact definition and its manifest version. Show selected enhanced perks even if the toggle normally hides them. Use `projectWeapon(item, choices, true)` to recompute from definition values. For Trust (`810474118`), Range starts at 37. Hammer-Forged Rifling in socket 1 brings it to 47 with `3250034553` or 49 with `1147230557`.

The preview models a theoretical roll. It cannot establish drop, crafting or upgrade eligibility. Owned copies keep their own socket availability, installed perks and instance stats. Opening a public link never applies a choice in game.

## HTTP behavior

| Request to `/api/destiny/catalog`                      | Result                                 | Caching                             |
| ------------------------------------------------------ | -------------------------------------- | ----------------------------------- |
| `?index=<version>`                                     | Entire compact index                   | One year, immutable                 |
| `?hash=<hash>&version=<version>`                       | Single definition and related editions | One year, immutable                 |
| `?hash=<hash>`                                         | Current detail                         | Browser 15 minutes, shared one hour |
| `?q=trust&kind=weapon&perks=Firefly&offset=0&limit=80` | Current search page                    | Browser 15 minutes, shared one hour |

Search accepts up to 100 query characters and four comma-separated perk terms within 160 characters. `limit` accepts integers from 1 to 200 and defaults to 40. Invalid lookups return 400 and missing details return 404. A version mismatch returns 409. Errors use `no-store`. On 409, fall back to the unversioned endpoint and offer a page refresh. Keep incompatible versions separate. If the index format ever changes independently of the manifest, use a new URL for that format.

The optional top-level `source` in detail comes from the matching, unredacted collectible for that exact item hash. Random-roll reacquisition warnings are omitted. A source describes the manifest entry and cannot guarantee current availability. No verified item-to-season mapping exists in this snapshot. The API omits season details and never infers them from an icon or a same-name edition.

The API reads the checked-in public catalog only. Inventory, account data, tokens and item instance IDs are outside this contract.
