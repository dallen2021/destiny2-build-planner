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
and save action. Frame the Guardian against a space backdrop, with a class
emblem and a warm metal palette. On touch devices keep rotation separate
from scrolling.

Resolve one body index set per model, honor appearance overrides and decode
single-pass skin data for static upper-body poses. Keep the authored pose
available. Reuse the renderer for poses, zoom and swaps. An unavailable model
must leave every gear slot and planning control usable. Validate all three
sample classes, body variants and an offline renderer. Keep preview and
production credentials separate.

### Rendering and motion

The background is drawn live on a small canvas and scaled up into pixel
blocks. Each painted scene has its own file in `pixel-looks/`. Black and Dark
blue are flat colors without a canvas.
`horizon.tsx` sizes it to the screen and connects the mouse. Moving the mouse
breaks the picture into chunks that scatter, then drift back and snap in. A
click bursts a larger area and a drag tears a trail. Buttons, gear and panels
keep their own clicks and drags. Dragging the Guardian only turns it. Dragging
the space beside it turns it and tears the picture.

Every scene animates by default. Pause holds the current frame and saves the
motion preference. The Interactive switch in the theme picker turns the mouse
effects off or on, whether or not the scene is playing. A reduced motion setting
starts with both off. Scenes brighten around the Guardian and stay dim behind
text, so check text contrast after changing a scene's colors.

A shared link like `/?theme=starfall` shows the scene without changing a
saved choice. Only selecting a tile writes the background preference.

The three sample posters are transparent captures of the default model,
without scenery or interface layers. Recapture them if the sample gear changes.
Only show a poster when every equipped sample piece matches. A live profile
with missing assets gets a status and retry action. The viewer never substitutes
a sample Guardian for an account.

Gear requests use `format=rig1` to opt into joint data. The model uses measured
joint pivots and static skin weights. Some armor may intersect a cloak or glove.
Only the upper body is posed. Lighting, shader effects and cloth are approximate.
For Luminous Void, Bungie's mobile asset supplies a star wisp texture and
dye colors. The viewer approximates its motion with two flowing samples
in armor UVs. Only a resolved wisp layer with a decoded pattern animates.
The gold finish, other materials and areas outside the dye mask stay still.
Pause and reduced motion also freeze the material. Hiding the tab or scrolling
the model out of view stops the animation. Static gear still draws on demand.
Keep the unmodified pose available for inspection. Test against actual player
sets before production rollout.
