# Guardian workbench

Build the first release on dev. Preserve the renderer as an on-demand preview.
A single workbench opens with a labeled sample or the active account. Put the
draft, pinned armor, six point targets and set count together. Compare each
candidate with the current draft and compare plans with equipped gear.
Inventory, saved builds and advisory Vault Clean use the same instance IDs.

Use observed ItemStats with a fixed character adjustment inferred from equipped
totals. Treat differences as estimates. Only vary evidenced stat or tuning
sockets with a known energy budget. Run bounded whole-set search off the UI
thread. Report whether search completed, and distinguish near misses.

Use a separate, exact HTTPS callback for each registered client. Keep state
host-only and per attempt. Keep all item writes server-disabled for this release.
Run tests, lint, build and desktop/mobile smoke checks on dev before considering
production. Require independent verification of the registered callbacks and
equipped totals on consenting accounts for a production release.

Rules and contracts
- https://www.bungie.net/7/en/News/Article/destiny_update_9_0_0_1
- https://www.bungie.net/7/en/News/Article/destiny_update_9_7_0
- https://www.bungie.net/7/en/News/Article/destiny_update_9_7_0_1
- https://github.com/Bungie-net/api/wiki/OAuth-Documentation
- https://bungie-net.github.io/multi/schema_Destiny-DestinyComponentType.html

## Guardian-first revision

The planning canvas opens directly on the draft's 3D armor, framed by the
equipment and its consequences. Preserve every inventory, optimizer, comparison
and save action. Use a quiet pixel landscape, a class emblem and
a warm metal palette. On touch devices keep rotation separate from scrolling.

Resolve one body index set per model, honor appearance overrides and decode
single-pass skin data for static upper-body poses. Keep the authored pose
available. Reuse the renderer for poses, zoom and swaps. An unavailable model
must leave every gear slot and planning control usable. Validate all three
sample classes, body variants and an offline renderer. Keep preview and
production credentials separate.

### Rendering and motion

Run `npm run render:horizon` to draw eight lossless 512 × 224 pixel scenes.
The seeded drawing routines in `scripts/landscapes` generate four original
landscapes and four scenes inspired by Destiny 2 destinations. For example,
`/?theme=europa` frames the Guardian between a pyramid and Jupiter.
The stage keeps the Guardian and controls at their native resolution. Keep
the center quiet and the important landmarks within the phone crop. The
Themes menu previews each scene and remembers the choice in this browser.
A shared `?theme=` link can preview a scene without changing the saved choice.
Use still backgrounds by default, with optional subtle starlight.

The three sample posters are transparent captures of the default model,
without scenery or interface layers. Recapture them if the sample gear changes.
Only show a poster when every equipped sample piece matches. A live profile
with missing assets gets a status and retry action. The viewer never substitutes
a sample Guardian for an account.

Gear requests use `format=rig1` to opt into joint data. The model uses measured
joint pivots and static skin weights. Some armor may intersect a cloak or glove.
Only the upper body is posed. Lighting, shader effects and cloth are approximate.
Keep the unmodified pose available for inspection. Test against actual player
sets before production rollout.
