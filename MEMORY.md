# Project memory — handoff notes for the next agent

> **Read this first**: the short, current state, so any agent can pick up the work.
> **At most 150 lines and 10 KB** (`tests/memory.test.js`). Keep it *current*: replace lines, don't append.
> Finished work goes to one line in [`docs/HISTORY.md`](docs/HISTORY.md); sources and APIs live in
> [`docs/SOURCES.md`](docs/SOURCES.md), user docs in [`README.md`](README.md): link, don't copy.

## What this is
A personal Pokédex: a local web app for cataloguing your own Pokémon TCG cards and the packs, tins
and bundles they came from. It reads cards from photos, shows the official image, and adds rarity,
pull chance, market price, eBay sold prices and a daily price history. The owner (GitHub `ksotox`)
runs it on Windows with PowerShell and is not a developer. Give them copy-paste steps.

## Run / test
- Node **≥ 22.5** (uses built-in `node:sqlite`). `npm install`, `npm start` → http://localhost:3000.
- `npm test` (node:test), `npm run test:e2e` (Playwright; `SCREENSHOTS=1` refreshes screenshots: restore the
  unrelated ones after), `npm run bench:scan`, `bench:3d`. All use local mocks; CI runs them on PRs.
- **Desktop app (Windows):** `desktop/install.ps1` builds `Pokedex.exe` (csc.exe) into `%LOCALAPPDATA%\Pokedex`; it runs
  `launcher.mjs` (self-updating): newest commit via `.git/info/refs`, codeload zip, swap `LLMModel-main` (keeps
  `.previous`, moves `data/`, rolls back if it won't start), IPC (`/api/desktop`), Edge `--app` window.
- **Cloud (PC off):** `scripts/cloud-setup.sh` (systemd `pokedex` = `launcher.mjs --server`: updates, nightly
  backups; `HOST=127.0.0.1` + `TRUST_PROXY=loopback` behind `tailscale serve`). Desktop `remoteUrl` opens it;
  Public: Funnel `POKEDEX_PUBLIC=1` or `CLOUDFLARE_TUNNEL_TOKEN`.
- `npm run check:live`: checks every real source. Data: `DATA_DIR` (default `./data`): back it up.

## Architecture (where to look)
- `server/app.js`: Express 5 routes; `createApp({dataDir, catalog, ebay, priceTracker, requireLogin})` (tests pass
  `requireLogin: false` → a built-in local user). `server/auth.js`: scrypt passwords, HttpOnly session cookie
  (sha256 in `sessions`), 5 fails/10 min throttle. First profile = owner (claims old `user_id IS NULL` rows,
  manages profiles). Public: `/api/meta`, `/api/desktop`, `/api/auth/*`.
- `server/db.js`: schema + `MIGRATIONS` (via `migrations.js`; 2 = printing columns). **One row per physical copy**
  (condition, grade, price paid, storage, status, deleted_at = trash, purged after 30 days); copies group by
  `keyOf()` = tcg_id (or name|set|number) + variant. `server/sets.js`: set checklists.
- `server/catalog.js`: combines sources. TCGdex (`tcg.js`) first, then the PokemonTCG dataset
  (`ptcgData.js`, ids prefixed `ptcg:`), with prices from `prices.js` (TCGdex → tcgcsv backup).
- `identify.js` + `setCodes.js`: OCR readings → card. `pullRates.js`: pull chance. `ebay.js` + `soldStats.js`: sold
  prices/trends. `priceTracker.js` + `priceTrackerService.js` (credit budget) + `scheduler.js` (hourly snapshots).
- `public/js/`: vanilla ES modules, no build step, hash routing. `views.js` (collection: Compact/Detailed/Table,
  density, filters + presets, select + bulk bar, trash; card page with copies), `add.js` (read statuses,
  progress, retry incl. 180°, duplicate Yes/No), `sets.js`, `account.js` (sign-in, profile, theme),
  `vision.js` → `vision/` (card finder: strategies, snap, sleeves, quality; in `workers/vision.worker.js`),
  `ocr.js` (Tesseract.js), `foilAsync.js` (foil maths in a Worker), `ebay.js`, `history.js`.
  OpenCV, Tesseract and heic2any are served from node_modules at `/vendor/*`, not a CDN.
- Tests: `tests/*.test.js`, mocks in `tests/helpers/mock-sources.js`, real dataset fixtures in
  `tests/fixtures/ptcg`, e2e in `tests/e2e/run.js` using the photos in `docs/reference/`.

## Decisions that must hold
- **Free sources only.** No scraping of eBay or other sites (against their terms). eBay sold data
  comes from the official Insights API (needs eBay approval) or from the user copying and pasting
  eBay's own sold search.
- **Photos stay in the browser** for detection and OCR; the server gets cropped cards and text. Owner-approved
  exception: Profile → Scanner tests saves a photo to `data/scan-bench/` on Save (`server/scanLabels.js`).
- **Never overwrite what the user typed** with automatic readings. Auto-match only when the name agrees.
- **Pull chance and prices are estimates.** Say so in the UI.
- **Prices in USD only** (owner): TCGplayer via TCGdex → tcgcsv → Cardmarket EUR converted (`server/fx.js`).
  Images: TCGdex → dataset → TCGplayer via tcgcsv (`fallbackImages`).
- **Unlinked cards are linked automatically** by `refreshCardMarket` (Update prices, opening a card,
  hourly job) via `identifyCard`, only at `confidence === 'high'`. A linked card missing its image is retried too.
- **PokemonPriceTracker budget:** ≤ `POKEMONPRICETRACKER_DAILY_CREDITS` (100) a day; about 3 credits
  per card. 24h cache, a 30% reserve kept back from background use, 1-day backoff after errors. Don't
  add calls that bypass `PriceTrackerService`.
- Trend colours: green up, red down, yellow within ±2% (`#16a34a`/`#dc2626`/`#eab308`).

## Gotchas
- OpenCV.js 4.12 module is a *thenable*: wrap it as `{cv}` before resolving, or `await` hangs.
  Free every `cv.Mat` after use (an earlier `approx.rows` use-after-free crashed).
- tcgcsv.com answered **401** to the owner's PC: the client sends `USER_AGENT` (`server/prices.js`). Promo pictures:
  guessed dataset URLs, then (with a key) PokemonPriceTracker's (`tracker.pictureUrls`, budget-checked).
- Updater data safety (keep): backup to `<app>.backups/` before each swap; a failed `data/` move undoes it; a `data/`
  left in `.previous` goes to `<app>.rescued-data-*`.
- Cross-site mutating `/api` requests are refused (Origin/Sec-Fetch-Site check, `server/app.js`).
- `node:sqlite` is experimental: scripts pass `--disable-warning=ExperimentalWarning`.
- PRs target `main` (CodeRabbit skips PRs to other branches).

## Current state (2026-12-11)
- `main` has PRs #1–#61. **Plan: `docs/ROADMAP.md`** (reading 93%; planned: D map v2, E map editor).
- **Real sizes**: `server/species.js` + `speciesData.json` (PokéAPI); `js/creature/body.js` (pure) + `life.js` (`autoRig`).
- Not verified live: eBay Insights API, PokemonPriceTracker (owner's key).

## Open items / ideas
- Japanese cards: `TcgClient({ lang: 'ja' })`, ids `ja:SV2a-100`; no pull chance or dataset/tcgcsv/PPT backups.
- **Scan deck** (`#/scan`, `scan/`): hash, review, `scan_token`; HTTPS `POKEDEX_TLS_*`. Live: ~1024 px frames (`live.js`),
  zoom, `?debug`. Touching cards: `vision/split.js`. Code reader (`scan/codes.js`) → `codes`: ≥2 agreeing reads, never
  'high' alone. 30C = TCGdex `30th` + `30th-c` (Classic: original numbers, by name). Close-ups: review only.
  Bulk: typed list `codeLookup.js`; set mode `scan/setMode.js` (`setHint` never 'high' alone; picture alone:
  a hint); quick pass first; OCR pool.
- Variant suggestion (`printings.js`, `foil.js`): never auto-applied unless certain.
- Set rarities: English only; a missing one costs a price lookup.
- **PokéBattles** (`js/battle/`): `engine` and `realtime` are pure. Real-time has dodge jumps, air dashes, cast
  cues and Fire rushes. `scene`, `world`, `stadiums`, `weatherFx`, `arenas` and `surface` render the game.
  `models3d.js`: GLBs ≤ 20 MB, `data/models3d/<form>/<n>.glb`; 404s: Nostalgia64 (`backup/`), then ours
  (`tools/blender`, `assets/models3d`). Profile: models, card ZIP, all-in-one ZIP (`collectionExport.js`, `exportPopout.js`).
- **Sanctuary** (`#/sanctuary`, `js/sanctuary/`): meadow (`buildWorld` `sanctuary`); `player.js`, `zoo.js` pure; `sanctuaryUI.js`;
  Nature (Quaternius CC0, recoloured groves): `natureLayout.js` (pure), `nature.js`.
  `habitats.js`; `look.js`; `skiLift.js`+`paraglider.js` (brake `HANDLES`); ride flyers (`stepFlyer`, power dive); sky drop
  (`stepSkydive`); hands: `rigDriver` IK (`reachArm`); `creature/armSwing.js`. ⚙ `game/settings.js` (pure) +
  `settingsMenu.js` (`pokedex.gameSettings`): keys (`actionFor`/`held`), mouse look (lock on 1st key/click; drag opt.),
  `world.setOptions`, FPS·CPU·GPU readout (`createGpuTimer`). e2e uses drag look before clicks.
- `battle/perf.js`: dynamic res. (Auto only; ≥5%, ≤1 change/4 s), crash-safe start; drops `postfx.js` first. `warmUp`,
  `precompile` (hidden too), `shaderChecks` (off for players), `shaderGuard.js` (Apple: no High passes). `hdScenery.js` (once). Nature: `meshHeight`, refill budget, 64 m culled blocks; grass `viewCone`; phones 512 px textures. Walk 290 m; `seat.js`; Land key; `paths.js` + `meadowHills`. `moveFx.js`. **Reef** (`reef/reef.js`, after Abyssal Garden, MIT): Sanctuary
  `#/sanctuary/reef` (`reefSanctuary.js`, `stepSwimmer`), battle arena `reef`, caustics; `ambience.js` sound.
- **3D Pop-out** (gallery): `pokemon-popout.js` (owner's package, 4 prepared scenes) + `popoutRender.js` (model
  drawn once per form/id, data/popout). A copy's **diorama** wins: `server/cardDioramas.js` (27 in `assets/card-effects`,
  matched by id + name/card id; new cards: free in-browser `dioramaMaker.js`). No paid image API (owner's choice).
- **Pre-grading (experimental):** `server/grading/` (`card_grading_reports`, photos in `data/uploads/grading/`)
  → optional Python `services/grading/app.py` (127.0.0.1:8765, MIT Viridian, `scripts/grading-setup.*`). Label every
  result "Experimental CV estimate — not professional grading."; no probabilities, accuracy claims or "worth grading"
  advice. Back centering needs `third_party/viridian/data/refs/card_back.jpg` (not shipped).
- Pull rates: SV and Mega only.
- Forgotten password: no reset (delete `users`/`sessions` rows).

## Conventions
- Plain, friendly UI text. The README is written for a non-developer.
- Match the surrounding code style: ES modules, small pure helpers, comments explain *why*.
- Add or extend tests with every change. Update the e2e and screenshots when the UI changes.
- After a change: update this file (replace, don't append), add a line to `docs/HISTORY.md`, and
  update `docs/SOURCES.md` if a source or API changed.
