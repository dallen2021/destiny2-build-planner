# UI redesign

Base: `codex/d2-planner-ui-base` at `e472181`. Scope: the live planner at `src/app/page.tsx` and everything under `src/components/planner`. The renderer, data layer, API routes and storage formats are unchanged.

## Principles

- One dark surface scale and one gold accent. Gold means "act" or "selected".
- Ice blue means "your draft or preview" and nothing else. Green and coral show gains and losses.
- Barlow Condensed for titles, section labels and numerals. Geist for everything read as text.
- State is always text or a glyph as well as a color. Masterwork is a double rim plus "MW" and is independent of the Exotic color.
- Looking never commits. Hover, focus and tap only inspect. Preview, Undo, Reset and Use in draft are explicit.
- Controls that react to hover have a reserved size, so nothing moves under the pointer.

## Structure

| File           | Contents                                                             |
| -------------- | -------------------------------------------------------------------- |
| `theme.css`    | Tokens, resets, buttons, selects, fields, item tiles, chips, dialogs |
| `shell.css`    | Header, navigation, title row, notices, footer                       |
| `guardian.css` | Stage, gear rails, totals, theme picker                              |
| `gear.css`     | Inventory, tray, Vault Clean, Armory                                 |
| `inspect.css`  | Item detail, sockets, comparison                                     |
| `build.css`    | Targets, results, build comparison, saved build preview              |

These replace `planner.css`, `arsenal.css` and `inspection.css`. `horizon.css` replaces
`starfall.css` and styles the pixel background.

## Screens

- **Navigation**: a top bar on desktop and a bottom tab bar below 1000 px. The menu button is gone.
- **Planner**: named weapon and armor rails beside the Guardian, totals and Optimize in one panel. On phones the Guardian stands beside a readable gear list, with the six totals and Optimize above it. On tablets that bar stays at the bottom of the screen until the full panel scrolls into view.
- **Inventory**: grouped filters (one group is "or", separate groups are "and"), set filters, the matching perk shown on each result, and one keyboard stop with arrow keys.
- **Item detail**: art behind the page, sockets grouped by purpose, and a fixed effect panel with the only Preview button.
- **A/B**: stats aligned by hash and sockets by purpose, with an option to show differences only. Raid, artifice and unknown sockets stay unmatched unless their plug category is the same. The footer names the copy its buttons change.
- **Optimizer results**: equipped, draft and result side by side, with set gains and losses, every draft mod the result changes or drops, and any pin it cannot keep.
- **Saved builds**: a preview with the exact gear, totals, unmet targets, where each piece is and what would change. It names the subclass behind the totals and says when definitions or the subclass changed since saving.
- **Vault Clean**: protection and advice are separate, every reason is listed, and copies of one item sit together.

## Draft safety

`draft-changes.ts` and `build-check.ts` hold these rules as plain functions with tests.

- A selected item missing from the latest inventory keeps its reference in the draft. Saving is off until it returns or is replaced, because a saved build needs the item's name and hash to find it again.
- Applying an optimizer result replaces only armor. Weapon choices stay, as do planned mods already in game on armor the result keeps, and pins the result cannot keep are removed after the dialog says so. Undo restores the whole draft.
- A saved build opens with its whole plan. Gear that is late, missing or changed keeps its slot, says why, and stays out of totals, set bonuses and searches. Saving waits until it is resolved.
- A stat counts as verified only if `armorBaseline` knows its adjustment. Otherwise it shows as `~` with the reason, no target is called met or missed, and no search depends on it. Saving is not affected.
- Optimizer results are dropped when a sync would change the search behind them.
- A planned mod that is now inserted in game stops counting as a change. `settle` hides it before the model checks the draft, because the model lists only mods that are not installed. The draft and the saved build keep the plan, so it counts again if the mod is taken out. Every edit starts from that full plan, not from the settled draft, or it would lose weapon perks that are already in game. Only a visible, enabled socket holding that exact plug counts as inserted.
- Item detail stores only the sockets the user touched and lays them over the current plan, so a sync behind it cannot drop or bring back a choice.
- With a saved build open, "Saved" compares the whole plan, including mods already in game. With none open, only differences from the equipped gear count as unsaved.
- Saving is also off while the draft holds two Exotic weapons or two Exotic armor pieces.
- Reset closes the saved build and Undo opens it again, unless it was changed or deleted elsewhere.
- A draft or saved build with an empty weapon or armor slot is called incomplete. It never reads as matching your equipped gear.
- A preview says "Ready" only when every piece is found and usable and nothing around the build changed. `eligible` in `src/lib/planner/model.ts` decides what is usable.
