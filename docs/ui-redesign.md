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
- **Planner**: named weapon and armor rails beside the Guardian, totals and Optimize in one panel. On phones the Guardian stands beside a readable gear list, and the six totals and Optimize stay within reach until the full panel scrolls into view.
- **Inventory**: grouped filters (one group is "or", separate groups are "and"), set filters, the matching perk shown on each result, and one keyboard stop with arrow keys.
- **Item detail**: art behind the page, sockets grouped by purpose, and a fixed effect panel with the only Preview button.
- **A/B**: stats and sockets aligned by hash and role, with an option to show differences only.
- **Optimizer results**: equipped, draft and result side by side, with set gains and losses.
- **Saved builds**: a preview with the exact gear, totals, unmet targets, where each piece is and what would change.
- **Vault Clean**: protection and advice are separate, every reason is listed, and copies of one item sit together.
