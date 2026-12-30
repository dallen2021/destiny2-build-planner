# Performance scorecard

## Round 2 · Equal-total armor and inventory refreshes

**8 objectives cleared** against [Round 1 on dev](https://github.com/dallen2021/destiny2-build-planner/tree/b926079ce2c222d2f40ff4bdc4a11d880568609f). Each objective scores once. Several rows below show different checks of the same objective. These are synthetic inventories and public catalog records.

### Six-stat challenge

**24 of 24 wins.** Every case took fewer visits. The complete ordered results matched for all 72 builds, including IDs, mods, stats, moves, edits and remaining energy. Across the matrix, the solver visited 17,607,220 states before Round 1, then 5,110,467 and now **1,666,308**. That is a 67.4% drop this round and a 90.5% drop overall.

| Pieces | Seed | Round 1 visits | Round 2 visits | Reduction |
| ---: | ---: | ---: | ---: | ---: |
| 50 | 711 | 38,474 | 20,407 | 47.0% |
| 250 | 711 | 72,312 | 27,424 | 62.1% |
| 300 | 999 | 770,153 | 239,691 | 68.9% |
| 500 | 711 | 331,242 | 107,984 | 67.4% |
| 500 | 397 | 719,948 | 179,067 | 75.1% |

**Bonus challenge cleared.** The 180-piece equal-total fixture went from 1,515,403 visits to **61,834** (95.9% fewer). The local Chromium production build previously needed four continuations at 1,366 px and three at 320 px. Both finished in one search this round. This extra case is outside the 24 above. The interactive time limits are unchanged. Elapsed times and interruptions still depend on device speed and the vault.

In a separate stress test with 44 equal-total pieces per slot, the production build completed after two continuations on desktop and three at 320 px while the test suite was running. All eight cold worker comparisons run separately from the suite finished in one slice with the same results as Round 1.

### Other objectives

| Objective | Round 1 | Round 2 | Verification |
| --- | ---: | ---: | --- |
| Send a six-rank 500-piece search to the worker | 363,538 bytes | 193,123 bytes | Per-copy socket order, restrictions, set names and energy checked after structured clone |
| Read display scales for 960 weapons with 19 stats each | 18,240 lookups | 19 lookups | Identical serialized inventory, separate values for each copy |
| Expand repeated plug alternatives | 10,328 objects | 35 objects | Same 10,328 positions, with independent arrays and frozen alternatives for each identical table entry |
| Narrow Database searches while typing | 90,607 rows scanned | 2,421 rows scanned | Same counts, order and page contents, including 1,000 mixed queries |
| Reduce initial planner scripts | 420,000 bytes gzip | 416,570 bytes gzip | All 3,151 curve references across 1,650 weapons round-tripped against the original table |
| Reduce the complete optimizer worker | 28,690 bytes gzip | 16,560 bytes gzip | Shared ability reader, canonical selection order and invalid-record recovery |

### Replay Round 2

Run the following under Node 22.

```sh
PLANNER_SCORECARD=1 npm test -- src/lib/planner/performance.test.ts --reporter=verbose
npm test -- src/lib/destiny/planner-inventory.test.ts src/lib/destiny/inventory-wire.test.ts src/lib/planner/catalog-wire.test.ts src/lib/planner/weapon-preview.test.ts src/lib/planner/record-validation.test.ts
npm run build
```

- The opt-in test prints visits and structured-clone message sizes for all 24 fixtures and checks a digest of the 72 reference matches. The normal test run includes the equal-total bonus and separate visit limits for 50, 250 and 500 pieces. The worker budget is now 55,000 bytes raw and 21,000 bytes gzip. The digest covers the serialized matches in fixture order, excluding visit counts and timings.
- The 500-piece message uses seed 711. The original Round 1 message fixture allowed mods and left the ranks unset. That same fixture fell from 363,497 to 193,082 bytes. Adding the six equal ranks used by the replay adds 41 bytes to both measurements.
- The scale check uses one stat group with 19 offset display curves, 960 distinct IDs and no installed sockets. Repeated copies can reuse labels and scales only within one refresh, item kind and stat group. Weapon investment breakdowns are a separate pass.
- The decoder check repeats sample weapons and armor with sockets in sample order to 960 items, assigns distinct IDs, points the perk view at the first socket and clears masterwork and ornament aliases. Encode and JSON round-trip one compact response, decode it, then count distinct object references in all reusable plug lists. Paged responses share alternatives within each decoded page.
- The Database check uses the packed catalog, a 40-row page and all prefixes of `hand cannon` with weapon filters `Rapid Hit` and `Explosive Payload`. Count each row entering the search loop. Round 1 scanned all 8,237 rows for each of 11 keystrokes. The browser now starts with 2,208 weapons and then scans the full previous match set each time, including off-page matches. The server scans 24,288 rows for this sequence. Only the browser keeps the previous match set. Changed fields, shorter terms and broader filters can require a fresh scan.

## Round 1 · Six-stat armor search

**6 objectives cleared** against [the PR 86 build](https://github.com/dallen2021/destiny2-build-planner/tree/024942d11fcf147ff76b36ce4024709a6b0d7884). Each point needs a measurable improvement or a reproduced failure, plus a check that the result is still correct. The planner stores no score or player data for this exercise.

| Objective | Before | After | Verification |
| --- | ---: | ---: | --- |
| Prove the best three six-stat builds from 500 pieces | 2,715,754 visits | 331,242 visits | Same IDs, stats, mods, energy, moves and edits |
| Finish a search that runs out of time | Start over | Resume from the unfinished branch | Repeated interruptions give the same final builds as an uninterrupted run |
| Send less data to the worker for 500 armor pieces | 474,017 bytes | 363,497 bytes | Preserve stat conflicts, per-copy insertion rights and duplicate sightings |
| Reuse public Database details | 8.51 ms | 2.06 ms | Same JSON for 12 warm lookups with independent response streams |
| Keep the solver out of the initial page | 434,100 bytes gzip | 420,000 bytes gzip | Checked the page chunks and opened the optimizer in Chromium |
| Reduce the worker download including its bootstrap | 38,702 bytes gzip | 28,690 bytes gzip | Saved build, artifact, integer-boundary and worker checks |

### Search challenges

The generated roll distribution in [performance.test.ts](../src/lib/planner/performance.test.ts) includes vault items, Exotics, mod alternatives and mixed energy budgets. Use equal priority 1 with six empty targets. The two comparison builds were given enough time to finish. The interactive limits stay at 1,600 ms for a search and 1,100 ms per trial side.

| Pieces | Seed | Prior visits | Current visits | Reduction |
| ---: | ---: | ---: | ---: | ---: |
| 50 | 711 | 43,072 | 38,474 | 10.7% |
| 250 | 711 | 137,840 | 72,312 | 47.5% |
| 500 | 711 | 2,715,754 | 331,242 | 87.8% |
| 500 | 397 | 8,143,143 | 719,948 | 91.2% |

Across the 24 combinations of 10, 20, 30, 50, 60 and 100 pieces per slot with seeds 711, 42, 397 and 999, visits fell from 17,607,220 to 5,110,467. All three full results matched in every case. This counts search states. Time varies by device and by how many rolls compete closely.

**Bonus challenge** — Give 36 pieces per slot the same total by shuffling 28, 23, 16, 6, 5 and 5. Even this smaller inventory can time out. The local production build finished it using **Continue search** on desktop and a 320 px viewport. Only the open worker holds progress. Closing the results discards it.

### Rechecking Round 1

- Run `npm test -- src/lib/planner/performance.test.ts src/lib/planner/search.test.ts src/lib/planner/solver-baseline.test.ts src/components/planner/optimize.test.tsx src/app/api/destiny/catalog/route.test.ts`. The tests check work, outputs and limits independently of machine speed.
- Run `npm run build` under Node 22. The postbuild check counts the initial page scripts and the entire worker. Round 1 used a worker budget of 100,000 bytes raw and 33,000 bytes gzip.
- For the worker message, use the size of Node's V8 serialization after a structured clone. This measures a local message, separate from network downloads.
- For the Database comparison, request the first 12 catalog hashes in order with the current version, read each body as text and compare the bytes. The table reports the median of 41 warm local batches in the second pass, excluding the network. The server retains at most 64 public details or 2 MiB, whichever limit is reached first. Missing and stale requests still bypass the cache.

See [armor optimizer integration](armor-optimizer.md#search-performance-and-verification) for ranking and continuation behavior.
