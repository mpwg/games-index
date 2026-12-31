<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Game shelf

[games.gehri.xyz](https://games.gehri.xyz/) renders a bilingual shelf from a Workers KV catalog. The Worker selects German or English using `?lang=de`, `?lang=en` or the browser’s language preferences. It uses local game icons, embedded CSS and no client scripts. Each game keeps its own Worker, asset URLs, service worker and storage.

## Publishing a game

The Browser Games skill registers the game after its authorized release passes the public HTTPS and gameplay checks. A failed check leaves the catalog unchanged. A deployment outside this workflow needs the same registration step. Adding or updating a game does not require a change to this repository or a deployment of the shelf.

1. Choose a stable lowercase slug with up to 63 letters, digits and single hyphens between words. Deploy the game under `/<slug>/` with its own scoped route. Use a local manifest with a `name` and a local icon. Add short translated descriptions in the optional `games` object, for example `"games": {"de": "Sammle Blüten.", "en": "Pick flowers."}`.
2. After verifying the release, run the following command using the artifact directory containing the deployed `index.html`.

```sh
bun scripts/register-game.mjs --slug "$SLUG" --dist "$GAME_DIST"
```

3. The command compares the public HTML, manifest and icon with the local files, then prints a self-contained JavaScript function for Cloudflare MCP. The skill passes this output as `code` to Cloudflare's `execute` tool in the deployment account. Running the local command alone makes no writes. The function needs permission to list KV namespaces and read and write the catalog. It updates only `game:<slug>` and returns the confirmed record.
4. Check the game card and icon in both languages and follow the link. Verify `/<slug>?from=shelf` redirects to `/<slug>/?from=shelf`. Allow for KV propagation and a 60-second edge cache. If a write is uncertain, read the key before retrying. After a verified rollback, repeat registration with the restored artifact.

The helper accepts `--de` and `--en` for games without translated manifest text. It preserves existing custom copy and cover art when omitted from a subsequent release. New games use the standard description in its own language and a localized fallback if needed. The default artwork accommodates any game. Reserve `--import-live` for a one-time migration of a previously verified game with no local artifact.

The skill includes copies of `scripts/register-game.mjs`, `scripts/inspect-game.mjs` and `scripts/catalog.mjs` so releases can run entirely from a game repository. Keep these copies synchronized when changing the registration protocol.

## Shelf maintenance

Use Bun 1.5.0. There are no package dependencies.

```sh
bun test
bun build worker.mjs --target=browser --format=esm --loader .html:text \
  --banner '// SPDX-License-Identifier: AGPL-3.0-or-later' --outfile /tmp/games-index.mjs
```

Deploy the ES module as `games-index` through the Cloudflare Workers API with a `CATALOG` KV binding to `games-index-catalog`. Keep the existing game routes and custom domain. The catch-all `games.gehri.xyz/*` handles `/`, `/index.html` and exact game names. More specific game routes take priority. Other paths pass through to the origin.

Each KV key contains the SHA-256 digest of the published HTML. The key’s metadata stores `title`, `de`, `en`, a same-game `icon` path and an optional `theme` within 1024 bytes. The Worker reads paginated metadata and sorts by title. The last successful snapshot can cover a temporary KV outage for up to 24 hours if still cached. Without a usable snapshot, the shelf returns HTTP 503 with `Retry-After`. The public Worker has no catalog write endpoint.

## License

The shelf source is licensed under [AGPL-3.0-or-later](LICENSE). Game icons are served by their respective games.
