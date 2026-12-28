# In-game item actions: original plan

> **Historical document. Do not use it as setup instructions.** It was written against dev `61f3ae9`, before any of this was built, and is kept as the design record. Phrases such as "today" and "stays off" below describe that commit.
>
> The work has shipped:
>
> - Server: [PR 34](https://github.com/dallen2021/destiny2-build-planner/pull/34) fixed the nine problems. The current contract is in [item-actions-server.md](./item-actions-server.md) and `src/lib/destiny/action-contract.ts`.
> - Popup: [PR 35](https://github.com/dallen2021/destiny2-build-planner/pull/35) connected Lock, Vault, Pull and Equip.
>
> `ENABLE_GAME_ACTIONS` still decides whether actions run in each environment. Enabling it in production is a separate decision for the owner.

Goal: make Lock, Vault, Pull and Equip in the item popup work on the player's real gear, on dev first. The popup is in [PR 32](https://github.com/dallen2021/destiny2-build-planner/pull/32), where these buttons are disabled.

## What has to be fixed first

The route, the command builder and a drop planner already exist. The popup cannot use them safely yet.

| #   | Problem today                                                                                                                        | Where                                         | Result if switched on now                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Permission is read from the token's `scope` field. Bungie's documented response has no such field, and our sign-in test stores `[]`. | `oauth.ts`, auth callback, item actions route | Every action is refused, even after the player grants permission                     |
| 2   | `requiresMoveEquipReauth` is always `true`.                                                                                          | inventory route                               | The UI cannot tell who needs to sign in again                                        |
| 3   | The action route does not renew the access token.                                                                                    | item actions route                            | Actions fail once the token expires, about an hour after sign-in in Bungie's example |
| 4   | The account comes from the cookie and is not compared with the one on screen.                                                        | item actions route                            | With two linked accounts or two tabs, a request can go to the wrong account          |
| 5   | Postmaster to vault plans a transfer with no pull.                                                                                   | `planItemDropTransaction`                     | Bungie should refuse it                                                              |
| 6   | Postmaster to another Guardian pulls on the destination Guardian.                                                                    | `planItemDropTransaction`                     | The pull names a Guardian who does not hold the item                                 |
| 7   | Moving an equipped item plans a transfer with no replacement.                                                                        | `planItemDropTransaction`                     | Bungie has a specific error for this (1656)                                          |
| 8   | Errors reach the browser as text, with no code.                                                                                      | item actions route                            | The UI cannot say "go to orbit" or "vault full"                                      |
| 9   | Bulk equip returns a status per item, which nothing reads.                                                                           | item actions route                            | A partly failed set looks successful                                                 |

Problems 1, 5, 6 and 7 were reproduced against the current code. The rest come from reading it.

## Proposed behavior

- **One request per step.** The shared planner returns the steps and the UI sends them in order, stopping at the first failure. The popup can then say exactly where the item ended up.
- **Serial, at least 100 ms apart.** This matches DIM's limit for these endpoints. Honor `ThrottleSeconds` when Bungie sends it.
- **No optimistic moves.** A tile moves after Bungie confirms the step.
- **No blind retries.** After a timeout the result is unknown, so reload the inventory before offering another try.
- **One reload after the last step.** Ignore a profile whose `responseMintedTimestamp` is not newer than the one on screen. Bungie's 2018 FAQ says character data can be cached for up to 30 seconds and that a successful write clears it.
- **Nothing else moves without the player seeing it.** If the destination is full, stop and say so. The first release does not move other gear aside. The owner chose this over DIM's approach of making room.
- **Equipped items.** Vault and Pull are unavailable until the player equips something else in that slot.
- **Exotics.** If equipping would break the one-Exotic rule, name the Exotic in the way and stop.
- **Vault Clean stays advisory.** It gets no action buttons.

## Contract for the UI

Request, one step at a time:

```ts
POST /api/destiny/item-actions
{ membershipId, action, characterId, itemId, itemReferenceHash?, stackSize?, locked? }
```

Reject with 409 when `membershipId` differs from the session account. `equip-set` stays out of the popup until problem 9 is fixed.

Response:

```ts
{ ok: true }
{ ok: false, code, message, retryAfter? }
```

| `code`     | Bungie error                | Popup message                                 |
| ---------- | --------------------------- | --------------------------------------------- |
| `reauth`   | 99, 2108                    | Sign in with Bungie again to allow moves      |
| `location` | 1634, 1671                  | Go to orbit or a social space, then try again |
| `full`     | 1637, 1642                  | No room there                                 |
| `equipped` | 1656                        | Equip something else first                    |
| `exotic`   | 1641                        | Only one Exotic can be equipped               |
| `missing`  | 1623                        | This item moved. Inventory reloaded           |
| `busy`     | 31, 51, 1672                | Bungie is busy. Try again shortly             |
| `refused`  | 1640, 1655, 1660, 1663      | Bungie doesn't allow this for this item       |
| `off`      | none                        | Not switched on                               |
| `unknown`  | anything else, or a timeout | Couldn't confirm the move. Inventory reloaded |

The inventory payload also needs:

- `itemActions: "off" | "reauth" | "ready"`, replacing `requiresMoveEquipReauth`
- `mintedAt`, from `responseMintedTimestamp`

Bungie sets scope in the app portal and does not report it per token. So treat a signed-in player as `ready` until Bungie returns 2108, then remember `reauth` in the session until the next sign-in.

## Who does what

1. **Codex, server**: fix the nine problems, add the contract above, and test each one with mocked Bungie responses. The switch stays off.
2. **Claude, UI**, after PR 32 and step 1 merge: wire the four buttons, step progress, messages, focus and screen reader announcements. Tests and browser checks use a mocked route and never call Bungie.
3. **Owner, dev only**: tick "Move or equip Destiny items" on the dev app in the Bungie portal (the label may differ), set `ENABLE_GAME_ACTIONS=true` for the dev branch in Vercel, redeploy, and sign in again.
4. **Owner, live check on dev**, with an item that does not matter, in this order: lock and unlock, vault, pull, equip, then Postmaster. Repeat one during an activity and one with a full slot, to see the messages.
5. **Production** is a separate decision after the live check.

To undo at any point, set `ENABLE_GAME_ACTIONS` to false and redeploy. This stops new actions. It does not reverse moves already made.

## Not included

- **Infusion**: Bungie's API has no action for it.
- **Changing perks and mods**: `InsertSocketPlugFree` could support this under the same permission. It needs its own plan.
- **Equipping a whole build, moving gear aside and drag and drop**: worth adding once single moves are proven.

## Sources

- `docs/bungie-openapi-2.json` for endpoints, permissions, error codes and timestamps
- [Bungie OAuth documentation](https://github.com/Bungie-net/api/wiki/OAuth-Documentation) and [Scopes](https://github.com/Bungie-net/api/wiki/Scopes): scope is set in the portal, and existing users must authorize again after a change
- [Bungie cache FAQ](https://github.com/Bungie-net/api/wiki/FAQ:-Cache-times,-in-game-interactions,-and-busting-the-cache), last edited in 2018
- DIM's [rate limits](https://github.com/DestinyItemManager/DIM/blob/master/src/app/bungie-api/rate-limit-config.ts) and [profile freshness check](https://github.com/DestinyItemManager/DIM/blob/master/src/app/inventory/d2-stores.ts)
