# Vercel Setup Notes

This repo is now a Next.js App Router app intended to run directly on Vercel.

## Branches

- `main` is production.
- `dev` is the integration/preview branch.
- Vercel should use `main` as the production branch.
- Pushes to `dev` should create preview deployments.
- Pull requests should also create preview deployments.

## Project Settings

Import the existing GitHub repository:

```text
dallen2021/destiny2-build-planner
```

Use the **Next.js** framework preset, not Express.
The repo also includes `vercel.json` with `framework: "nextjs"` so Git
deployments do not fall back to the previous Express entrypoint behavior.

Recommended settings:

```text
Install Command: npm install
Build Command: npm run build
Output Directory: .next
Node.js Version: 22.x
Production Branch: main
```

Vercel can usually infer these once the preset is Next.js.

## Environment isolation

Use distinct confidential Bungie applications for dev and production. Each
registration needs the matching callback and read access to the profile,
inventory and vault. Put `BUNGIE_API_KEY`, `BUNGIE_CLIENT_ID`,
`BUNGIE_CLIENT_SECRET` and an independent random `SESSION_SECRET` of at least
32 characters in the corresponding server environment. Scope preview secrets
to the trusted dev branch. Leave `ENABLE_GAME_ACTIONS` unset or false.

| Branch | APP_URL | OAUTH_REDIRECT_URI and Bungie registration |
| --- | --- | --- |
| dev | https://dev.d2buildplanner.com | https://dev.d2buildplanner.com/api/auth/callback |
| main | https://d2buildplanner.com | https://d2buildplanner.com/api/auth/callback |

The login and callback handlers require an exact configured origin or callback
on these stable domains. Where both values are set they must agree. Random
preview hosts run the sample. The www login route moves to the apex before
creating a challenge. Local registration must use the same port and host as
the browser and be accepted by Bungie. Redeploy after environment changes.

## Verification and incident response

1. Compare each branch deployment, Vercel scope and client ID with the Bungie
   portal. Confirm the final return host in a fresh browser. The initial
   authorization redirect alone cannot establish where Bungie returns.
2. Verify that login creates a host-only HttpOnly, SameSite=Lax state cookie,
   Secure on HTTPS. Check its presence on return within ten minutes and its
   removal on completion. Test two tabs, refusal, expiry and a missing cookie.
   Never log full URLs, state, codes, tokens, profile payloads or cookies.
3. Check profile selection, refresh before access expiry and sign-out. Refreshes
   are coalesced per running process. Multiple serverless instances can still
   race. Check simultaneous renewals on dev before release.
4. Run `npm test`, `npm run lint`, `npm run build`. Check desktop and phone
   flows on the stable dev domain. Compare equipped stats, active sets, energy
   and negative adjustments against consenting players’ in-game screens.
5. Record the last good deployment and test a preview rollback before merging.
   If validation fails, keep production on the last verified deployment.

An observed apex login followed by a dev callback and a state error needs
investigation. Compare the actual registered URL, cookie lifetime, redirects,
branch-scoped settings and tab behavior. Preserve state validation and
host-only cookies.

## Runtime budget

Use Linux Node 22.13+ or 24. The inventory function opens the versioned English
SQLite database in temporary storage and checks the version on refresh. Each
warm function reuses its handle. A failed update can use a stale index with a
visible warning. Budget for the compressed archive, roughly 343 MiB extracted
in the tested release, and temporary memory for decompression and profile joins.
Monitor cold-start duration, memory, response bytes and Bungie throttling.
The gear viewer uses a separate mobile gear database, WASM and public CDN
assets. Keep it optional and measure egress before expanding access.
