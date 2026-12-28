# Item actions for the planner popup

[Plan reviewed at 6ff30a1](https://github.com/dallen2021/destiny2-build-planner/blob/6ff30a1117dce68ad81abc68d9f7e0ea3fa9b180/docs/item-actions-plan.md) · [Popup PR #32](https://github.com/dallen2021/destiny2-build-planner/pull/32)

**Keep `ENABLE_GAME_ACTIONS` unset or false.** This is the server and shared planning part of PR #33. The popup stays disabled until its separate integration and an owner-approved dev test. The sample, legacy workspaces and Vault Clean stay read-only. There are no changes to Bungie permissions or hosting.

## Review of the nine issues

Line numbers refer to [dev at 61f3ae9](https://github.com/dallen2021/destiny2-build-planner/tree/61f3ae9f4e87a8b54db0df281e2db20f81fa0a40). In this table, “route” means `src/app/api/destiny/item-actions/route.ts` and “planner” means `src/lib/destiny/item-actions.ts`.

| #   | Evidence in dev                                                                        | Decision                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `src/app/api/auth/flow.test.ts:115` records empty scopes. Route line 135 rejects them. | A missing OAuth scope field proves neither consent nor denial. Allow an attempt behind the switch. Only an explicit 2108 marks the sealed session for reauthorization until a new sign-in.     |
| 2   | `src/app/api/destiny/inventory/route.ts:100` always asks for reauthorization.          | Return a three-state action field, including an explicit off state.                                                                                                                            |
| 3   | Route lines 121–175 use the stored token directly.                                     | Refresh before sending. Preserve the rotated cookie even on a rejection or timeout. Concurrent refreshes share credentials only, leaving account selection and authorization state per caller. |
| 4   | Route lines 128–163 derive the platform from the cookie without checking the screen.   | Compare the displayed Destiny membership to the selected one before refreshing. A different linked account still gets HTTP 409.                                                                |
| 5   | Planner lines 174–188 return for a vault target before Postmaster handling.            | Pull to the owner before vaulting.                                                                                                                                                             |
| 6   | Planner lines 189–201 use the receiver for the pull.                                   | For A to B, pull on A, vault from A, transfer to B, then optionally equip on B.                                                                                                                |
| 7   | Planner lines 161–235 can transfer worn gear.                                          | Require the player to equip a replacement first. Locking a lockable equipped item is independent.                                                                                              |
| 8   | Route lines 180–192 reflect upstream text.                                             | Return stable codes, safe messages and any delay. A timeout leaves the outcome unknown.                                                                                                        |
| 9   | Route lines 173–179 accept the outer response alone.                                   | Require one success for each requested ID. Mixed, missing, duplicate, malformed and unexpected results cannot confirm the set. Keep bulk equip outside the popup.                              |

The [Bungie OpenAPI snapshot](./bungie-openapi-2.json) covers the five endpoints, `Exceptions.PlatformErrorCodes`, `Destiny.TransferStatuses`, bucket capacity and the primary profile timestamp. A 1641 indicates a unique-equip restriction. Only the local equipment check can name a known conflicting Exotic. A 99 requests sign-in without persisting an application-scope denial. The app registration and actual grants require separate verification.

## Claude's integration after both PRs land

1. Extend the inventory `Data` pick in `src/components/planner/planner.tsx` with `itemActions`, `mintedAt` and `itemSpace`. Use the on-screen snapshot and the exact instance ID. Keep IDs out of URLs, logs and analytics.
2. Call `planGearAction({ data, itemId, target })` from `@/lib/destiny/item-actions` before starting. Use the chosen Guardian's `characterId` with `location` set to `"carried"`, `"equipped"`, `"vault"` or `"lock"`. Lock also requires the desired `locked` boolean. Use the active Guardian for Vault and Lock. The helper resolves ownership. Show a failed plan's message. An empty step list needs no request.
3. Send each returned `PopupStep` as JSON to `POST /api/destiny/item-actions` with same-origin credentials. Use a single queue and disable duplicate submissions. Wait for the prior response, allow at least 100 ms between steps and respect longer delays, including before reload. Stop on any failure, ambiguous response or change of account. Never auto-retry or roll back.
4. Show the last confirmed step. A later failure can leave **this item** at an intermediate stop. A timeout does not establish its location. Do one inventory refresh at the end, including after an uncertain step. Keep actions pending until a newer snapshot for the same account confirms the expected state or the user explicitly reconciles it. Preserve focus and announce progress and errors.

### Inventory

- `itemActions: "off" | "reauth" | "ready"` replaces `requiresMoveEquipReauth`. Only `ready` permits planning. Bungie still authorizes each request.
- `mintedAt: string | null` is the validated `responseMintedTimestamp` with its original precision. Compare instants, separately per membership. A missing, equal or older timestamp cannot prove a fresh result. Never use local `fetchedAt` or promise a fixed cache lifetime.
- `itemSpace` gives free slots in `vault` and `carried[characterId][slotHash]`. The server counts raw stacks and equipped gear against manifest capacities. No guessed limits. The planner uses the gear slot independently of its current storage bucket. Incomplete inventories, missing capacity for a needed stop or an ambiguous copy block planning. A full stop blocks the entire plan before the first request. If space changes later, stop on Bungie's response. Never move other gear to make room.
- `item.state.canLock` comes from `lockable`. Require explicit permission and a known current state. `item.state.transferStatus` preserves the transfer flags alongside `canTransfer`.

### Requests and replies

Use `PopupStep` and `ItemActionResponse` from `@/lib/destiny/action-contract`. The server accepts one exact action per request. All IDs are positive decimal int64 **strings**. `membershipId` is the selected Destiny membership. The server derives `membershipType`. The client must omit it.

| Action                                                          | Fields in addition to `action`, `membershipId`, `characterId`                                      |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `transfer-to-vault`, `transfer-to-character`, `pull-postmaster` | `itemId`, positive uint32 `itemReferenceHash`, optional positive int32 `stackSize` defaulting to 1 |
| `equip`                                                         | `itemId`                                                                                           |
| `set-lock`                                                      | `itemId`, boolean `locked`                                                                         |
| `equip-set` (server only)                                       | Nonempty unique `itemIds` array                                                                    |

Both `{ ok: true }` and `{ ok: false, code, message }` can include `retryAfter` in seconds. Respect the larger of Bungie's throttle and HTTP retry delay. The response also sets `Retry-After` when known. Parse failure JSON even on non-2xx. The original plan's codes remain, with these additions.

| Code         | Meaning                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account`    | HTTP 409. Reload the selected account. Never redirect a pending step to another account.                                                                                 |
| `invalid`    | HTTP 400 for invalid requests. Rebuild the plan from the current item.                                                                                                   |
| `unverified` | Local planning cannot verify this inventory or destination. Refresh before continuing.                                                                                   |
| `partial`    | Bulk results differ across items. Reconcile using the returned `equipResults` array of `{ itemId, code }` in request order. A missing or duplicated result is `unknown`. |

Capacity, class and named Exotic checks run on the shared snapshot before a sequence. The server validates session, account and request shape on each step. Bungie remains authoritative for current item ownership, available space and eligibility. No lock across devices or atomic multi-step move is assumed.

## Verification

Run `npm test -- src/app/api/destiny/item-actions/route.test.ts src/lib/destiny/gear-action.test.ts` for the mocked route and planning cases. The tests stub network access before mocking the feature gate. The popup still needs mocked interaction tests for queue timing, interruption, stale refreshes, focus and announcements. Real permissions, timing and live item behavior are unverified.
