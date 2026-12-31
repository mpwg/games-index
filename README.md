<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Game shelf

The entry page for [games.gehri.xyz](https://games.gehri.xyz/). The page uses local game icons, embedded CSS and no client scripts. The worker selects German or English from the query parameter `lang` or the browser's preferred languages. Each game keeps its own service worker, asset URLs and storage.

## Verify and bundle

The project uses Bun 1.5.0 and no external packages. Run from this directory.

```sh
bun test
bun build worker.mjs --target=browser --format=esm --loader .html:text --outfile /tmp/games-index.mjs
```

Deploy the resulting ES module as `games-index` through the Cloudflare Workers API. Keep the existing Busbande custom domain in place. The shelf handles `/` and `/index.html`, and redirects exact game names to their canonical paths while preserving the query. Remaining requests fall through to the origin.

| Route | Destination |
| --- | --- |
| `games.gehri.xyz/mauzdoku/*` | Dedicated `mauzdoku` Worker |
| `games.gehri.xyz/busbande/*` | No route script, passes through to Busbande on its custom domain |
| `games.gehri.xyz/*` | `games-index` |

When adding a game, first verify its own scoped Worker and HTTPS assets. Add its exact path in `router.mjs`, a card in `index.html` and coverage in both test files. Verify both languages, both forms of the link and existing game paths after publication. If the shelf has to be withdrawn, remove only its catch-all route. Do not remove the custom domain or the game routes.

## License

The shelf source is licensed under [AGPL-3.0-or-later](LICENSE). Game icons load directly from the [Busbande](https://github.com/mpwg/busbande) and [MauzDoku](https://github.com/mpwg/mauzdoku) projects.
