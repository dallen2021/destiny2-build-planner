# Performance scorecard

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

### Rechecking a round

- Run `npm test -- src/lib/planner/performance.test.ts src/lib/planner/search.test.ts src/lib/planner/solver-baseline.test.ts src/components/planner/optimize.test.tsx src/app/api/destiny/catalog/route.test.ts`. The tests check work, outputs and limits independently of machine speed.
- Run `npm run build` under Node 22. The postbuild check counts the initial page scripts and the entire worker. The worker budget is now 100,000 bytes raw and 33,000 bytes gzip.
- For the worker message, use the size of Node's V8 serialization after a structured clone. This measures a local message, separate from network downloads.
- For the Database comparison, request the first 12 catalog hashes in order with the current version, read each body as text and compare the bytes. The table reports the median of 41 warm local batches in the second pass, excluding the network. The server retains at most 64 public details or 2 MiB, whichever limit is reached first. Missing and stale requests still bypass the cache.

See [armor optimizer integration](armor-optimizer.md#search-performance-and-verification) for ranking and continuation behavior.
