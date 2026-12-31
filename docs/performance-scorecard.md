# Performance scorecard

## Round 4 · First outfit and recovery

Compared with [PR 91 on dev](https://github.com/dallen2021/destiny2-build-planner/tree/aaf1401aa2c4f7db8397cba8983c474b2ff552d6) using local production builds. Four fresh Chromium contexts per column, baseline build first. Times are medians from navigation. Contexts share driver and server warm-up. Software rendering on Linux and a synthetic three-Guardian inventory with 1,143 items isolate client work. Actual signed-in latency depends on the device, profile and network.

| Milestone | Previous | Current | Previous reduced motion | Current reduced motion |
| --- | ---: | ---: | ---: | ---: |
| First content | 0.35 s | 0.46 s | 0.45 s | 0.61 s |
| First gear request | 2.00 s | 1.48 s | 2.22 s | 2.11 s |
| Outfit ready | 2.99 s | 2.67 s | 2.94 s | 3.15 s |
| Second animation callback after ready | 5.44 s | 4.77 s | 5.43 s | 6.23 s |

The frame measurement approximates a rendering opportunity. The test loads five local Warlock assets with the same theme. The closed theme picker now uses the small CPU preview. The painted background waits for the first outfit or a five-second timeout. Flat themes and an explicit theme preview can appear immediately.

In the first series the normal-motion frame ranged from 5.08 to 7.66 seconds previously and 4.12 to 10.03 seconds afterward. With reduced motion it ranged from 4.45 to 6.80 seconds previously and 5.61 to 8.47 seconds afterward. First content and reduced-motion frame medians were slower. The initial theme thumbnail no longer requires a synchronous WebGL pixel read. The software renderer can still stall during context creation.

### Alternating builds

For a second check, each pair used fresh contexts in a shared browser and alternated which build ran first. Both local servers used the same synthetic inventory and five armor assets. Each row shows the median second animation callback after the model reported ready.

| Motion | Previous | Current | Earlier current frame |
| --- | ---: | ---: | ---: |
| Normal | 5,327.5 ms | 4,130.0 ms | 4 of 4 |
| Reduced | 5,429.0 ms | 4,313.5 ms | 4 of 4 |

These small samples measure scheduling on one machine. They do not establish how much time a signed-in player saves.

### Public manifest replay

| Input chunk | Previous open | Current open |
| --- | ---: | ---: |
| 4 KiB | 2,235.5 ms | 1,416.0 ms |
| 16 KiB | 1,997.5 ms | 1,666.0 ms |
| 64 KiB | 2,028.0 ms | 2,114.0 ms |

Node 22 replayed the same in-memory archive in four alternating pairs per chunk size. Each open included inflation, validation, temporary storage and SQLite setup. All 24 trials resolved 1,101 public definitions. Small chunks share native inflation calls. Reads larger than 8 KiB pass through directly. The larger-chunk controls show run-to-run variability. No network, account or deployment latency is included.

### Keyboard recovery

All 13 model retries recovered after an injected HTTP 503. These medians run from Enter to the second animation callback after recovery. The benchmark overlapped a build on the same machine, so use the times for diagnosis only.

| Failed resource | Trials | Requests per retry | Canvas reused | Median |
| --- | ---: | ---: | --- | ---: |
| Bond | 5 | 1 | Yes | 620 ms |
| Shader | 5 | 1 | Yes | 1,010 ms |
| All five pieces | 3 | 5 | No | 3,334 ms |

Single-resource retries fetched a public asset from dev. Full retries used local fixtures. Focus returned to the model on success and to Retry on repeated failure. Five simulated inventory refreshes each made one request and kept focus on Refresh inventory.

### Verification

- Exercise the same Guardian in independent tabs. An identical edit should converge. If another edit arrives during a conflict, the first overwrite attempt must preserve the newer version. Different saved-build sources remain distinct.
- Simulate 503s for one armor piece or one palette. Retry reuses the canvas and requests the missing resource. A complete failure needs a new scene. After keyboard activation, check focus on the model or the returning Retry button.
- In browser Performance, inspect the first `d2:` marks per page. The inventory response exposes same-origin `Server-Timing` durations. The `world` interval includes manifest work, any shared wait and definition lookup. The `manifest_open` interval includes body download and unpacking. Neither should be added twice. Collect only the names and durations.

Run `npm test`, `npm run lint` and `npm run build` with Node 22. The build checks the entry and worker size limits.

## Round 3 · Larger vaults

**39 wins in 39 six-stat searches.** Against [Round 2 on dev](https://github.com/dallen2021/destiny2-build-planner/tree/e89f2cf92b44749f10855d2d2c1524ec8a725bed), the solver visited **1,875,772** states, down from **3,524,287** (46.8%). The same 117 builds won in the same order, including exact copies, mods, moves, edits and remaining energy. These are synthetic stress tests. The number of armor pieces describes the input, independent of in-game vault capacity.

### Six-stat challenge

| Armor pieces | Searches | Round 2 visits | Round 3 visits | Reduction |
| --- | ---: | ---: | ---: | ---: |
| 50 to 500, original matrix | 24 | 1,666,308 | 1,013,782 | 39.2% |
| 600 | 4 | 289,752 | 179,303 | 38.1% |
| 800 | 4 | 379,024 | 227,722 | 39.9% |
| 1,000 | 4 | 282,251 | 147,872 | 47.6% |
| 220, equal totals | 1 | 91,843 | 22,781 | 75.2% |
| 300, equal totals | 1 | 231,034 | 63,473 | 72.5% |
| 400, equal totals | 1 | 584,075 | 220,839 | 62.2% |

The twelve larger inventories took **41.7% fewer visits** in aggregate. The original 24 now cost 94.2% fewer visits than before Round 1. The separate 180-piece equal-total bonus fell from 61,834 to 27,354 visits. That case has its own test and is outside the 39 above.

The 400-piece tie took more work than the four 1,000-piece runs combined. Equal totals make it harder to rule out competing rolls. The solver now accounts for both overshoot and lost points in the final three slots. With exactly two slots left and no points to spare, it can also reject impossible pairs. The [optimizer notes](armor-optimizer.md#search-performance-and-verification) describe when these checks apply and how the solver falls back.

In three alternating local Node 22 runs per version, median time for seed 711 fell from 1,251 to 939 ms at 800 pieces, from 755 to 606 ms at 1,000 pieces and from 7,096 to 2,471 ms at 400 equal-total pieces. These runs included input projection and a complete solve after one warmup. Machine load varied, especially for the longest run. The score uses deterministic visits. Demanding searches may still need **Continue search**.

### Other objectives and tradeoffs

| Measurement | Round 2 | Round 3 | Check |
| --- | ---: | ---: | --- |
| Worker message for 500 armor pieces | 193,123 bytes | 144,242 bytes | All identities retained, Exotic labels and insertion rights preserved |
| Worker message for 1,000 armor pieces | 379,180 bytes | 281,418 bytes | Same seed 711, mods enabled and six equal ranks |
| Distinct reusable plug objects in a paged 960-item refresh | 389 | 35 | Same 10,328 positions across 15 pages, independent lists and per-copy flags |
| Armor stat reads for 1,000 items when tags or draft protection change | 1,000 | 0 | Initial assessment still checks all 1,000. A fresh inventory or completeness change invalidates the assessment |
| Planner entry, gzip | 416,570 bytes | 416,819 bytes | Increased by 249 bytes |
| Optimizer worker with bootstrap, gzip | 16,560 bytes | 17,024 bytes | Increased by 464 bytes, within the 21,000-byte budget |

The first two rows measure local messages using V8 serialization after structured clone. The last two measure script downloads. The page decoder shares frozen alternatives only across pages decoded from the same response. Reused pages keep their previous objects. Vault Clean still checks current tags and build protections each time. In a separate comparison, 250 reports over 1,000 synthetic rows each matched the prior groups and ordered reasons, including incomplete data and conflicting IDs.

### Replay Round 3

Run under Node 22 from the repository root.

```sh
PLANNER_SCORECARD=1 npm test -- src/lib/planner/performance.test.ts --reporter=verbose
npm test -- src/lib/planner/solver-input.test.ts src/lib/destiny/reconcile-inventory.test.ts src/lib/destiny/vault-clean.test.ts
npm run build
```

- The first replay preserves the Round 1 digest. The second checks all 45 new ordered results against Round 2. It uses 120, 160 and 200 pieces per slot with seeds 711, 397, 42 and 999, followed by 44, 60 and 80 equal-total rolls per slot with seed 711. Each equal-total roll shuffles 28, 23, 16, 6, 5 and 5.
- The regular suite checks the 1,000-piece result directly and bounds the work for both the old and new fixtures. The replay allows extra time to prove each result. The interactive limits remain 1,600 ms per search slice and 1,100 ms per trial side.
- For the paged decoder, use the Round 2 sample fixture below with a cold v3 response from `inventoryPages(data, null, true)`. JSON round-trip the response and count distinct references across all reusable plug lists after `reconcileInventory`. The Round 2 single-response measurement used the unpaged compact format.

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
- The decoder check repeats sample weapons and armor with sockets in sample order to 960 items, assigns distinct IDs, points the perk view at the first socket and clears masterwork and ornament aliases. Encode and JSON round-trip one compact response, decode it, then count distinct object references in all reusable plug lists. In Round 2, paged responses shared alternatives within each decoded page.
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
