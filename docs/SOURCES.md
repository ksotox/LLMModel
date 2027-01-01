# Sources, websites and APIs

This page lists every outside service, dataset, library and reference the app uses or was built from.
Everything the app calls at run time is **free**. Only PokemonPriceTracker needs a key, and the eBay API needs eBay's approval. The app scrapes no websites.

## Called by the app at run time

| Service | Base URL (env override) | Used for | Code | Key? |
| --- | --- | --- | --- | --- |
| **TCGdex** REST API v2 | `https://api.tcgdex.net/v2/en` (`TCGDEX_URL`) | Main card database: sets, cards, name search, rarity, TCGplayer/Cardmarket prices, TCGplayer product id, and each card's printings (`variants_detailed`: normal / reverse / holo, pattern foils, stamps) for the variant suggestion; full set lists for the set-completion checklists; rarity counts per set for pull chances (`/rarities`, then `/cards?set=eq:<id>&rarity=eq:<name>` per rarity, cached a week; used when TCGdex lists the whole set) | `server/tcg.js`, `server/catalog.js` | No |
| **TCGdex** (Japanese) | `https://api.tcgdex.net/v2/ja` (`TCGDEX_JA_URL`) | Japanese cards: sets (the printed code is the set id, e.g. `SV2a`), Japanese names, printings, Cardmarket prices | `server/tcg.js` (`lang: 'ja'`), `server/catalog.js` | No |
| **TCGdex assets** | `https://assets.tcgdex.net/en/<series>/<set>/<number>/high.png` | Official card images (a local copy is saved) | `server/tcg.js` | No |
| **Pokémon TCG dataset** (GitHub, PokemonTCG/pokemon-tcg-data) | `https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master` (`PTCG_DATA_URL`) | Second card source and images when TCGdex has no match; rarity counts and checklist rarities for sets TCGdex doesn't list in full (it gets no new sets after its API closes on 2027-03-01) | `server/ptcgData.js` | No |
| **pokemontcg.io image CDN** (`images.pokemontcg.io`) | URLs come from the dataset above | Card images for cards found in the dataset | `server/ptcgData.js` | No |
| **tcgcsv.com** | `https://tcgcsv.com/tcgplayer/3` (`TCGCSV_URL`) | Backup TCGplayer prices and product pictures (category 3 = Pokémon): `/groups`, `/<groupId>/products`, `/<groupId>/prices`. Sets are found by their TCGplayer group id, listed in `server/setCodes.js` and taken from TCGdex's data files. | `server/prices.js` | No |
| **TCGplayer image CDN** | `https://tcgplayer-cdn.tcgplayer.com/product/<id>_in_1000x1000.jpg` (then `_400w`, `_200w`) | Official picture of a card when TCGdex and the dataset have none, e.g. Mega Evolution promos (MEP) | `server/prices.js`, `server/catalog.js` | No |
| **PokemonPriceTracker (pictures)** | same API, `GET /cards?search=<name>` | Last resort for a card no other source has a picture for: its picture links and TCGplayer product id (→ TCGplayer image). One search per card, inside the daily credit budget | `server/priceTrackerService.js` (`pictureUrls`) | `POKEMONPRICETRACKER_API_KEY` |
| **Scrydex / pokemontcg.io image hosts** | `https://images.scrydex.com/pokemon/<set>-<n>/large`, `https://images.pokemontcg.io/<set>/<n>_hires.png` | Last-resort picture, at the address the dataset would use for a card it doesn't list yet (e.g. `mep-59`) | `server/catalog.js` | No |
| **Frankfurter** (ECB exchange rates) | `https://api.frankfurter.dev/v1` (`FX_URL`) | Converts Cardmarket euro prices to US dollars (`/latest?base=EUR&symbols=USD`, cached 12 h; `EUR_USD_RATE` fallback when offline) | `server/fx.js` | No |
| **eBay Marketplace Insights API** (`v1_beta`) | `https://api.ebay.com` | Sold listings from the last 90 days. OAuth client credentials, scope `buy.marketplace.insights`, `item_sales/search` in category 183454 (CCG Individual Cards) | `server/ebay.js` | `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET`; eBay must approve the app |
| **eBay.com "Sold items" search** | `https://www.ebay.com/sch/i.html?…&LH_Sold=1&LH_Complete=1` | Opened in the user's own browser. The user copies the results and pastes them into the app; the app never fetches eBay pages itself. | `server/ebay.js`, `public/js/ebay.js` | No |
| **PokemonPriceTracker** API v2 | `https://www.pokemonpricetracker.com/api/v2` (`POKEMONPRICETRACKER_URL`) | `GET /cards` with history and eBay data: eBay sales by grade, recent price history, population. Free tier: 100 credits a day. | `server/priceTracker.js`, `server/priceTrackerService.js` | `POKEMONPRICETRACKER_API_KEY` |

### Where prices come from, in order
All prices are shown in US dollars.
1. TCGplayer market price (USD) from TCGdex, using the price for the card's variant (e.g. reverse holo).
2. TCGplayer price (USD) from tcgcsv.com.
3. Cardmarket trend price (EUR) from TCGdex, converted to USD with the day's ECB rate (Frankfurter).
4. Optional: PokemonPriceTracker market price and eBay graded averages, saved into the local price history.

### Pull-rate data
Per-pack rates for Double Rare and higher come from **TCGplayer's published pack-opening studies**:
Scarlet & Violet base set (8,000+ packs), Scarlet & Violet—151, Temporal Forces (8,000+ packs) and
Phantasmal Flames (5,000+ packs). Other Scarlet & Violet and Mega Evolution sets use the average for their era. The
numbers and their attribution are in `server/pullRates.js`, and each card shows its source in the UI.

### PokéBattles 3D models

| Service | Address (env override) | Used for | Code | Key? |
| --- | --- | --- | --- | --- |
| **Pokémon 3D API** model list (github.com/Pokemon-3D-api, code MIT) | `https://raw.githubusercontent.com/Pokemon-3D-api/api-server/main/server/json/MergedOpt.json` (`MODELS3D_INDEX_URL`) | National Pokédex number → forms (regular, shiny, mega, gmax, regional…) and model files. Cached 1 day, with a copy in `data/models3d/index.json` for offline use | `server/models3d.js` | No |
| **Pokémon 3D API** models | `https://raw.githubusercontent.com/Pokemon-3D-api/assets/main/models/opt/<form>/<id>.glb` (only under `MODELS3D_ASSET_PREFIX`) | `.glb` models (Draco + WebP), downloaded on first view, checked, cached in `data/models3d/` | `server/models3d.js` | No |
| **Nostalgia64 · Pokémon Champions** models (backup) | Sitemap `https://www.nostalgia64.com/sitemap.xml`, pages `https://www.nostalgia64.com/assets/pokemon-champions/models/<name>/` (`MODELS3D_BACKUP_URL`; empty = off), files `https://cdn.nostalgia64.xyz/assets/pokemon-champions/models/<Name>.glb` (only under `MODELS3D_BACKUP_FILES`) | Used only when the Pokémon 3D API lists a model but answers 404 (mostly #850+; that list is remembered a week in `data/models3d/missing.json`). The page's game id must name the same Pokédex number. Rigged, animated `.glb` (7–11 MB), checked like the others, kept in `data/models3d/backup/`. Covers about 310 Pokémon (+ shiny, female, Mega); in Dec 2026 it had 9 of the API's 56 missing regular models | `server/models3d.js` | No |

The models are © Nintendo / Creatures / GAME FREAK, shared by the Pokémon 3D API as a non-commercial fan project (and, for the backup, by Nostalgia64, a fan catalogue whose terms allow free download for educational purposes and say this isn't a reuse licence). The app downloads them for personal viewing and never stores them in this repository. Models no source has are made for this app in Blender from code (`tools/blender/`, Spidops so far, a fan re-creation of the Pokémon's look) and ship in `public/assets/models3d/`. The site `pokemon-3d-api.oneapp.dev` is that project's own viewer; the app uses the data behind it directly. The gallery's **3D Pop-out** draws the same models once into pictures kept in `data/popout/` (never in this repository). Its four prepared scene images (`public/popout-art/scenes/`) were cropped by the owner from their own design mockup, which is built from official card art; they are in this public repository at the owner's choice. The "pops out of the card" intro was inspired by [TomBastable/Pokemon-Card-ARKit](https://github.com/TomBastable/Pokemon-Card-ARKit) (no code taken). The three stadiums (Night, Floating, League) and the weather (sun, rain, sandstorm, snow) follow the fan game [xjoje6/PokeBrawl](https://github.com/xjoje6/PokeBrawl) (code MIT; its Cobblemon models, particles and sounds are CC BY-NC / MPL and are **not** used): the layout and ideas were read from its Godot scripts and rebuilt in three.js in this app's style (`public/js/battle/stadiums.js`, `weatherFx.js`), with no code, model, texture or sound taken. The **real-time battle mode** (`realtime.js`) follows PokeBrawl's ideas the same way (free movement, energy, cooldowns, a dodge with invulnerable frames, stun that shortens through a combo, a computer rival that sees with a delay, ring-outs, a closing field), written from scratch for card data. The **Sanctuary** uses no outside assets or code: the trainer figure is our own, the radial wheel and trainer chooser were supplied by the owner, and its movement is written from general game-movement ideas (not from the Unreal Engine or Palworld material the owner linked for reference). [Noniv/abyssal-garden](https://github.com/Noniv/abyssal-garden) (MIT, © 2026 Maksymilian Dendura) is the source of the smooth-look, dynamic-resolution and crash-safe-start ideas (`sanctuary/look.js`, `battle/perf.js`), re-implemented for three.js. The mirror water (`planarMirror` in `public/js/battle/postfx.js`) follows the reflection maths of three.js's own `Reflector` (MIT, three.js authors); the occlusion and bloom passes are our own. **Trainer models**: three come with the app at the owner's choice (`public/assets/trainers/`, credits in its `manifest.json`), each CC-BY-4.0 on Sketchfab: Ash by [Landon101415](https://sketchfab.com/Landon101415) ([model](https://sketchfab.com/3d-models/ash--ketchup----pokemon-ea89868112cf45d99f3906dc3287c55e)), Iris and May by [ijackprovostjr](https://sketchfab.com/ijackprovostjr) ([Iris](https://sketchfab.com/3d-models/nintendo-pokemon-iris-787115b74e87476aa9c6be3a16a8b0be), [May](https://sketchfab.com/3d-models/pokemon-trainer-may-e24245ba96914ff8a08acbf68f8f18d0)); the characters are Nintendo / Game Freak / The Pokémon Company's. Models anyone adds stay in their data folder (`data/trainers/`), never in this repository; the credit a model carries is shown in the trainer chooser. The battle movement effects (`moveFx.js`) are our own; nothing from the Deadlock GameTracking repository (Valve's datamined game files) is used. The Sanctuary's **stylized nature** on High and Standard (`public/assets/sanctuary-nature/nature.glb`: trees, pines, bushes, grass clumps, flowers, ferns, mushrooms, rocks and path stones, and their baked far views in `far/`) is from Quaternius' [Stylized Nature MegaKit](https://quaternius.com) (Standard edition, CC0 1.0), supplied by the owner; `manifest.json` there lists the models. The autumn-orange and lilac trees are our recolours of its leafy trees' leaves (`scripts/build-sanctuary-nature.mjs`). The **HD scenery** on High and Standard (`public/assets/realism/`: two skies, grass, forest soil, rock, cliff, sand, snow, pine-bark and weathered-plank textures, and a mossy rock set) is from [Poly Haven](https://polyhaven.com), CC0 1.0; `manifest.json` there lists every asset's page. The Reef (`public/js/reef/reef.js`) follows its scene; its manta ray and fish shapes and its ambient sound graph (`public/js/ambience.js`) are ported from it, with its MIT notice in those files. Battle data (attacks, abilities, weakness, resistance, Pokédex number) comes from TCGdex and the Pokémon TCG dataset, already listed above. The **card dioramas** in `assets/card-effects/` (27 WebP copies) were supplied by the owner. They were made outside the app with an image model, from their own card pictures, and are in this public repository at the owner's choice. They are decorative interpretations, not official card reproductions. Dioramas for new cards are drawn on the owner's device from the card's official picture (`public/js/dioramaMaker.js`), with no outside service.

### Pokémon sizes and builds

| Source | Address (env override) | Used for | Code | Key? |
| --- | --- | --- | --- | --- |
| **PokéAPI** data files (github.com/PokeAPI/pokeapi, code BSD-3-Clause) | `https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv` (`POKEAPI_CSV_URL`) | Each Pokémon's Pokédex height and weight, body shape, types and Levitate, and its forms' (Mega, Gigantamax, regional), so models are drawn to scale and move as they should. Read only by `scripts/species-build.mjs`, which writes `server/speciesData.json` (in the repository); the app never fetches it | `server/species.js`, `public/js/creature/` | No |

### Optional: experimental pre-grading (local Python service)

| Component | Version / address | Used for | Code |
| --- | --- | --- | --- |
| **Viridian** by Dylan Roberts, MIT license | `https://github.com/dylan7077/viridian`, **pinned commit `f22ec116a727dc3d0976e304eb28ad83c89d681b`** (2026-07-03) | Card detection, centering, corner/edge/surface screening, overlays (`src.grading`, `src.backgrade`, `src.refgrade`; no card index, no ONNX model) | downloaded by `scripts/grading-setup.ps1` / `.sh` into `third_party/viridian` (not committed; its `LICENSE` stays with it) |
| FastAPI, Uvicorn, python-multipart, NumPy, OpenCV (headless), Pillow, requests, python-dotenv | ranges in `services/grading/requirements.txt` (tested: FastAPI 0.162, Uvicorn 0.54, NumPy 2.5, OpenCV 4.14, Pillow 12.3) | The adapter service on `127.0.0.1:8765` | `services/grading/app.py` |
| My Pokédex Viridian Pre-Grading Integration Kit v0.1 | supplied by the owner (2026-11-01) | Starting point for `server/grading/`, `services/grading/`, `public/js/grading.js`, `public/css/grading.css`, the scripts and tests (adapted, see HISTORY phase 16) | — |

The service gets the user's two photos and the card's locally cached official picture from this app's server only, and nothing is sent elsewhere.

### Used by the desktop launcher (`desktop/launcher.mjs`)

| Service | Address | Used for |
| --- | --- | --- |
| GitHub (git) | `https://github.com/ksotox/LLMModel.git/info/refs?service=git-upload-pack` | The newest commit on `main` (no API rate limit) |
| GitHub REST API | `https://api.github.com/repos/ksotox/LLMModel/commits/<sha>` | That commit's message for the update banner (optional; 60 requests/hour without signing in) |
| GitHub downloads | `https://codeload.github.com/ksotox/LLMModel/zip/<sha>` | The code of that commit |
| npm registry | `https://registry.npmjs.org` (via `npm ci`) | The app's packages, when `package-lock.json` changed |
| Microsoft Edge / Google Chrome | already on the PC | The app window (`--app` mode) |
| Electron 45.8.3 (MIT) | npm, and its program from `https://github.com/electron/electron/releases` | The Windows game's window (`apps/windows`) |
| electron-builder 26.18.0, electron-updater 6.8.11 (MIT) | npm; NSIS from electron-builder's own GitHub releases | Builds the game's installer; looks for new versions |
| GitHub releases | `https://github.com/ksotox/LLMModel/releases` | The game's installer and its updates (asked when the installed game starts, then every 4 hours; only the version and the download) |
| Windows C# compiler | `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe` | Builds `Pokedex.exe` from `desktop/Pokedex.cs` during setup |

### Used by the free cloud server setup (`scripts/cloud-setup.sh`, `scripts/cloud-move.ps1`)

| Service | Address | Used for |
| --- | --- | --- |
| Oracle Cloud Always Free (suggested) | [oracle.com/cloud/free](https://www.oracle.com/cloud/free/) | A free always-on Ubuntu machine (any Ubuntu/Debian machine works) |
| NodeSource | `https://deb.nodesource.com/setup_22.x` | Node.js 22 for Ubuntu/Debian, when it isn't installed yet |
| Tailscale | `https://tailscale.com/install.sh`, [docs](https://tailscale.com/kb/1312/serve) | Private network between your devices; `tailscale serve` gives the app an HTTPS address with its own certificate; Tailscale SSH lets `cloud-move.ps1` copy the collection without keys; `tailscale funnel` ([docs](https://tailscale.com/kb/1223/funnel)) makes that address public (`POKEDEX_PUBLIC=1`) |
| Cloudflare Tunnel (cloudflared) | `https://pkg.cloudflare.com/cloudflared` (apt), [docs](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) | The owner's own public website: `cloud-setup.sh` with `CLOUDFLARE_TUNNEL_TOKEN` runs `cloudflared service install`; the tunnel's public hostname points at `localhost:3000`, so the server opens no ports and Cloudflare provides HTTPS |
| GitHub raw files | `https://raw.githubusercontent.com/ksotox/LLMModel/main/...` | The setup scripts and `desktop/launcher.mjs` (then updated like the desktop app) |

## Libraries (npm)

| Package | Version | Used for |
| --- | --- | --- |
| [express](https://expressjs.com/) | ^5.1 | HTTP server and routes |
| [multer](https://github.com/expressjs/multer) | ^2.0 | Photo uploads (multipart) |
| [@techstark/opencv-js](https://github.com/TechStark/opencv-js) (OpenCV.js) | 4.12.0 | Finding cards in photos, edge snapping, perspective straightening (in the browser) |
| [tesseract.js](https://tesseract.projectnaptha.com/) | 7.0.0 | OCR of the card name, set code and number (in the browser) |
| [@tesseract.js-data/eng](https://github.com/naptha/tessdata) | 1.0.0 | English OCR model, served by the app |
| [@tesseract.js-data/jpn](https://github.com/naptha/tessdata) | 1.0.0 | Japanese OCR model (~2 MB), loaded only when a Japanese card is read |
| [heic2any](https://github.com/alexcorvi/heic2any) | 0.0.4 | Converts iPhone HEIC photos to JPEG in the browser (loaded only when one is uploaded) |
| [three](https://threejs.org/) | 0.180.0 | PokéBattles 3D stage: glTF + Draco loaders, orbit controls, `RoomEnvironment` (3D Pop-out pictures) and `mergeVertices`/`mergeGeometries` from its addons; the sky, water and grass are custom shaders (served from node_modules at `/vendor/three`, with an import map) |
| [@jsquash/webp](https://github.com/jamsinclair/jSquash) (Apache-2.0) | 2.0.0 | Reads the WebP pictures in a model, to give the Unity game PNG (`server/glbPictures.js`) |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) | 1.0.1 (dev only) | Simpler far-away shapes for the Unity game's plants and trees (`scripts/unity-nature.mjs`) |
| Unity: URP 17.7.0, [glTFast](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@latest) 6.22.0, Draco 5.6.0, Input System 1.20.2, Newtonsoft Json 3.2.2 | `unity/Anthropomorphic/Packages/manifest.json` | The Unity game; Unity downloads them when the project is opened |
| `node:sqlite` | built into Node ≥ 22.5 | The collection database |
| `node:crypto` (scrypt) | built in | Profile passwords and session tokens |
| [onnxruntime-web](https://onnxruntime.ai/) (MIT) | 1.30.0 | Runs the optional free AI models in the browser (WebAssembly, or WebGPU where available); served from node_modules at `/vendor/ort`. The model files themselves are listed in `server/aiModels.js` and downloaded once into `data/ai-models` |
| [Playwright](https://playwright.dev/) | 1.63.0 (dev only) | Browser e2e test and scan benchmark; a devDependency, so the desktop app's `npm ci --omit=dev` doesn't install it |

OpenCV.js, Tesseract.js, heic2any, onnxruntime-web and the OCR models are served by the app itself from `node_modules` (`/vendor/*`), so no CDN is involved.

## Documentation and references used while building

- **Deadlock movement reference.** [SteamTracking schema listings](https://github.com/SteamTracking/GameTracking-Deadlock) and [documented movement](https://deadlock.wiki/Movement) informed dodge-jump timing cues, air dash and mantling. The game code, motion and effects in the app were written for its own controllers and models.
- **TCGdex:** docs at [tcgdex.dev](https://tcgdex.dev) ([card reference](https://tcgdex.dev/reference/card), [filtering, sorting and pagination](https://tcgdex.dev/rest/filtering-sorting-pagination)). Its server code at [github.com/tcgdex/cards-database](https://github.com/tcgdex/cards-database) was used to confirm:
  - the set and card endpoint fields, and the query parser and filter (`server/src/libs/QueryEngine/parsers.ts`: a plain value means "contains", `eq:` an exact match; `/cards?set=` matches the set's id or name);
  - the TCGplayer (via tcgcsv) and Cardmarket price providers;
  - the set data files for Paldea Evolved, Obsidian Flames, the Mega Evolution sets, Black Bolt and White Flare (set codes and card counts).
- **Pokémon TCG dataset:** [github.com/PokemonTCG/pokemon-tcg-data](https://github.com/PokemonTCG/pokemon-tcg-data) (`sets/en.json`, `cards/en/<set>.json`). Real files for a few sets are in `tests/fixtures/ptcg`. The pokemontcg.io API itself was not used, because its future was unclear after the move to Scrydex ([scrydex.com/faq](https://scrydex.com/faq)).
- **tcgcsv.com:** [tcgcsv.com](https://tcgcsv.com/), a daily dump of TCGplayer's catalogue and prices.
- **eBay:** [developer.ebay.com](https://developer.ebay.com/), Marketplace Insights API (limited release). Background on the 2025 shutdown of `findCompletedItems`:
  - [dev.to/trawl, eBay sold listings API in 2026](https://dev.to/trawl/ebay-sold-listings-api-in-2026-findcompleteditems-is-gone-heres-what-still-works-2407)
  - [soldcomps.io, Marketplace Insights access](https://www.soldcomps.io/blog/ebay-marketplace-insights-api-access)
- **PokemonPriceTracker:** [pokemonpricetracker.com/api-docs](https://www.pokemonpricetracker.com/api-docs). Its examples show differing response layouts, so `normalizeCard` reads several of them.
- **Pull rates:** TCGplayer pack-opening studies, found through web searches for each set.
- **Reference photos:** the owner's own card photos in `docs/reference/` (Voltorb, Punk Helmet and Linoone group photo; Voltorb reverse-holo close-up; Froakie promo). They are used by the upload feature design and the tests.

## Not used, on purpose
- **Scraping** eBay, TCGplayer or any other site. It is against their terms and breaks easily.
- **Paid APIs.** Every source above has a free route.
- **Cloud OCR or vision services.** Photos never leave the user's browser.
