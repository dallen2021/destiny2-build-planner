# Destiny 2 Build Planner

Fresh Vercel-native rebuild of the original Destiny 2 Build Planner. The active
app is now a Next.js App Router project with tested Bungie API helpers, encrypted
HTTP-only session cookies, and a read-only build planner.

## Current Stack

- Next.js 16 App Router
- React 19
- TypeScript
- Vitest
- ESLint flat config
- Native `fetch` against Bungie's Platform API
- Encrypted session cookie via `jose`

The old Express/static runtime was removed from the deploy surface. Git history
still contains it if we need to salvage domain behavior later.

## Branches

- `main` is production.
- `dev` is the Vercel preview/integration branch.
- Larger rebuild milestones should land on `dev` first, then merge to `main`
  after verification.

## Local Setup

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

On macOS or Linux, use `cp .env.example .env.local` for the second command.

Use Node 22.13+ or Node 24 for native SQLite. The sample needs no account or
environment values. Bungie item icons and the experimental 3D view use the
network. The local example below is for a separate development registration.

```text
BUNGIE_API_KEY=
BUNGIE_CLIENT_ID=
BUNGIE_CLIENT_SECRET=
OAUTH_REDIRECT_URI=http://localhost:3000/api/auth/callback
SESSION_SECRET=use-a-long-random-value-at-least-32-characters
APP_URL=http://localhost:3000
```

Register the same callback URL in the Bungie application portal.

## Commands

```powershell
npm run test
npm run lint
npm run build
npm run docs:bungie-api
```

## Planner

- Open a sample Hunter, Warlock or Titan or connect a Bungie account.
- Switch between Planner, Inventory, Saved builds and Vault Clean. Inspect copies,
  compare weapons and perks, tag items and try alternate armor.
- Set integer targets, require sets, pin armor and optionally change supported
  stat and tuning mods. Compare a specific copy against a search without it.
  Results identify incomplete searches and shortfalls. Close to cancel.
- Save builds in this browser, reopen or copy them, and export a backup.
  Exports include instance IDs. Treat backups as private.
- Rotate the draft Guardian by dragging or using the left and right arrow keys.
  Preview a shader, change the pose or zoom in to inspect the armor. These
  changes stay in the viewer. They do not affect equipped gear or saved builds.
- The background is a live pixel scene. Move the mouse to push it and drag to
  stretch it. Tap an open area on a phone. Starfall is the default. Use the
  pause button beside zoom to freeze it. A saved pause or reduced motion setting
  disables autoplay.
- Open Themes beside the Guardian selector to try another scene. Hover or
  focus a tile to preview it, then select it to save your preference.
  Share the resulting link to show the same scene on another device.

See [MVP scope](docs/planner-mvp.md) and [Vercel setup](docs/vercel-setup.md).
The sample names, equipment slots, icon paths and set definitions come from
the public English manifest identified in `src/lib/planner/sample-manifest.json`.
The player, item rolls, weapon alternatives, gear tiers and mod availability are
illustrative. The live planner loads the current index and resolves each instance
separately. Recheck estimated stats against in-game equipment before use.

## Release checks

Run the full suite and smoke test the dev domain, including sign-in, an expired
attempt, a refresh, a pinned Exotic with a required set, recovery of a saved
build and logout. Verify the live account baseline for each class before
promoting. Keep live mutations disabled until action confirmation, recovery
and fresh-state checks are implemented.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as
described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) for the code and documentation. The project's logo and Bungie's
artwork, game data and API reference are not covered.
See [NOTICE.md](NOTICE.md). This independent fan project is not affiliated with
Bungie.
