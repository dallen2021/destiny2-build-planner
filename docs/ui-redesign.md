# UI redesign

Base: `codex/d2-planner-ui-base` at `e472181`. Scope: the live planner at `src/app/page.tsx` and everything under `src/components/planner`. The renderer, data layer, API routes and storage formats are unchanged.

## Principles

- One dark surface scale and one gold accent. Gold means "act" or "selected".
- Ice blue means "your draft or preview" and nothing else. Green and coral show gains and losses.
- Barlow Condensed for titles, section labels and numerals. Geist for everything read as text.
- State is always text or a glyph as well as a color. Masterwork is the gold frame and strip from the game, named for screen readers, and is independent of the Exotic color.
- Looking never commits. Hover and focus only inspect. Selecting a perk previews it at once, and Undo or Reset takes it back. Use in draft is explicit.
- Controls that react to hover have a reserved size, so nothing moves under the pointer.

## Structure

| File            | Contents                                                             |
| --------------- | -------------------------------------------------------------------- |
| `theme.css`     | Tokens, resets, buttons, selects, fields, item tiles, chips, dialogs |
| `shell.css`     | Header, navigation, title row, notices, footer                       |
| `guardian.css`  | Stage, gear rails, totals, theme picker                              |
| `gear.css`      | Planner tray, Vault Clean                                            |
| `database.css`  | Database list, filters, stage, type and ammo glyphs                  |
| `board.css`     | Inventory page and item popup                                        |
| `inspect.css`   | Item detail, sockets, comparison                                     |
| `build.css`     | Targets, results, build comparison, saved build preview              |
| `abilities.css` | Ability band on the planner page, subclass, artifact, advice, stats  |

These replace `planner.css`, `arsenal.css` and `inspection.css`. `horizon.css` replaces
`starfall.css` and styles the pixel background. Its rules for the theme pictures sit on top
of the picker's own in `guardian.css`.

## Screens

- **Navigation**: a top bar on desktop and a bottom tab bar below 1000 px. The menu button is gone.
- **Planner**: named weapon and armor rails beside the Guardian, totals and Optimize in one panel. On phones the Guardian stands beside a readable gear list, with the six totals and Optimize above it. On tablets that bar stays at the bottom of the screen until the full panel scrolls into view.
- **Inventory**: every Guardian, the vault and the Postmaster on one page, in the order DIM users know. A tile shows the season, tier, frame or archetype, lock, tag, Champion type, element and Power. A search fades what it leaves out, or hides it. Below 1000 px one Guardian or the vault shows at a time. The board is one keyboard stop with arrow keys.
- **Vault view**: each vault group starts with a cell that shows its icon and count, and folds away. Frames, archetypes and sets share icons, so those cells show the name too. The View menu groups weapons and armor, sorts, reverses and sets the tile size. It is kept in `d2bp:inventory:view` on the device. `vault-view.ts` holds the rules and has no React in it.
- **Drag and drop**: a mouse drag or a long press picks up a tile. Dropping it on a store or an equipped slot makes one `moves.start` call, the same as the popup's buttons, and nothing is sent when the move isn't possible. A drop counts only between the store headings and the end of the board, and at least 24 px from where the item was lifted. If a sync changes the item, the drag ends. The foot of the page says why a drop was refused. The buttons stay the way to do it by keyboard.
- **Tile summary**: resting on a tile, or reaching it by keyboard, shows its perks or stats. A bar fills against the maximum Bungie reports. A missing reading shows a dash, and the sum then says how many stats it covers. The popup and gear list follow the same rule. Weapon stats show the game’s own icon where there is one, and only their name elsewhere. The summary repeats what the popup says, so touch and screen readers do without it.
- **Item popup**: opens beside a tile in the inventory, or beside a slot or tray item in the planner, on the side with more room, and as a sheet below 1000 px. It switches between the two while open and keeps the perks being tried. It lists only the perks on that copy, one column per socket. It can preview a perk, add the item to the build, tag, compare, list infusion material and open the full page. Bungie has no infusion action.
- **In-game moves**: lock, vault, equip and pull in the popup, off unless the server reports `itemActions: "ready"`. See [In-game moves](#in-game-moves).
- **Planner tray and Vault Clean**: grouped filters (one group is "or", separate groups are "and"), set filters, and the matching perk shown on each result.
- **Database**: a list on the left and the item under the pointer or keyboard focus on the right. Opening it grows the art into the item page. Below 1000 px only the list shows. `database-data.ts` makes every request. It fetches the whole index once and searches it in the browser. Until the index arrives, or if it can't, pages come from the server 40 items at a time. Every match is listed on one page unless the user picks a page size, and only the rows near the view are drawn. Below 1000 px the search box and the Filters button stay at the top of the page, and Filters opens every filter over the list.
- **Item detail**: perks in one column per slot, all standing on one line and never wrapping, then masterwork, mods and other sockets, with the art and stats beside them. In the Database an Enhanced switch swaps the whole roll for the enhanced perks that `canPreviewEnhanced` admits, and back. The roll and its link hold the hash of every perk in use, and a link with an enhanced perk opens with the switch on. The page says that such a roll is theoretical. Weapon stats show Bungie's icon where the game data has one. A card past the last column explains a perk, or above it where there is no room. It never takes the mouse. Gold rings the installed or default perk and ice fills a preview.
- **A/B**: stats aligned by hash and sockets by purpose, with an option to show differences only. Raid, artifice and unknown sockets stay unmatched unless their plug category is the same. The footer names the copy its buttons change.
- **Tags**: a tile, slot or gear row has room for one tag. `tagOrder` in `vault-view.ts` picks it, with the star (Peak) always first, and the tag groups and sort follow it too. A dot beside the icon says that there are more. `TagMark` in `marks.tsx` draws both.
- **Slot and element**: Kinetic and Energy name a weapon slot. The icon beside the Power is the damage type, which is named on its own.
- **Armor targets**: a target and a rank for each stat, one required Exotic, planned abilities and the armor searched. Escape closes an open list first (`useEscape` in `parts.tsx`) and the dialog after that. A look at the abilities keeps the unsaved edits, and fragment suggestions use them. Coming back restores the scroll position, the open sections and focus on the abilities button.
- **Optimizer results**: equipped, draft and result side by side, with set gains and losses, every draft mod the result changes or drops, and any pin it cannot keep.
- **Abilities**: a band under the Guardian with the three most useful pieces of advice, and a full screen with Subclass, Artifact, Advice and Stats tabs. Details sit beside the board on desktop and in a sheet below 940 px. See [Ability planning screens](#ability-planning-screens).
- **Saved builds**: a preview with the exact gear, totals, unmet targets, where each piece is and what would change. It names the subclass behind the totals and says when definitions or the subclass changed since saving. "Export all" writes the library as compact JSON, and the import limit fits any library a browser can store. "Import" reads that file, a single exported build or a recovery file.
- **Vault Clean**: protection and advice are separate, every reason is listed, and copies of one item sit together.

## Pixel backgrounds

`horizon.tsx` runs the scene behind the planner and the theme picker.

- `pixel-looks/` has one file for each theme with everything about how it looks: its palette, its shader, its motes and the plainer scene for browsers without WebGL. `pixel-scenes.ts` lists the themes, their names and their groups. IDs never change, because saved choices and links use them. That is why Neomuna is `city-lights` and Mars is `red-sands`. The Traveler's portal is shared by two themes and lives in `portal.ts`.
- Black and Dark blue are one CSS color each, listed as `flat` in `pixel-scenes.ts`. They have no canvas, no frames and nothing for the pointer to break. Noise is an ordinary scene.
- `pixel-shaders.ts` holds the helpers that the scenes share, the finishing step, the motes and the flying chunks. A scene mixes free colors. The finishing step snaps them to the palette with ordered dithering. Lengths are in scene units of about five screen pixels, so a scene keeps its size at any block size. Nothing sways the whole picture. Movement belongs to the scene.
- `pixel-gl.ts` owns the one context. The background shows its canvas, and the pictures in the picker are drawn once each and copied. It is dropped a few seconds after the last user leaves, so switching Guardian keeps it. A new theme arrives block by block in about 0.3 seconds.
- `pixel-shatter.ts` breaks the picture into square chunks. The pointer throws them out of place, they hang for a moment, and then they fly home and snap in. A click or a tap breaks a larger area and a drag tears a trail. Chunks never pull on each other, so the picture cannot ripple. Only loose chunks are moved and drawn. While some are loose, the scene is drawn off screen at its calm pace and the chunks move over it at the quicker one.
- Blocks are 2 to 3 pixels on a desktop and 2 on a phone, always whole screen pixels. `pixel-quality.ts` watches how long the card needs per frame. A slow card first loses the 60 fps pace of a lively scene, then density, then the calm 30 fps pace. Frames measured while the page itself was busy do not count. Quality climbs back after a long easy stretch, and each failed climb doubles the wait, so it cannot flicker. A paused scene always has the smallest blocks. Without a graphics card the browser copies each frame back on the main thread, and that is nearly all of the cost, so software drawing starts with larger blocks at 15 fps.
- `pixel-field.ts` is the plainer painter used while the first shaders are prepared, when WebGL2 is missing or when the context is lost. It breaks apart in the same way. The `scene` in each look should follow the shader's colors and shapes.
- Interactive is a switch in the theme picker, stored as `d2bp:interactive` and on by default. Off means that the pointer has no effect at all, including the slight slide of the view. It is separate from Pause. A paused picture still breaks, without its clock moving, and asks for frames only until it is whole again. With reduced motion it starts off whatever was saved, and turning it on there holds until the system preference changes.
- The scene runs at 30 frames a second, and up to 60 while it is being broken. It holds still behind an open dialog, in a hidden tab, when paused and with reduced motion. While paused, only flying chunks move. A still scene keeps its full detail.
- Dimming behind titles and gear happens after the palette. Check text contrast again after changing it.

## Champion types

`champion-frames.json` maps weapon frames to the Champion each one stuns. It comes from the public manifest, where each frame's sandbox perk names it, and records the manifest version. The payload has no such field yet. A frame missing from the list shows no mark.

## In-game moves

`moves.ts` holds the rules, following the [server contract](item-actions-server.md).

- One move runs at a time. Its steps go one by one, at least 100 ms apart, and each waits for Bungie to confirm the last. Any failure stops the rest. Nothing is sent twice or rolled back.
- A button that can't work stays reachable and says why. When a needed stop is full, nothing is sent.
- Tiles never move ahead of Bungie. After the last step the inventory is read once, later if Bungie asked for a wait. The move is finished only when a snapshot with a newer `mintedAt` for the same account shows the item where it should be. Otherwise other moves stay blocked until **Check again** finds it or the user picks **Carry on**.
- A lost answer counts as unknown, not as failed.
- An inventory older than the one on screen is ignored, except for `itemActions`, which comes from our own server.
- A wait Bungie asks for, on a move or on the inventory, holds back every read and move until it passes.
- Two Guardians of one class are told apart by Power. Lock and Vault go through the item’s Guardian, or the one picked on the page.
- The popup reports progress. Once it is closed, a bar at the foot of the page does, after any dialog in front of it closes. Leaving the page while a step is being sent asks first.

## Draft safety

`draft-changes.ts` and `build-check.ts` hold these rules as plain functions with tests.

- A selected item missing from the latest inventory keeps its reference in the draft. Saving is off until it returns or is replaced, because a saved build needs the item's name and hash to find it again.
- Applying an optimizer result replaces only armor. Weapon choices stay, as do planned mods already in game on armor the result keeps, and pins the result cannot keep are removed after the dialog says so. Undo restores the whole draft.
- A saved build opens with its whole plan. Gear that is late, missing or changed keeps its slot, says why, and stays out of totals, set bonuses and searches. Saving waits until it is resolved.
- Each stat needs a verified adjustment from `armorBaseline` and readings for the pieces in that column from `armorProjection`. Mark estimates with `~`, explain the gap and withhold target verdicts. The search can replace an unpinned piece that lacks a required reading. A missing stat alone does not block saving. See the [planner contracts](planner-engine.md#character-adjustments-during-a-sync).
- Optimizer results are dropped when a sync would change the search behind them.
- A planned mod that is now inserted in game stops counting as a change. `reconcileBuild` checks the visible, enabled socket and its exact plug. The active draft contains outstanding choices. The editor keeps the full plan, so an installed mod or perk remains in the saved build and counts again if removed in game.
- Item detail stores only the sockets the user touched and lays them over the current plan, so a sync behind it cannot drop or bring back a choice.
- With a saved build open, "Saved" compares the whole plan, including mods already in game. With none open, only differences from the equipped gear count as unsaved.
- Saving is also off while the draft holds two Exotic weapons or two Exotic armor pieces.
- An import never changes a saved build by default. Builds already saved are recognized by their plan, and a different version is skipped unless the user keeps both or replaces it. `reviewBuilds` in `library-file.ts` offers only what the library accepts, because it refuses a whole write over one bad build.
- Replacing a saved build detaches any open draft of it, so Update build cannot undo the import.
- When the browser's storage is full, the write is refused, the library stays as it was and saving stays on.
- The whole unsaved draft is kept on the device, one copy per account and Guardian (`draft-copies.ts`, `draft-record.ts`), in the shape of a saved build. It comes back after a reload or a switch to that Guardian, with a note that offers Reset, and its gear is checked like the gear of a saved build. The build it edits stays open only while the library still has it unchanged. If other Guardians have such a draft, the note names them and offers to switch.
- Only an edit by the player changes that copy. A visit, a sync or a restore never writes. The copy goes when nothing is unsaved: after saving, a reset, undoing every edit or opening a saved build. Opening one asks first.
- Because a sync never writes, a build that was equipped in game keeps its copy until the next edit. While it is worn, the planner says "Equipped gear" and shows no note. If other gear is worn later, it is an unsaved build again.
- Deleting the open saved build, or replacing it with an import, turns its draft into an unsaved one, so it is kept too. When another tab does that, this tab only detaches its draft and keeps it from the next edit on.
- If another tab changed the copy, or an old one can't be read, the player chooses which build to keep. That choice is one write, so the stored build survives when it fails, and a newer edit from another tab is asked about again instead of being written over. A tab without edits of its own neither warns nor writes. A tab with edits is also told when another tab removed the copy.
- Abilities kept by an earlier version join the draft when it opens. Their old copy is removed after the next edit is stored.
- Reset closes the saved build and Undo opens it again, unless it was changed or deleted elsewhere.
- A draft or saved build with an empty weapon or armor slot is called incomplete. It never reads as matching your equipped gear.
- A preview says "Ready" only when every piece is found and usable and nothing around the build changed. `eligible` in `src/lib/planner/model.ts` decides what is usable.

## Ability planning screens

The rules come from the engine in [ability planning](ability-planning.md). `ability-view.ts` turns its results into words, and nothing in the interface repeats a rule.

- `abilities.tsx` and the catalog load as one separate chunk after the page. If the download fails, the band asks for a page reload, because the bundler keeps a failed chunk. "What's missing" still opens the stat evidence.
- The draft holds the plan, and saving the build saves it. The setups of other subclasses a player looked at stay in memory until the plan is reset.
- With no edit, the plan follows the equipped subclass through each sync. After the first edit it stays as planned.
- Every socket is marked Equipped, Planned, Default or Fixed in text. Default means that Bungie did not report the equipped plug.
- Every choice shows its effect before it is applied: slots, stats, fragment points, links gained or lost and new problems. Undo covers each step, and typing a point total counts as one.
- An aspect with fewer points never removes fragments. The overflow is explained and each fragment can be removed.
- Planned totals are the draft totals plus `adjustmentDelta`, once. A stat without a verified baseline shows a dash, and fragment suggestions wait for all six.
- The artifact is labelled as game data and a simulation. The player enters the point total. Locking a tier or lowering the total keeps the picks and explains the shortfall.
- Advice lists mismatches, then links that work, then suggestions. Champion counters are called potential and count only the artifact.
- Only the draft's gear reaches the engine, never the whole inventory.
- A perk is only called unrelated to the build after the engine has checked it. With a locked tier, no points or no budget, the screen says that it wasn't checked.
- With gear data from another game version than the catalog, the screen names the catalog snapshot instead of blaming the equipped setup.
- On a wide screen, choosing a slot with the keyboard moves to its choices and Escape returns to the slot.
