# Destiny 3D Rendering Boundary

Dev preview status

Primary sources:

- `docs/bungie-api-reference.md`
- `docs/bungie-openapi-2.json`
- Official Bungie API docs snapshot source: https://bungie-net.github.io/

## What Bungie Provides

Bungie exposes `CharacterRenderData` and `ItemRenderData` components. These are
not finished model files or a ready avatar endpoint. They are rendering inputs:
equipped item hashes, dyes, art region choices, and related instance render
data.

The API reference describes character render data as the minimum information
needed for 3D rendering, and says it must be combined with additional 3D assets
and rendering data from Bungie's servers. It also points to Bungie's legacy
`spasm` bundle as an example of how Bungie uses that data.

## Current scope

The main planner uses illustrative class art, slot icons and the draft’s live
numbers. The optional viewer lazy-loads Three.js and resolves draft item or
ornament hashes via the mobile gear database. The server fetches Bungie TGXM
geometry and texture containers and the client assembles a rotatable view.
When present, active shader plugs and CharacterRenderData dye hashes guide
the material selection. A curated shader override affects the preview only.

This is a static approximate model. Body variants, clipping, cloth, lighting,
some textures and dye mapping require further validation. Incomplete assets
or unavailable WebGL leave the planner usable. Test actual character types,
ornaments and shaders on desktop and mobile before promoting the viewer.
