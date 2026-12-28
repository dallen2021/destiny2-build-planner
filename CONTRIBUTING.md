# Contributing

Bug reports, ideas and pull requests are welcome.

## Before you start

- For a small fix, open a pull request.
- For a new feature or a large change, open an issue first so we can agree on
  the approach.
- Report security problems privately. See [SECURITY.md](SECURITY.md).

## Set up

Work starts from `dev`, not `main`. When you fork, clear **Copy the main branch
only** so your fork includes `dev`. Then clone your fork and create a branch:

```bash
git switch dev
git switch -c my-change
```

Follow [Local Setup](README.md#local-setup) from there. The sample Guardians
work without a Bungie account or any keys.

## Pull requests

1. Keep each pull request to one change. Add or update tests for behavior you
   change.
2. Run the checks:

   ```bash
   npm test
   npm run lint
   npm run build
   ```

3. Open the pull request against `dev`, not `main`. Say what changed and how
   you tested it. Include screenshots for visual changes.

Game data changes often. Say where a value comes from, such as the Bungie API,
the manifest or official patch notes.

## Keep private data out

This repository is public, including its issues and pull requests. Never post:

- API keys, client secrets, tokens, cookies or `.env.local`
- Your Bungie account details, or an inventory response from your account
- Exported build backups, which contain item instance IDs

Use made-up IDs in tests.

## Safety

On `dev`, moving, equipping and locking real items is off by default. Don't turn on
`ENABLE_GAME_ACTIONS` in a pull request, and mock Bungie in tests.

## License

By contributing, you agree that your contribution is licensed under the
[MIT license](LICENSE). Only submit work you have the right to share.
[NOTICE.md](NOTICE.md) lists what the license doesn't cover.

[AGENTS.md](AGENTS.md) holds the maintainers' instructions for their AI coding
agents. You don't need to follow its coordination steps.
