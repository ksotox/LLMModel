# Project history

A full record of how the app was built: what was asked, what was delivered, problems hit and how
they were fixed. Newest phase last. Sources and APIs are listed in [`SOURCES.md`](SOURCES.md), and the
current state for the next agent is in [`../MEMORY.md`](../MEMORY.md).

All work was done by Claude Code (cloud sessions) for the repo owner, on branch
`claude/pokemon-collection-catalog-aw6vsc`, merged into `main` through pull requests.

## Timeline

| Date (UTC) | Commit / PR | Summary |
| --- | --- | --- |
| 2026-10-25 | `63ab63b` | First version of the Pokédex collection catalog |
| 2026-10-26 | `6c8e929`, `9c38441` | Empty "Initial commit" on `main` merged into the branch so a PR could be opened |
| 2026-10-28 | PR #2 merged (`0febd2c`) | First version lands in `main` |
| 2026-10-29 | `3fee330` | Second card source, rarity, pull chance, prices, card search |
| 2026-10-30 | PR #3 merged (`f07b06f`) | Above lands in `main` |
| 2026-10-30 | `0fc3f7f` | Read cards from photos automatically; clean card cut-outs |
| 2026-10-30 | `fee9e5d` | eBay sold prices per card: average, trend chart, listings |
| 2026-10-30 | `01aa259` | Local daily price history; PokemonPriceTracker graded eBay sales |
| 2026-10-30 | PR #4 merged | Above, plus `MEMORY.md`, this history and `SOURCES.md` |
| 2026-10-30 | PR #5 merged | One-click Windows launcher with desktop icon; API key kept in the user environment |
| 2026-10-30 | PR #6 merged | Link unmatched cards automatically (missing official images); cleaner card tiles |
| 2026-10-30 | PR #7 merged | Promo pictures from TCGplayer; all prices in US dollars |
| 2026-10-30 | PR #8 merged | tcgcsv 401: app User-Agent, promo pictures via PokemonPriceTracker; desktop app that updates itself |
| 2026-11-01 | PR #9 merged | User guide, code review; fixes: updater data safety, credit drain, cross-site requests; bugs B1–B6; variant suggestion (printings, foil in photo, tilt scan) |
| 2026-11-02 | PR #10 | Japanese cards: recognised, found and pictured from TCGdex's Japanese database; card-detection fix |

## Phase 1: the catalog (PR #2)

**Asked:** a personal Pokédex covering:
- uploading one or many card photos;
- optionally uploading photos of the pack, tin, kit or bundle the cards came from;
- recording the date added;
- keeping the data between sessions;
- searching across all cards or by pack;
- showing the user's photo next to the official PNG when one exists.

The owner supplied reference photos: Voltorb, Punk Helmet and Linoone in one shot, plus a Voltorb reverse-holo close-up.

**Built:**
- Node 22 + Express 5 + `node:sqlite`, with a no-build vanilla JS frontend.
- Multi-card photos are split automatically, and a crop editor lets the user draw, move, resize, split evenly or use the whole photo.
- Pack, tin and bundle records, each with photos.
- TCGdex lookup by set code and number or by name, with a local copy of the official image.
- Search with filters by pack and set.
- 16 API tests and a Playwright walkthrough using the reference photos.

**Problems:**
- The first push failed with a 403 because the Claude GitHub App had no access to the repo, so the project was sent as a zip until the owner reconnected GitHub.
- `main` held an unrelated empty "Initial commit". It was merged into the branch so a PR could be opened.
- The repo's default branch was the `claude/...` branch, so the CodeRabbit bot skipped PRs. The owner was told how to switch it to `main`.

**Support:**
- "How do I run this": install Node LTS, download, `npm install`, `npm start`.
- On Windows, `npm` failed with `ENOENT … package.json` because PowerShell was in the user folder rather than the app folder. The fix was step-by-step PowerShell commands that download and unzip `main` and `cd` into `LLMModel-main`.
- "Test TCGdex": the sandbox blocks TCGdex, so the app's assumptions were checked against TCGdex's own server code on GitHub instead. The owner was given three lookup URLs to try locally.

## Phase 2: second source, rarity, pull chance, price, search (PR #3)

**Asked:**
- use another website when TCGdex lacks a card or image;
- search any card;
- show rarity, % chance of pulling and a resale price estimate.

**Built:**
- **Second source:** the PokemonTCG GitHub dataset, ids prefixed `ptcg:`. It works when TCGdex is down, and it was verified against the real dataset.
- **Rarity badges** using the symbols printed on cards.
- **Pull chance:** per-pack rate ÷ number of cards of that rarity in the set, using TCGplayer study rates for the Scarlet & Violet and Mega Evolution eras.
- **Prices:** TCGplayer (via TCGdex), then Cardmarket, then tcgcsv.com, matched to the card's variant.
- Collection total value, sort by value or rarity, an **Update prices** button, and a **Search** page with one-click add.
- `npm run check:live` lets the owner test the real sources.
- 37 tests.

**Notes:**
- pokemontcg.io's own API was avoided because its future is uncertain after the move to Scrydex.
- Promo and special sets get no pull estimate.

## Phase 3: automatic reading and clean cut-outs (PR #4, commit 1)

**Asked:**
- fill in the card info by reading the card, with no typing;
- crop the background out cleanly without cutting into the card.

**Built:**
- **Cut-outs (OpenCV.js in the browser):**
  - card outlines are found by brightness and by edges, with a dark frame added so cards touching the photo edge are still found;
  - each side is snapped outwards onto the card's real edge;
  - a perspective warp straightens the card to an upright 63:88 picture with transparent rounded corners;
  - the crop editor uses 4 draggable corners.
- **Reading:**
  - Tesseract.js reads the name strip and the bottom-left set code and number;
  - `POST /api/identify` votes across the readings, fixes misreads ("0667193" → 066/193, "0BF" → OBF, a dropped leading zero on promos) and requires the name to agree before matching automatically.
- Results on the reference photos: Voltorb PAL 066/193, Punk Helmet PFL 092/094, Linoone OBF 168/197, and the Froakie promo MEP 060.

**Problems fixed:**
- OpenCV.js is a thenable module, so `await` hung until it was wrapped as `{cv}`.
- A use-after-free on `approx.rows` crashed the page.
- A misread number matched Heracross; the name-agreement check fixed it.
- The bright Linoone card lost a strip at the bottom until edge snapping was added.
- The e2e test had a navigation race, fixed with heading waits.

## Phase 4: eBay sold prices (PR #4, commit 2)

**Asked:** for each card, show:
- the average eBay sold price;
- a trend graph that is green going up, red going down and yellow flat;
- the sold listings, with title, price, date, condition or grade, and URL.

The owner chose "find a free way".

**Built:**
- Average, median, range and count, filterable to all, raw or graded sales.
- Weekly or monthly trend chart. Each segment is coloured by its change (±2% band). The overall trend comes from a regression slope, so one outlier can't flip it.
- A listings table, with a button to remove listings that aren't the card.
- **Data, free and allowed:**
  1. eBay's official Marketplace Insights API, which needs eBay's approval;
  2. copy and paste from eBay's own "Sold items" search, opened in the user's browser and read from page structure or plain text.

  Only listings for the exact card are kept (name, number and set total must match; lots are skipped).
- 67 tests.

**Notes:**
- eBay's open `findCompletedItems` API was shut down in 2025, scraping breaks eBay's terms, and sold searches now require signing in. That is why these two routes were chosen.
- The trend direction and % change originally disagreed. Both now come from the same regression.

## Phase 5: price history and PokemonPriceTracker (PR #4, commit 3)

**Asked, in the owner's own plan:**
1. a PokemonPriceTracker free-tier client (100 calls a day; eBay graded sales and 3-day history);
2. local price history in SQLite;
3. API endpoints for the price history and eBay data;
4. smart caching to stay within 100 a day.

**Built:**
- **`price_history` table:** one row per card, source, label and day. It is saved on add, re-link, open and refresh, and by an hourly scheduler that re-prices any card not checked that day.
- **`PriceTrackerClient`:** a tolerant parser covering several documented layouts. It reads graded sales, individual sales, history and population.
- **`PriceTrackerService`:**
  - 24h cache per card;
  - the TCGplayer id comes from TCGdex; otherwise one search is made once and remembered, and the result must match the card's number, set total and set name;
  - a per-day credit ledger in `api_usage`, which also uses the remaining credits the API reports;
  - a 30% reserve kept back from background use;
  - a 1-day backoff after errors;
  - concurrent requests for the same card share one call.
- **Endpoints:**
  - `GET /api/cards/:id/price-history`
  - `GET /api/pricetracker/status`
  - `GET /api/cards/:id/pricetracker`
  - `POST /api/cards/:id/pricetracker/refresh`
- **UI:** a "Price history & graded sales" section with a daily chart, a series picker, a graded-sales table, population, credits used, and an "Update now" button.
- 81 tests.

**Problems fixed:**
- A search matched a wrong-set card by number alone.
- The background count included failed lookups.
- Cards were re-priced every hour because the snapshot check used the source's price date. A `market_checked_at` column fixed it.
- The UI loaded history in parallel with the refresh and missed new points.
- The chart axis repeated "$0.24" for cheap cards; it now shows more decimals when needed.

**Not verified live:** the sandbox can't reach PokemonPriceTracker or eBay. Population data probably needs a paid plan.

## Phase 6: handoff documentation (PR #4)

**Asked:**
- a memory file that doesn't grow too large and that another agent or model can pick up;
- full history documentation;
- a list of sources, websites and APIs;
- merge.

**Built:**
- **`MEMORY.md`:** current state only, capped at 150 lines and 10 KB by `tests/memory.test.js`.
- **`AGENTS.md` and `CLAUDE.md`:** pointers to `MEMORY.md`, so common agents load it automatically.
- **This file and `SOURCES.md`.**

## Phase 7: one-click start on Windows

**Asked:** start the server by clicking an icon, with the PokemonPriceTracker key already set.

**Built:**
- **`Start Pokedex.cmd`:**
  - checks that Node is installed;
  - runs `npm install` on first run;
  - starts the app with `--open`.
- **`--open`:** opens the default browser once the server is listening. If the port is already in use, it reopens the browser and exits.
- **A Poké Ball `public/pokedex.ico`.**
- **A README PowerShell snippet** that saves the key as a Windows user environment variable (it survives updates and stays out of the repo) and creates a desktop shortcut that starts minimised.

## Phase 8: missing official images and cleaner card tiles

**Asked:** why some cards had no official picture, and a cleaner, easier-to-read info block under each card.

**Cause:** those cards were saved with a name, set code and number (typed in, or added on the first version) but were never linked to an official card. **Update prices** could still find their rarity and price from the set code and number, but nothing ever fetched the image. Promo numbers had also been saved as `059/000`.

**Built:**
- `refreshCardMarket`, which runs on Update prices, on opening a card and in the hourly job, now links unlinked cards through `identifyCard`. It only links when the name, number and set agree (`confidence === 'high'`), then downloads the official image. Linked cards whose image is missing are retried.
- A total of `000` is treated as no total.
- The Update prices message says how many images were found.
- Card tiles:
  - names wrap to two lines instead of being cut off;
  - the set code is a small tag next to the number, in grey rather than red;
  - rarity and price share one row;
  - a footer shows "1 in N packs" and a short date;
  - the bottom rows line up across the grid;
  - cards not yet matched say so.
- The Search page uses the same layout.

## Phase 9: promo pictures and prices in dollars

**Asked:** find official pictures for the promo cards, even from another source, and show prices in US dollars instead of euros.

**Cause:**
- The Mega Evolution promos (MEP) have no picture on TCGdex, and the Pokémon TCG dataset has no MEP set at all.
- The promos showed € because TCGdex had only a Cardmarket price for them, and that euro price was used before the backup TCGplayer price was tried.

**Built:**
- **TCGplayer group ids for every known set,** read from TCGdex's data files (e.g. MEP 24451). tcgcsv.com finds the exact set by this id instead of by name.
- **Product lookup by number or name.** It matches "MEP 059"-style numbers by their digits, and listings that carry the number only in the name.
- **TCGplayer's product picture is the third image source,** for saved cards and for search results.
- **Price order is always USD:** TCGplayer via TCGdex, then tcgcsv, then Cardmarket converted with the day's ECB rate (`server/fx.js`, Frankfurter). There's a fixed fallback rate when offline, labelled "approximate".
- **Converted prices get their own history line** (`cardmarket-usd`).
- **The rarity badge no longer gets clipped** by the price on narrow tiles.

## Phase 10: tcgcsv.com answered 401

**Found:** the owner ran `npm run check:live`.
- Working: TCGdex, the dataset, images, TCGplayer prices via TCGdex, and the exchange rate (1 EUR = 1.113 USD).
- Failing: every tcgcsv.com request returned **401**, so promo pictures and the backup prices failed.

**Changed:**
- `TcgCsvClient` sends a descriptive `User-Agent` and `Accept: application/json`. The mock now rejects requests without it, so the tests prove it's sent.
- Promo pictures fall back to the dataset image hosts' usual addresses (Scrydex, pokemontcg.io), guessed from the TCGdex set id.
- `check:live` tests tcgcsv with and without the app's name and lists each promo picture address it tries.
- The owner shared BinderDex's picture address for Froakie, `assets.binderdex.com/collectr/pkmn/mega-evolution-promos/709974.jpg`.
  - `709974` is Froakie's TCGplayer product number, which confirms TCGplayer has the promo pictures. BinderDex itself isn't used, since it has no API.
  - When no source has a picture, the app now asks PokemonPriceTracker using the owner's key. It reads the picture links and TCGplayer product number from a search, then downloads TCGplayer's picture.
  - A test recreates the owner's situation (tcgcsv 401, no TCGdex or dataset picture) and checks the picture is saved.
  - `check:live` also downloads Froakie's TCGplayer picture by product number and tests the PokemonPriceTracker lookup.

## Phase 11: desktop app that updates itself

**Asked:** a real desktop application. Opening an exe should start the server, and every merged change should update the app by replacing the `LLMModel-main` folder with the latest code.

**Built (`desktop/`):**
- **`install.ps1`**, run once with `irm … | iex`:
  - builds `Pokedex.exe` from `Pokedex.cs` with Windows' own C# compiler, so there's no downloaded binary;
  - puts it, `launcher.mjs`, the icon and `config.json` in `%LOCALAPPDATA%\Pokedex`;
  - adds Desktop and Start menu shortcuts.
- **`Pokedex.exe`** runs the launcher with Node, without a console window, and shows a message box if it fails.
- **`launcher.mjs`:**
  - finds the newest commit through git's `info/refs`, because the API was rate-limited during testing;
  - downloads the zip and unpacks it with its own zip reader;
  - installs packages, or copies them when `package-lock.json` didn't change;
  - swaps the folders, moving `data/` across and keeping `.previous`, and rolls back if the server doesn't start;
  - installs packages if they're missing;
  - starts the server with IPC and opens an Edge/Chrome `--app` window, stopping the server when it closes;
  - checks every 30 minutes, and offers a restart through `/api/desktop`;
  - updates itself.
- **Server:** `/api/desktop`, `/api/desktop/restart`, and a clean shutdown on request. **Page:** a "Restart to update" banner.

**Tested:**
- Unit tests against a stand-in GitHub cover install, update with the cards kept, rollback, the rate limit, missing packages, path safety and the API.
- **Real run 1:** the real launcher against the real GitHub and npm updated an unversioned folder to `main` (`3ebdcae`). The saved card survived and the page served; closing the window stopped everything.
- **Real run 2:** this branch's code served as v1 and then v2. A merge arriving while the app was open was detected, Restart to update installed v2 in under a second, and the server shut down cleanly.
- **Not tested here:** `Pokedex.exe` and `install.ps1` themselves (no Windows in the sandbox).

## Phase 12: user guide and code review

**Asked:** a user guide covering every feature, and a review of the code for improvements, bugs and tech debt.

**Built:**
- **`docs/USER_GUIDE.md`**, written for a non-developer: getting started, each screen, adding cards, prices, eBay, history, updates and backups, phone use, troubleshooting and a glossary.
- **`docs/CODE_REVIEW.md`**: four problems fixed in this PR, plus prioritised open findings.

**Fixed:**
- **F1 (critical):** the updater could lose the collection if moving `data/` failed. A failed move now undoes the swap, a collection left in `.previous` is set aside rather than deleted, and the database is backed up before each update.
- **F2:** PokemonPriceTracker picture searches repeated on every price update and drew on the viewing reserve. They're now remembered for 7 days and never use the reserve.
- **F3:** other websites could post to the app, and a `javascript:` picture address could become a link. Cross-site requests are now refused and picture addresses must be `http(s)`.
- **F4:** the hourly job skipped unmatched cards with no set code.

Tests cover each fix, and the credit-drain test fails without its fix. 102 tests pass.

## Phase 13: remaining bugs and variant detection

**Asked:**
- fix the remaining bugs;
- suggest each card's variant with a confidence level the user confirms, using three methods:
  - a region comparison (art box vs body);
  - a tilt scan;
  - TCGdex's printing data.

**Fixed:** bugs B1–B6 and P3 from the code review (overlapping refreshes, re-matching after a number change, HEIC message, set sort, image extensions, a stats count, the `tcg_id` index). Each has a test that fails without its fix.

**Built:**
- **`server/printings.js` + `GET /api/catalog/cards/:id/printings`:** the allowed printings come from TCGdex `variants_detailed` / `variants`, then from TCGplayer price lines. Rarity rules make some answers certain: Illustration, Special Illustration, Ultra and Hyper rares, and secret rares (number above the set total), are full art; Double Rares (ex) are holo; promos are Promo. Pattern foils and stamps are reported as notes.
- **`public/js/foil.js`:**
  - normalises every card to 360 px wide;
  - measures fine texture in 8×8 background blocks of the art box and the body, skipping ink and glare;
  - calibrated on the reference photos: normal bodies ≈ 0.004 (body ÷ art ≈ 0.25–0.44), reverse holo ≈ 0.012 (≈ 0.95), full foil ≈ 0.033 (≈ 1.9);
  - single-photo confidence is capped at 85%;
  - the tilt scan compares brightness-evened, slightly blurred cut-outs from 2–3 angles.
- **Add cards:** a suggestion line under Variant with **Use** and **Tilt scan** / **Add another angle**, the reasons, and pattern-foil notes. Only a certain printing is filled in automatically.
- **Results on real photos:** the normal Voltorb, Punk Helmet and Linoone came out Normal (body foil chance 6–12%); the Voltorb close-up came out Reverse holo (88%).
- **Limits:** the tilt-scan thresholds are only tested on synthetic cards and need real tilt photos to tune. Pattern foils and stamps aren't detected from the image.

## Phase 14: Japanese cards

**Asked:** recognise, find and get pictures for Japanese cards.

**Built:**
- **TCGdex's Japanese database** (`/v2/ja`) through a second `TcgClient`. Ids are prefixed `ja:`, and the printed code (`SV2a`, `M1L`, `SV-P`) is the TCGdex set id, matched case-insensitively.
- **Catalog routing:** Japanese-looking lookups (a Japanese code, a Japanese name, or `lang=ja`) go there first. Japanese cards skip the English-only sources. Prices come from Cardmarket and are converted to USD; there's no pull chance.
- **Identification:**
  - Japanese set codes are read, including OCR's "5V" for "SV".
  - Names are compared in the same script (NFKC, kana/kanji kept).
  - With no Japanese reading, code + number + total must all agree.
  - A Japanese code searches only Japanese, because the English 151 is also /165.
- **OCR:** the bottom line now allows lowercase (`SV2a`). The Japanese model (`@tesseract.js-data/jpn`, 2 MB) reads the name strip when a Japanese code is seen.
- **App:**
  - `language` column, a **JP** tag on tiles, search results and lookups;
  - "japanese"/"jp" in collection search;
  - a Language box on the Search page;
  - Japanese promo sets count as promos.
- **Also fixed a card-detection bug:** on a lighter background, the photo's own border (from the dark frame added to catch cards touching the edge) outscored the real card. Outlines along all four photo edges are now dropped when a card was found inside.
- **Tested** on a realistic synthetic Japanese card photo (`tests/fixtures/photos/japanese-voltorb.jpg`). The real browser pipeline read `SV2a 100/165` and ビリリダマ and matched `ja:SV2a-100` at high confidence. A 7-test unit suite and an e2e step cover it.
- **Limits:** eBay listing matching for Japanese cards is weak, because listing titles are in English and the card's name is Japanese. There's no TCGplayer or PokemonPriceTracker data for Japanese cards.

## Phase 15: Profiles, inventory, gallery, bulk changes, set completion, smarter recognition

- **Profiles and sign-in:** first start shows a setup screen that creates the owner profile, which takes over the existing collection. The owner can add and remove profiles; each has its own collection, packs, theme and gallery settings. Passwords are scrypt hashes; the browser holds a 30-day HttpOnly session cookie (only its SHA-256 is stored). Five wrong passwords per username or address in 10 minutes → wait. Changing the password signs out other devices. `/api/meta` and `/api/desktop` stay public because older desktop launchers check them to see the server is up.
- **Physical inventory:** each copy is its own row with condition (NM/LP/MP/HP/DMG), grading company and grade, price paid, storage place and plans (keep / trade / sell). Copies of the same card and printing are grouped by a key (official card id, or name + set + number, plus variant). This was chosen over a catalog/items table split, which would have meant migrating price history, eBay sales and tracker data. The card page lists every copy and has "+ Add a copy".
- **Duplicate check:** before saving new cards, the app asks the server how many of each the user already owns (`POST /api/cards/duplicates`) and also spots the same card twice in one batch. A Yes/No popup lists them; "No" saves nothing and marks the duplicates.
- **Gallery:** Compact, Detailed and a sortable Table view (name, set, number, rarity, variant, quantity, condition, value); Compact / Comfortable / Large density; copies grouped as ×N; light mode by default with dark mode in the account menu or profile. The collection loads 60 at a time from the server (`GET /api/cards?page=…&group=1`) and loads more as you scroll.
- **Filters and bulk changes:** rarity, type, variant, language, condition, plans, graded, value range, date added, duplicates, unmatched, missing price, all combined. Presets: Most valuable, Recently added, Missing prices, Unmatched, Duplicates, Grading candidates (≥ $20, raw, NM or unset), For trade or sale. Select mode with a bulk bar: move to pack, condition, plans, storage place, export CSV (`GET /api/cards/export`, formula-safe), delete. Deleting moves cards to a trash for 30 days, with Undo; the trash can restore or delete for good.
- **Set completion (`#/sets`):** your sets with progress bars, and any English or Japanese set to browse. A set's page has owned / total / completion / missing / duplicates, an on-demand estimate of the missing cards' value, three goals (main set, master set with secret rares, reverse holo set), filters (missing, owned, duplicates, missing illustration rares), and muted tiles for missing cards.
- **Smarter recognition:** each card shows Recognized / Review needed / Unrecognized (or Checked, once the user fixed it); a progress bar ("Reading card N of M"); after a batch, a summary with "Review uncertain cards" (shows only those) and "Read again". Reading again also tries the photo upside down and keeps the better reading (turning the saved photo too). Typed fields are never overwritten: after the user types, a later reading only fills empty fields and offers its match instead of picking it.
- **iPhone HEIC photos** are converted to JPEG in the browser with heic2any (loaded only when needed; can be turned off in the profile). **Foil measurements** run in a Web Worker (`foilAsync.js`), falling back to the main thread.
- **Tests:** auth (6), collection management (8), set completion (4); the e2e now starts with setup and covers the duplicate popup, grouping, compact/table views, presets, filters, bulk condition + trash + undo, per-copy fields, a set checklist, dark mode, and signing out and in.

## Phase 16: Experimental pre-grading (Viridian computer vision)

- **Source:** the owner supplied the "My Pokédex — Viridian Pre-Grading Integration Kit v0.1" (installer, Express router, FastAPI adapter, UI, tests), built around the MIT-licensed [Viridian](https://github.com/dylan7077/viridian) grader by Dylan Roberts. It was chosen over other open-source graders for its clear license and its own published findings on which measurements are reliable.
- **Integration:** the kit's installer stopped safely because this branch had moved on from the public snapshot it was written for, so the payload was integrated by hand:
  - every card is checked against the signed-in profile, and trashed cards can't be graded;
  - photo-size errors answer 413, and the service's own messages reach the user;
  - report photos are removed after *any* card deletion (one card for good, a pack with its cards, a profile, the 30-day trash purge) by sweeping report folders that no saved report points to. This replaced the kit's per-route snapshots, which wouldn't have covered the trash purge or deleted profiles;
  - the screens use the app's theme (dark mode works).
- **Adapter fixes:**
  - the card's official picture (sent as an optional alignment reference) went through the user-photo checks, so a small official image failed the whole inspection; it's now skipped instead;
  - a note now appears when the back photo doesn't look like a card back, and when back centering can't be measured because Viridian's card-back reference image isn't installed (upstream doesn't ship it).
- **Honesty:**
  - every result carries "Experimental CV estimate — not professional grading.";
  - the report explains that the overall estimate uses centering and surface only, because Viridian's own validation found its blind corner/edge heuristics don't separate damaged from clean cards;
  - no probabilities, accuracy claims or grading-profit advice.
- **Desktop launcher:**
  - it now carries `.venv-grading` and `third_party/viridian` across updates and rollbacks (before, an update would have discarded the setup);
  - it starts the grading service if it's set up, and skips it quietly if not;
  - it stops the service before swapping folders and when the window closes.
- **Verified:** a real run of the pinned Viridian commit on the reference Voltorb photo through the browser (upload, report with overlays, reopen from the card, delete) and a fresh install of the pinned commit. Tests: 9 Node integration tests with a mock service, the kit's 3 sanitising tests, 3 launcher tests, 7 Python adapter tests, and an e2e step.

## Phase 17: A detailed pre-grading report with a virtual slab

- **Asked for:** a report as detailed as TCGrader's graded-card page, with the card shown in a sleeve/slab. The owner supplied a saved copy of a TCGrader page; the live site wasn't reachable from the build environment, so its layout was taken from that page's markup: a flippable 3D slab with a label, a breakdown per category with front/back scores and flagged issues, and a "precision scan" of every corner and edge.
- **Precision scan (`services/grading/precision.py`):**
  - each side is cut out and straightened at 800×1120 from the detected outline;
  - close-ups of the 4 corners and 4 edges come with a transparent map of the pixels Viridian's test counted, in exactly the regions it measures. The front and back use different upstream rules, and both are reproduced; tests check the maps add up to Viridian's own numbers;
  - per-corner and per-edge scores use Viridian's own fraction-to-grade tables, and a surface map marks its scratch/scuff features;
  - findings are built only from those measurements, worst first;
  - when the card was aligned to its official picture, Viridian's reference-difference map is kept too.
- **What it showed:** on a pack-fresh card, Viridian's blind corner test counts printed text and symbols ("BASIC", the energy symbol) as whitening, because its corner box reaches into the print. That's why upstream excludes these readings from the grade. The report now says so beside them, labels them "Screening only", and lets you see the counted pixels on the **Map** view.
- **Report UI (`public/js/gradingReport.js`):**
  - **virtual slab:** label, estimate badge and an "experimental · not a pro grade" stamp; flip; tilt with the pointer; flattened or original photo; save as a PNG that keeps the label;
  - **breakdown cards:** front/back bars, generated analysis text, flagged issues, and "Counts toward estimate" or "Screening only";
  - **precision scan:** each close-up has Original / Contrast / Inverted / Detail / Map views; plus a surface map and a findings table;
  - **graded eBay prices:** saved PokemonPriceTracker data, shown for reference with no advice.
  - Older reports still open, with their original photos and overlays.
- **Tests:**
  - Python: 2 new, against the real Viridian code;
  - Node integration: precision data and images, including that unknown keys never become file names and that images whose content doesn't match their declared type are dropped;
  - e2e: the slab, flip, close-ups, Map view, back tab and findings.

## Phase 18: PokéBattles

- **Asked for:** a PokéBattles tab using the Pokémon 3D API models: one card shown in 3D with its moves, or two cards battling, with moves and abilities to choose and a game-like presentation. Battles should open the way TomBastable's Pokemon-Card-ARKit demo does, with the Pokémon popping out of its card, but without scanning. The owner chose: moves from the card's own data, and both a vs-computer and a two-player mode.
- **3D models:** `pokemon-3d-api.oneapp.dev` was blocked in the build environment. It's the viewer of the open-source Pokémon 3D API, whose model list (`MergedOpt.json`, 1,025 Pokémon with forms) and `.glb` files are on GitHub. `server/models3d.js` caches the list (memory + disk) and downloads each model once; only files the list names, from the project's GitHub address, are allowed, checked as glTF (≤ 15 MB). Forms follow the card (Mega, regional, VMAX → Gigantamax, shiny rarities). Cards without a Pokédex number are matched by name with card suffixes and owner prefixes removed.
- **Battle data:** TCGdex and the dataset already send attacks, abilities, weakness, resistance and the Pokédex number, but the app was dropping them. `server/battle.js` reads them again from the (cached) raw card. Unlinked or attack-less cards get a basic Tackle; Trainers can't battle.
- **Rules (`public/js/battle/engine.js`):** simple, original rules built on the cards' data:
  - energy per turn and printed costs;
  - "+" and "×" damage decided by coin flips; weakness and resistance as printed;
  - abilities usable once each, powering up the next attack;
  - a computer opponent;
  - pure functions with a seeded random generator, so battles can be tested.
- **Stage (`public/js/battle/scene.js`, three.js 0.180.0 served locally):**
  - **the summon:** the card (its picture on a 3D card with our own card back) drops onto a type-coloured platform and glows, and the model pops out with a flash and particles;
  - **attacks and hits:** attacks lunge with type-coloured particles (Lightning adds a bolt); hits shake, flash red and show floating numbers; healing, energy, power-up aura and fainting each have their own effect;
  - **models:** a model's own animation clip plays when it has one (most have none);
  - **fallbacks:** a Pokémon without a model fights as its standing card; without WebGL, a CSS card stage is used.
- **Closer to the AR demo** (after the owner shared its screenshot):
  - the Pokémon now stands on its card, which stays full-size and bright as its base;
  - a Poké Ball (a simple model of our own) bounces onto the card, pops open as the Pokémon appears, and stays on the card;
  - the details float as a banner above the Pokémon (card thumbnail, name, set and number, type icon, HP) and follow the camera;
  - the camera looks down at the card;
  - the models are sized to about the card's width.
- **More realistic look** (owner's request):
  - **No better models exist.** The Pokémon 3D API only publishes its compressed, game-style models, so realism comes from rendering.
  - **Lighting (`public/js/battle/world.js`, all generated in code):**
    - a physically based sky and sun (dusk in dark mode), with light from that sky on every surface;
    - soft sun shadows from the Pokémon, cards, Poké Balls and platforms;
    - neutral tone mapping (ACES washed out the models' reds) and distance haze.
  - **Environment:** gently rolling grass land; a dirt battle field with chalk lines and a stone ring; 16,000 instanced grass blades swaying in a wind shader; smooth rocks and boulders, pine and broadleaf trees, distant hills; stone platforms.
  - **Art direction:** the owner then shared an open-world game screenshot as a reference. Added:
    - a deeper blue sky with a drifting cloud dome (an fBm shader);
    - snow-capped mountain ranges and green ridges built from ridged noise and coloured by height, with aerial-perspective haze and mist banks;
    - layered hills, an instanced forest in clumps, cut-stone blocks around the field, ruined pillars and walls, flower patches.
    - Everything is procedural; none of that game's assets or landmarks are used.
  - **Graphics levels:**
    - **High:** GTAO ambient occlusion, bloom (bright effects only; a too-low threshold at first washed out the whole picture) and the densest vegetation, at 1.5× pixels;
    - **Standard:** no post-processing, fewer blades, smaller shadows;
    - **Basic:** no shadows, no sky lighting, Lambert materials, no grass, flowers or clouds, 0.75× resolution;
    - **defaults:** software renderers get Basic; phones and ≤ 4-core machines get Standard. The choice is remembered.
    - Measured in a software renderer: 1.1 s → 0.3 s per frame for Basic. The e2e's 3D steps got longer time limits because it runs without a GPU.
  - **Camera:** lowered so the horizon, mountains and sky are in view.
  - **The owner's "Hi-Fi v4" mock-up** (a single-page three.js battle the owner made, attached as HTML) was then merged in, rewritten for the app's three.js version and pipeline (colour space, tone mapping, fog):
    - **Land:** one heightfield from the arena to ridged peaks, replacing the separate green ridges. It is coloured by height and slope (meadow and dirt, sand, rock, snow); a shader swaps the grass texture for its plain brightness on bare ground.
    - **Lake:** water with Fresnel sky reflection, sun glint and moving noise ripples.
    - **Grass:** the instanced grass shader, placed where the fixed camera looks, with gusts, root shading and backlight. High has 60k blades, Standard 20k (it was 16k / 5k).
    - **Trees and air:** layered-cone pines in the forest, drifting pollen, and mist banks laid along the view.
    - **Battle view and hits:** a three-quarter camera with idle drift; hits shake the camera and flash the screen (both off with reduced motion); attacks wind up before the lunge; a fainted Pokémon topples.
    - **Panels:** frosted-glass HP plates, a vignette, move buttons with a type-coloured edge and a type label, and two-column moves on phones.
    - **Left out:** the mock-up's two placeholder creatures and its made-up moves and levels. The battles keep the cards' real models and card rules.
- **Page:** picker with form choice and mode switch; the summon intro with floating card details (they shrink to a tag on phones); the showcase (orbit, practice target); the battle (HP and energy plates, typewriter messages, move buttons with cost pips and expected damage, turn banner, win screen with rematch).
- **Found while testing:**
  - a Pokémon with a single 3D form crashed the showcase;
  - moves clicked during the intro were silently ignored (they're now disabled until it ends);
  - Skip only fast-forwarded for 50 ms;
  - three.js hides its package.json, so the vendor path is resolved from its main file.
- **Tests:**
  - `battle.test.js` (6): battle data from TCGdex, Japanese and unlinked cards; forms; proxy and cache, path tricks, non-glTF files, offline; profile access;
  - `battleEngine.test.js` (8): the rules;
  - mock TCGdex cards carry battle data, and the mock serves a model list and generated glTF cubes;
  - e2e: showcase, a full battle against the computer, two-player turns, and the card-only fallback with the model host down.
  - Verified in a browser with the real models from GitHub (Voltorb, Electrode, Linoone), including dark mode and a 390 px-wide phone screen.

## Phase 19: 3D Pop-out gallery

- **Asked for:** the collection shown like the owner's phone mockup, with each Pokémon bursting out of its card above a glowing pedestal and a frosted info panel. The owner supplied a code package (`pokemon_artwork_effect_demo.zip`: switch, CSS, `registerArtwork()`, 4 prepared scene images cropped from the mockup, an installer for `views.js`).
- **Limit, said up front:** CSS can't make a Pokémon come out of an arbitrary card; only the 4 prepared cards match the mockup exactly.
- **The owner chose:**
  - every other Pokémon card shows its 3D model (the PokéBattles models) standing out of its tilted card;
  - the 4 scene images are committed.
- **Built:**
  - the package, applied by hand. It is shown in official mode only; My photos and Select show plain tiles, and table view has no switch. A dual-type card glows in its first type. Dark-theme panels, a lavender backdrop, and two columns on phones were added.
  - **3D pictures (`public/js/popoutRender.js`):**
    - `POST /api/popout/models` gives each card's model (by name, else Pokédex number; none for Trainers, Energy or another profile's cards);
    - tiles ask for theirs as they scroll into view;
    - missing ones are drawn one at a time by one offscreen WebGL renderer (transparent background, three-quarter turn, studio light);
    - each picture is saved with `PUT /api/popout/pictures/<form>/<id>` (WebP/PNG signature, 1 MB limit, listed models only) into `data/popout/`, so it's drawn once per Pokémon for all cards and devices;
    - the picture sits over the CSS-tilted card, so card pictures never go through WebGL (no cross-origin images needed).
  - `public/js/battle/modelLoader.js`: model loading shared with the battle stage.
- **Tests:** `popout.test.js` (4): keys, effects, `registerArtwork`, the model lookup, pictures (signature, size, path tricks, first one kept). The e2e covers: switch on, Voltorb's picture drawn and saved, no upload after reload, a Trainer with no Pokémon, My photos and Select plain, switch off.
- **Found while testing:** in a 390 px window the pop-out grid fell back to one column (the "Comfortable" minimum width). It's now two columns on phones unless "Large" is chosen.

## Phase 20: The battle environment ported from the Hi-Fi v4 reference

- **Asked for:** port the reference's environment rendering into the battle scene, without touching creatures, UI or battle logic. That meant its grass, sky dome, FogExp2 in the sky's horizon colour, ACES at exposure 1 with hemisphere and sun lighting (no strong ambient), mountains as part of the terrain mesh with vertex colours, pollen, mist and a vignette, plus a mobile path.
- **Changed in `world.js`:**
  - **Sky:** the physical `Sky`, the separate cloud dome and the sky light (IBL) are replaced by the reference's sky-dome shader (gradient, sun disc and glow, fBm clouds), which follows the camera.
  - **Fog:** `FogExp2(horizon, 0.0042)`.
  - **Light:** the reference's hemisphere light and angled sun (intensities ×π for three's physical light units), with no ambient or IBL light.
  - **Land:** one 800-unit mesh (170 segments on phones, 260 elsewhere) with the reference's vertex-colour palette and grey speckle detail texture. The separate far mountain ranges are removed, and the ridged peaks are 85 high instead of 120, because our camera sits lower.
  - **Grass:** 95k / 28k blades, as in the reference.
  - **High:** loses GTAO and bloom (the reference has no post-processing), and its pixel ratio cap goes from 1.5 to 2.
- **Colour pipeline:**
  - the custom shaders (sky, water, grass) work in display colours exactly like the reference, with tone mapping first and three's fog chunk after;
  - the fog colour equals the sky's horizon on screen;
  - the output stays sRGB, not the reference's linear output, because three.js r180 decodes the models' and cards' sRGB textures, so linear output would show them too dark;
  - ACES makes saturated reds a little duller than the earlier neutral tone mapping, as accepted with the request.

## Phase 21: After a battle: same battle again, or a different opponent

- **Asked for:** turn-based battles where you choose the move, and when a Pokémon reaches 0 HP, a question whether to pick a different opponent or play the same battle again. Turn-based move choice already existed (attacks, abilities, Rest; vs Computer or two players).
- **Added:**
  - the result panel asks "Battle <opponent> again, or choose a different opponent for <your Pokémon>?";
  - **Same battle again** replays it (the old Rematch);
  - **Different opponent** returns to the picker with your Pokémon still chosen, the same mode, and the empty opponent slot highlighted;
  - **Choose both again** starts over.
- **Tests:** the e2e checks the question and both choices, and that your Pokémon stays chosen.

## Phase 22: Battle graphics and app layout plan; stage 1, the full-window battle screen

- **Asked for:** a plan to improve the battle scene's graphics and the overall layout. The owner chose: the whole app's layout; a battle screen that fills the window with the controls on top (as in the Hi-Fi v4 mock-up); and all four graphics areas (bigger Pokémon and a closer camera, attack effects per type, better scenery, lighting polish).
- **Plan, four stages, one PR each:** (1) full-window battle screen; (2) battle graphics; (3) app menu and frame (a bottom tab bar on phones); (4) the collection page's controls and the other pages.
- **Stage 1, built:**
  - **Shell:** `arenaShell` (`public/js/battles.js`) makes the arena `position: fixed; inset: 0` and adds `body.battle-mode`, which hides the top bar. Leaving (Back, a menu link, the browser's back button) removes it.
  - **Overlays, frosted glass in the app's light or dark theme:** opponent plate top left; Back, Graphics and full screen top right; a bottom dock (at most 900 px wide) with your plate, the message, and the moves: a 2-column attack grid plus a side column for abilities and Rest (underneath on phones).
  - **Card text:** one line on the button; a small **i** opens the full text above the message box.
  - **Result:** the result and its question take the moves' place in the dock, so the winner stays in view. (The plan said a panel in the middle of the screen; there it covered the Pokémon.)
  - **Camera (`scene.js` `#fitCamera`):** in a narrow window the battle camera widens its lens (46° to 72°), then steps back, so both Pokémon stay in view; the picture is shifted up by half the dock's height (a view offset that glides when the dock grows), so the controls cover ground, not Pokémon. The camera is fitted before the world is built, so the grass is placed for where it really stands.
  - The flat card stage (no WebGL) keeps its cards above the dock.
- **Tests:** the e2e checks that the menu is hidden in a battle and back afterwards, that the moves are in view with nothing to scroll, and that a move's card text opens and closes.

## Phase 23: Roadmap for the scanner, 3D Pop-out for every card, and animated moves

- **Asked for:** an architecture plan to execute later, covering a better card scanner, automatic 3D for every card in 3D Pop-out mode, more realistic move animations, and the remaining architecture gaps.
- **The owner chose:** 3D from each card's own artwork (free, on the PC; no 360° AI models, no cloud service); a live camera scanner on the phone plus better detection in photos; free local AI models with a classic fallback; and the earlier plan's unbuilt stages (battle graphics, phone bottom menu, collection page) folded in after the new work.
- **Result:** `docs/ROADMAP.md`, with milestones M0–M11, one draft PR each. Nothing in it is built yet. The earlier plan's stage 1 (full-window battle screen) is already merged (PR #15).
- **Checked while planning:** the bundled OpenCV.js has `grabCut`, `inpaint`, `HoughLinesP`, `CLAHE`, `distanceTransform`, `ORB`, `findHomography` and `readNetFromONNX`, so the classic fallbacks need no new library.

## Phase 24: Roadmap M0, foundations

- **Versioned migrations:** `server/migrations.js` runs each change once, in a transaction with its `PRAGMA user_version` bump; a failure rolls both back. Migration 1 is the baseline: the column checks `openDb` used to make on every start, kept idempotent so databases from any earlier version end up the same. A database newer than the app (after the desktop updater rolls back) is opened as it is, with a warning.
- **Workers:** `public/js/workers/rpc.js` (`connect` / `serve` / `transfer`) lets the page call a Web Worker like an async library, with buffer transfer, progress, timeouts and cancel. Unit-tested over a `MessageChannel`.
- **AI runtime:** `onnxruntime-web` 1.30.0 (MIT) served at `/vendor/ort`; `public/js/ai/runtime.js` (WebGPU where available, else WebAssembly; one thread, because cross-origin isolation would block official card pictures from other sites).
  - **Model store:** `server/aiModels.js` and `/api/ai/models` download each listed model once, with a size cap and a SHA-256 check. The hash is either in the manifest or pinned on first download, because Hugging Face can't be reached from the build sandbox.
  - The manifest is empty until M1 and M5 add models.
  - **Tests:** an e2e step runs a hand-written ONNX model (`tests/helpers/tiny-onnx.js`) on the page and in a module worker.
- **Scan benchmark:** `npm run bench:scan`, `scripts/scan-bench/` and `scripts/make-scan-set.mjs`.
  - **Labels:** `tests/fixtures/scan/reference.json` (5 cards, corners checked on overlays).
  - **Synthetic set:** 30 photos of real card faces pasted with perspective onto wood, light, patterned and dark tables, rows, binder pages, with glare, sleeves and blur.
  - **Baseline** (recorded in ROADMAP A4): reference 100%, binder 96%, synthetic overall 46%, and 0 confident-but-wrong. M1 has to reach 95%.
- **CI:** `.github/workflows/ci.yml`:
  - **Linux:** `npm test`, e2e and the benchmark, keeping the results and any failure screenshot.
  - **Windows:** `npm test`.
  - `playwright` 1.63.0 is now a devDependency; the desktop updater installs with `--omit=dev`.
  - The first run showed two picture tests reaching the real image hosts the catalog guesses (blocked in the sandbox, open on GitHub). `mockCatalog` now downloads from the mock server only. It also showed that a PokemonPriceTracker picture's size was read from its whole address, so a port such as `:38001` ranked a 200w picture as an 800w one; only the key and path count now. On the Windows runner, CRLF checkouts pushed `MEMORY.md` over its budget; the size test counts `\n` line endings.

## Phase 25: Roadmap M1, detection v2

- **Card finder split up:** `public/js/vision/`, with `vision.js` keeping its exports.
  - `geometry.js`, `score.js`, `snap.js`, `colour.js`, `lines.js` and `sleeve.js` are plain maths, unit-tested in `tests/vision.test.js`.
  - `detect.js` runs the strategies on raw pixels with OpenCV passed in.
- **Worker:** finding runs in `workers/vision.worker.js` through `workers/rpc.js`, falling back to the page if a worker can't start.
  - OpenCV.js is fetched and run inside the module worker.
  - A photo takes about 250 ms; the longest main-thread task is about 50 ms.
  - Gradients now read OpenCV's typed arrays once: its `.data32F` getter made a new view per pixel, which had cost about 400 ms a photo.
- **New strategies:**
  - `background`: the table's colours (k-means in Lab over the photo's outer ring), and whatever is far from them;
  - `lines`: 63:88 rectangles from long straight edges, in lightness and colour.
- **Choosing outlines:**
  - each outline is snapped on a colour gradient, and straightened onto nearby straight edges when that keeps it card-shaped and gives clearer edges;
  - outlines are ranked by their weakest side;
  - groups of cards (a 2×2 block of pockets) and parts of a card (a half ending at the picture's frame, found because the card's edges carry on past it) are recognised, and a part proposes the whole card;
  - a sleeve's bright rim with the card's edge just inside is peeled.
- **Reading retry:** an unsure reading is retried on cuts with 0.8% wider and with no margin (the Froakie promo's set line read only at one margin). Tesseract's engine diagnostics on noisy text are ignored by the e2e error check.
- **Quality:** `vision/quality.js` measures each cut-out card's blur (Laplacian variance), glare (blown-out share) and size, and the Add page shows "Retake suggested: …" with a tip. Thresholds come from the benchmark.
- **Benchmark:** synthetic detection 46% → 93% (target 95%; misses: patterned cloth with sleeves or blur). The reference photos stay at 100%; `bench:scan` now also reports the longest main-thread task. Orientation by read confidence and the labelling page moved to M2.

## Phase 26: Roadmap M2, reading v2 and rarity counts from TCGdex

- **R1, rarity counts from TCGdex:** the Pokémon TCG dataset gets no new sets after its API closes (2027-03-01).
  - TCGdex's card list has no rarity, but its filters do exact matches: `/cards?set=eq:<id>&rarity=eq:<name>`, one per name from `/rarities`. This was confirmed in TCGdex's own `QueryEngine/parsers.ts`: without `eq:` a value means "contains".
  - `catalog.rarityProfile()` uses TCGdex when it lists the whole set (counted cards ≥ 90% of the total), else the dataset.
  - Checklists ask TCGdex for rarities when the dataset lacks the set.
- **Reading:**
  - the set line is located by its text (`vision/textline.js`, row-wise contrast) and read beside the fixed band;
  - name-only search when no set code was read;
  - a one-digit-off number in a matching set suggests the card for checking (never auto-linked);
  - unmatched cards are read turned round automatically.
  - Cards read correctly went from 72% to 81%. Two ideas were measured and dropped (see ROADMAP A5).
- **Scanner tests (owner):** Profile → Scanner tests (`#/scan-tests`) marks the cards in your own photos with the crop editor, pre-filled by the scanner's reading. Save keeps the photo and labels in `<data>/scan-bench/` (`/api/scan-labels`, owner only).
  - This is the one place the server keeps a whole photo. The owner chose it, and it is noted in MEMORY.md's rules.
  - `bench:scan` reads these photos as the `own` group (it follows `DATA_DIR`).
  - The benchmark gained an upside-down group.

## Phase 28: Card dioramas in 3D Pop-out (owner's card-effects package)

- **The package:** 27 diorama PNGs (made with an image model, outside the app), the owner's card records, a manifest, and a Python generator for OpenAI's paid image API.
- **The owner's choices:**
  - store the 27 as WebP in the repository (about 10 MB instead of 70 MB);
  - show them in 3D Pop-out;
  - make new ones with a free method of our own, so the paid generator isn't used.
- **Delivered dioramas:**
  - `assets/card-effects/<id>.webp` + `manifest.json`; every PNG's SHA-256 was checked against the package's manifest first.
  - `CardDioramas.importBundled()` copies each into `data/card-effects/` only for the collection card with that id and the same name or card id.
  - The ids are the owner's own collection ids; two Armarouge copies keep separate pictures.
- **Free generator** (`public/js/dioramaMaker.js`):
  - **Look:** lavender studio, metal pedestal with a glowing ring and Poké Ball emblem, the card in a holographic frame, ribbons and particles in the type's colours, and a small card at the lower right.
  - **Cut-out:** OpenCV GrabCut on the picture window, keeping the largest shape, and rejected when it takes the whole background (more than 52% of the window, or along its edges).
  - **Speed:** 1–4 s per card in the browser.
- **Jobs** (`server/cardDioramas.js`, table `card_dioramas`, created in the schema rather than a numbered migration):
  - a new card is queued once; a fingerprint of name, card id, category, types and picture decides when to make it again (never for price or storage);
  - stale uploads are refused (409); a claimed job is leased for 3 minutes;
  - a failure stays failed until **Try again**;
  - only the card's owner sees its jobs and pictures;
  - dioramas of purged cards are removed.
- **In the app:**
  - `public/js/dioramas.js` runs the maker in the background while the app is visible and is woken when cards are saved;
  - 3D Pop-out shows a copy's diorama as a finished scene, ahead of the 3D model;
  - the card page shows the diorama, its state, and **Try again** / **Make a 3D diorama**.
- **Tests:** server (import matching, one job per new card, price edits don't repeat it, relinking does, failure and retry, access), the generator's plain parts, and an e2e step: a card's diorama is made in the browser and shown in 3D Pop-out and on its page.

## Phase 29: Live deck scanner (owner's patch)

- **Applied:** the owner's patch `work/live-scanner.patch` (written for 75ec7b8). Everything applied as written except the `styles.css` hunk; its rules were appended by hand because M2 had changed the end of that file. The database migration is migration 2, the first after the baseline.
- **Scan deck page** (`#/scan`, `public/js/scanner.js`, `public/js/scan/`):
  - live camera or uploaded deck photos;
  - stable-frame capture and repeat protection by artwork hash and catalog id;
  - a review tray with + Copy / Separate printing, printing details, the "I checked…" review gate, session recovery in IndexedDB, and an exported accuracy report.
- **Picture check:** perceptual hashes (64-bit) against catalog pictures from `/api/catalog/cards/:id/scan-image`, which fetches only catalog-owned addresses. It is not ONNX embeddings.
- **Printing details** (`public/js/printing.js`): `foil_pattern`, `texture`, `stamp` (several, normalised) and `edition` are new card columns and part of the copy-grouping key. Prices and pull chances are left blank for special printings. New finishes: metallic, lenticular, mirror.
- **Safe retries:** a scan save sends a `scan_token` per physical copy (unique per profile), so a lost response can be retried without duplicates.
- **HTTPS:** optional, with `POKEDEX_TLS_KEY` + `POKEDEX_TLS_CERT` (+ `HTTPS_PORT`, default 3443). The session cookie is `Secure` on HTTPS requests.
- **Validated:**
  - `npm test`: 227 passed;
  - `npm run test:scanner`: passed;
  - `npm run test:e2e`: passed;
  - `npm run bench:scan`: unchanged (93% found, 81% read, 0 confident-but-wrong).
  - Accuracy on a physical deck and on an iPhone still needs checking by the owner.

## Phase 30: Free cloud server (works with the PC off)

- **Owner's ask:** keep the app running when the PC is off, for free.
- **Choice:** any free Ubuntu machine (Oracle Cloud Always Free suggested) + Tailscale. Free web hosts (Render, Railway, Koyeb) were ruled out: they sleep or wipe files, which would lose the SQLite collection.
- **`desktop/launcher.mjs`:**
  - `--server` (or `"mode": "server"`): no window; installs merged updates as soon as they're found (same backup and rollback); a rolled-back version isn't retried until a newer one; exits if the app stops, so systemd restarts it.
  - Nightly backup: SQLite `VACUUM INTO` snapshot of the live database (14 kept) plus a copy of the other data files.
  - `"remoteUrl"`: the desktop icon opens the cloud server instead of starting one (`POKEDEX_REMOTE_URL` in `install.ps1`).
- **Server:** `HOST` (listen address) and `TRUST_PROXY` (Express trust proxy); the same-site check compares `req.host`, so `tailscale serve`'s forwarded host is used only from a trusted proxy.
- **`scripts/cloud-setup.sh`:** Node 22 (NodeSource), swap on small machines, the `pokedex` systemd service (`HOST=127.0.0.1`, `TRUST_PROXY=loopback`, `~/pokedex/pokedex.env` for keys), Tailscale with SSH, `tailscale serve --bg <port>`.
- **`scripts/cloud-move.ps1`:** copies the PC's `data\` over Tailscale SSH, keeping the server's earlier data aside.
- **Tests (`tests/cloud.test.js`):** the real launcher run with `--server` against a stand-in GitHub (install, update by itself, roll back a broken one without retrying, exit when the app stops), backups (consistent snapshot while in use, once a day, 14 kept, files copied), remote opening, and the proxy (Secure cookie, other sites still refused).
- **Checked in the sandbox:**
  - the launcher in server mode against the real GitHub `main`;
  - the setup script end to end as a normal user, with `sudo`, `systemctl`, `tailscale` and `apt-get` replaced by stand-ins.
  - Real Tailscale, systemd and Oracle still need the owner's first run.

## Phase 31: PokéBattles arenas and weather (after PokeBrawl)

- **Owner's ask:** enhance PokéBattles with more environments based on github.com/xjoje6/PokeBrawl, keeping the same graphics.
- **What PokeBrawl is:** a real-time Godot fan game (code MIT; Cobblemon assets CC BY-NC / MPL) with three stadiums and four kinds of weather. Nothing of it is copied: its stadium scripts were read for layout and ideas only.
- **Arenas** (`public/js/battle/stadiums.js`, listed in `arenas.js`): Night Stadium, Floating Stadium and League Stadium, built in code under the meadow's sky dome, fog, lights and tone mapping (`world.js` takes `environment`). Each has stands with an instanced crowd that bobs in the vertex shader; fewer spectators on Standard and Basic.
- **Weather** (`weatherFx.js`, `world.js` takes `weather`): rain streaks, snow or sand round the camera, and a tint of sky, fog and light.
- **Rules** (`engine.js`): sun Fire ×1.5 / Water ×0.5, rain the reverse, sandstorm −10 HP at the start of a turn except Fighting and Metal (never the last 10 HP), snow −10 damage to Water types. The move buttons and the computer count it in.
- **Setup screen:** Arena and Weather pickers, remembered (`pokedex.battleArena`).
- **Not taken over:** PokeBrawl's real-time fighting, ring-outs and the League field that closes in; our battles stay turn-based on the cards' own data.
- **Tests:** weather rules and the arena choice (unit), and the e2e battle now runs in the League Stadium in the rain. Each arena and weather was also checked on screenshots.

## Phase 32: Real-time PokéBattles (after PokeBrawl)

- **Owner's ask:** add PokeBrawl's real-time battle mode; plan a shared visual pipeline and a Sanctuary (in `/root` plan; PR B and C follow).
- **`public/js/battle/realtime.js`** (pure, 60 steps a second, seeded): free movement on the field, energy 0–100 (+12/s), moves from the card (20 energy per symbol, cooldown 0.6 s + 0.5 s per symbol, damage = printed × 0.12, weakness/resistance/weather scaled), ranged types fire projectiles, others lunge in close, two dodge charges with invulnerable frames, stun shortening through a combo and a knockdown on the fifth hit, jump, ability as a 10 s ×1.5 power-up, a free Quick Strike, ring-out on the Floating Stadium, the League field closing in by phases, sandstorm every 6 s, a 3-minute limit.
- **Computer:** fills an intent like a gamepad, seeing the rival with a delay and an error; dodges incoming shots by chance; keeps its preferred distance; easy/normal/hard.
- **Tuning:** AI-vs-AI runs across arenas and difficulties: battles of 30–60 s; melee and ranged Pokémon both win some (melee got a lunge after ranged ones always kited it).
- **`controls.js`:** keyboard (two players), gamepads and a touch joystick, relative to the rival. **`scene.js`:** `goLive()`, `setPose`, a chase camera, projectile orbs, a closing ring; `beforeFrame` drives the battle once per drawn frame.
- **Not ported:** the Godot game's assets, real-time online play and its full move list (moves come from the cards).
- **Tests:** `tests/realtime.test.js` (determinism, energy/cooldowns, hits and dodges, combo knockdown, ring-out, closing field, weather, time-up); the e2e plays a real-time battle against the computer to the end.

## Phase 33: Tropical Beach arena

- **Owner's ask:** make the environment feel more realistic, like their three reference pictures (a sunset pier, a sandy cove with a boat, palms over a beach).
- **`stadiums.js` `beach()`**, all made in code:
  - one sand mesh (`beachHeight`: flat field, low dunes, sloping under the sea; wet sand darker);
  - a sea shader: waves that mirror the sky, a sun glint, turquoise shallows to deep blue, two foam lines washing along the shore (`shoreRadius` is the same formula in JS and GLSL), calm at a distance;
  - palms (tapered bent trunk, drooping fronds with a saw-toothed leaf texture, swaying, with alpha-tested shadows on the sand);
  - rocks, driftwood, a rowing boat, a pier with a lamp, two bobbing buoys.
- **Look:** day in light mode, a sunset with the low sun ahead in dark mode (`lookFor(environment, dark)`).
- **Found on screenshots:** fronds first had zero width (a geometry bug) and a thin-line leaf texture that vanished with distance; both fixed.
- **Not done:** true mirror reflections of the scene in the water (it reflects the sky only), and HDR/bloom post-processing.

## Phase 34: More depth in every arena

- **Owner's ask:** more depth in all environments (lighting, atmosphere, materials, foliage, grounding, water), with a five-point list.
- **Already there:** soft sun shadows at 2048, ACES tone mapping, FogExp2, the procedural sky dome with clouds, and water shaders with Fresnel on the lake and the sea.
- **Added (`public/js/battle/surface.js`), all made in code:**
  - a normal map for every painted solid surface, worked out from its own texture (`addSurfaceDepth`);
  - light from the sky: an environment map baked from the sky dome with `PMREMGenerator` (intensity 0.5, 0.3 at night; the hemisphere light gives up a fifth);
  - contact shadows: soft dark patches under boulders, trees, palms, beach rocks and the boat (one instanced mesh);
  - leaf cards: broadleaf crowns are cut-out leaf clusters with outward normals that sway and cast leaf shadows, over a dark core;
  - thinner haze: meadow fog 0.0042 → 0.0034, sandstorm fog ×5.5 → ×3.4.
- **Basic graphics** turns the sky light and contact shadows off and uses the cheap materials (no normal maps).
- **Not done:** downloaded HDRI or PBR texture sets (no outside assets), the three.js `Sky`/`Water` objects (ours stay), screen-space ambient occlusion (a post-processing pass), detail-texture blending on the ground, and leaf cards for the distant instanced forest and pines.

## Phase 35: Sanctuary (PR B and C of the plan, together)

- **Owner's ask:** a third-person creature zoo of their own collection: trainer selector, terrain and traversal with jump, glider and stamina, creature AI, a radial wheel, and a handoff to battles. They supplied `sanctuaryUI.js` and its markup and styles.
- **World:** the PokéBattles meadow itself (`buildWorld` with `mode: 'sanctuary'`: no chalk lines, grass all round), so both modes share one visual pipeline. `terrainHeight` and `LAKE` are exported for grounding. The planned separate `worldVisuals.js` wasn't needed.
- **`sanctuary/player.js`** (pure): walk, sprint, jump (with a grace time after an edge and a remembered press), glider (slow capped fall), swimming, slopes too steep to climb, stamina with exhaustion. Written from scratch; the two gists the owner linked (Unreal Engine source and Palworld identifiers) were not used.
- **`sanctuary/zoo.js`** (pure): habitats by card type, a seeded layout (one per different Pokémon, off the water and the plaza), and idle / wander / follow behaviour with hops.
- **`sanctuary/sanctuaryUI.js`:** the owner's module, built with `h()`; key `pokedex.trainer`.
- **`sanctuary/sanctuary.js`:** the page: an original low-poly trainer in the preset's colours, an orbit camera, creatures as cards until their 3D model loads (nearest 24), nameplates that fade with distance, the wheel (Follow/Stay, Pet, Card, Battle), touch controls, and a list by habitat without WebGL.
- **Handoff:** `sessionStorage` `pokedex.battleKeep` → PokéBattles opens with that Pokémon chosen.
- **Tests:** `tests/sanctuary.test.js` (movement and zoo), and an e2e step through the whole flow.
- **Not done:** separate biome scenery (the habitats are areas of the one meadow), creature animations beyond a hop, and a gamepad in the Sanctuary.

## Phase 36: Sanctuary habitats, creature life, gamepad and smoother movement

- **Habitats** (`sanctuary/habitats.js`): `planHabitats` (pure, tested) places each habitat's own props, off the water and the plaza; `buildHabitats` makes them (leaf-card grove, ferns, logs; red rocks, basalt, a flickering fire pit with a light; tall grass tufts and posts; ruins and a stone ring; crags and a cliff; dark pines, glowing mushrooms, fireflies; a sandy shore with palms, a boat, a pier, and foam in the lake shader) plus a painted sign each. The trainer slides round solid props (`ground.solid` in `player.js`); the camera pulls in instead of entering them.
- **Creature life:** `pickClips` (modelLoader.js) picks idle / walk / happy clips by name; a mixer per near creature cross-fades by speed and plays the happy one when petted. Models without clips waddle and breathe.
- **Gamepad:** `readGamepad` (controls.js, shared with battles): sticks, edge-triggered buttons; the wheel works with the D-pad.
- **From Abyssal Garden (MIT), compared with ours:** its smooth look (two low-pass stages, `look.js`), frame-rate-independent easing (camera follow), pointer lock, number keys to viewpoints (1–8: habitats), dynamic resolution and a crash-safe start (`battle/perf.js`, used by battles and the Sanctuary). Our stamina, glider, jump rules, gamepad, touch and fallbacks stay.
- **Found by the walkthrough:** assigning a tree's read-only `position`; the Basic graphics' cheap material dropping `alphaTest` (leaf cards turned black); a screenshot-only tour leaving the trainer far from the Pokémon.

## Phase 37: The Reef (after Abyssal Garden)

- **Owner's ask:** take the concepts and scenery of github.com/Noniv/abyssal-garden (MIT, © 2026 Maksymilian Dendura) into our places, add an underwater Sanctuary, and adopt what its movement and other features do better.
- **What it is:** a raw-WebGPU, all-procedural underwater world in one file. We use three.js, so ideas and some formulas were ported, not its pipeline.
- **`reef/reef.js`:** the Reef in three.js: seabed (`reefHeight`), kelp columns of instanced leaf cards with sway and twinkling gold and green sparkles, light shafts, caustics (`addCaustics`, a shader patch also used on the beach shallows and the meadow lake floor), the surface seen from below, depth-tinted fog (cyan to deep blue), rock arches, floating boulders, a sunken ship, a stone whale tail, a purple grotto (magenta cover, coral fans, barrel sponges), manta rays (its `meshManta` profile, flapping in the vertex shader), fish schools (`stepSchool`: cohesion, avoiding the trainer; its `meshFish` shape), bubbles and specks. `reefLayout` (pure) keeps creature spots clear of obstacles.
- **Sanctuary's Reef** (`#/sanctuary/reef`, `sanctuary/reefSanctuary.js`): dive from the lake (E in its middle, or 🌊 Reef). Water types live there (`reefResidents`), drifting in 3-D (`stepDrifter`). Swimming (`stepSwimmer`): its eased velocity, sub-steps with push-out and slide (no tunnelling), a surface ceiling, buoyancy, stamina for fast swimming. Surfacing returns to the lake. The trainer figure moved to `trainer.js`.
- **Reef battle arena:** `reefWorld` in `world.js`; the weather is always clear (`weatherNow` in battles.js; the picker locks).
- **Sound (`ambience.js`):** its Web Audio ambience ported for the Reef (MIT notice in the file), and our own meadow one (wind, birds, water near the lake); M mutes, remembered.
- **Tests:** `tests/reef.test.js` (seabed, layout, schools, swimming, drifting, residents) and e2e steps (dive, swim, surface; Reef arena weather lock).

## Phase 38: Realism on High
- `battle/postfx.js`: on High, the scene is drawn into a texture that three.js treats like the screen (same tone
  mapping and colours), then gets ambient occlusion from depth, bloom on the brightest things and goes to the screen.
- Mirror water (`planarMirror`, after three.js's Reflector): the meadow lake and the beach sea reflect what stands
  round them (grass left out); Standard and Basic keep the old sky-only water.
- Needle cards on pines (`needleClusterTexture`, `skirtGeometry`) and leaf/needle cards over the far woods; matte, so
  edge-on cards don't shine.
- `perf.js`: slow frames turn these passes off first, then lower the resolution. Used by battles, the Sanctuary and the Reef.
- Screenshots `39-realism-*`. The e2e switches the Sanctuary to High and checks for WebGL errors.

## Phase 39: Architecture overview
- `docs/ARCHITECTURE.md`: a one-page picture of the system (diagrams, tech stack, what each part does, where data
  lives, key choices), linked from the README and AGENTS.md.
- `docs/GAME_ARCHITECTURE.md`: the 3D games in depth (battles, Sanctuary, Reef, 3D models, graphics, movement,
  input, saved state, tests) with recipes for common changes.

## Phase 40: HD scenery (Poly Haven, CC0)
- `public/assets/realism/` (~21 MB): Poly Haven CC0 skies, 1K photo textures (grass, soil, rock, cliff, sand, snow,
  bark) and scanned mossy rocks. Fetched by `scripts/fetch-realism-assets.mjs`, run in GitHub Actions (the
  "Realism assets" workflow), because the dev sandbox can't reach Poly Haven.
- `battle/assets.js` loads them (null on failure); `battle/hdScenery.js` lays them over the world on High/Standard:
  the ground blends layers by height, slope and lake (`groundWeights`, `aLayers`), two texture scales, triplanar
  rock, fading to the painted colours far out; photo stones, bark and beach sand; scanned rocks for the boulders;
  the sky HDRI lights the scene (sunset in dark mode). Basic and a missing set keep the procedural look.

## Phase 41: Realistic Pokémon materials
- `modelLoader.js` `realisticMaterial` (High/Standard): each material of a Pokémon 3D API model becomes a
  `MeshPhysicalMaterial` lit by the scene and sky. `surfaceKind` guesses fur (sheen), skin (light clear coat), hard
  (shell or rock), metal or wet from the card's types and the texture's colours; a normal map is made from the colour
  texture when the model has none; a soft rim light. Basic keeps the models as they come. Used by battles, the
  Sanctuary and the Reef; attack clips now fade in.

## Phase 42: Your own trainer models, skeleton animation, battle movement effects
- **Trainer models** (`server/trainers.js`, `/api/trainers`): upload a .glb in the trainer chooser; kept per
  person in `data/trainers/<user>/` (never in the repository: a model may show a character someone else owns), with
  the credit it carries (title, author, licence, source from glTF `asset.extras`) shown under its name.
- **Skeleton animation in code** (`sanctuary/rig.js`, `trainer.js` `rigDriver`): bones found by name (game rigs,
  Mixamo, Blender), arms brought down from a T/A-pose, and idle / walk / run / jump / fall / glide / swim poses
  turned about the character's own axes (whatever the rig's bone axes). A model with clips uses them; one without a
  skeleton bobs and leans. Pokémon with a skeleton but no clips breathe and look about (`breathing`).
- **Battle movement effects** (`battle/moveFx.js`, our own): running dust (sand, bubbles in the Reef), landing
  rings, afterimages and a streak on a dodge, speed lines on a lunge; fewer on Standard, none on Basic. (The
  Deadlock GameTracking repo the owner linked is Valve's datamined game files: nothing from it is used.)

## Phase 43: Live quick-add scanning
- `scanner.js` quick add (one card at a time, after card-scanner apps such as mtgscan.org): the biggest card in view,
  a card-shaped guide, 250 ms frames; readings repeat until `agreedMatch` (scan/core.js, tested) agrees (one high
  reading, or two agreeing; never against the artwork), then the card is added with a chime and the scanner waits for
  the next one (showing it again adds a copy). "📷 Scan with the camera" on Add cards opens it.
- `recognize.js`: an uncertain reading is retried from a cut at the camera frame's full resolution (up to 2000 px),
  like the pre-grader's high-resolution flattening. Benchmark unchanged (its photos are small).

## Phase 44: Battle momentum and Sanctuary mantling
- Added real-time dodge jumps and air dashes, cast wind-up cues, Fire contact rushes, and a climbable Sanctuary basalt slab with matching collision and animation.

## Phase 45: Fixes from the owner's photo test (3 photos of the same 4 cards)
- Before: 2 of 12 answers right, 2 confidently wrong (Pikachu 30C 049 read as 040; and as McDonald's 2022 7/15),
  2 of 4 cards found in one photo, none in the close-up. Profile ran 10 px off a phone screen.
- `detect.js`: a found card proposes same-size neighbours (8 directions, settled on edges, kept when card-shaped and
  supported); proposals touching the photo edge are skipped (cut-off cards). Found 4/4/3 (was 4/2/0).
- `identify.js` `ambiguousNumber`: a 'high' match is checked against the same name's printings in its own set
  (one digit away → review) and, when neither set code nor total agrees, against a common name (→ review). Noise
  read as a set code ("RCL") no longer vouches. After: 0 confidently wrong, the right card still offered first.
- `ocr.js`: old-layout name (and "58/102" at the bottom right) found by their text (`locateLine`); `read.name` is the
  reading the catalog confirms. The Classic Pikachu's name now reads; its number is ~8 px in these photos.
- `styles.css`: panel checkbox labels wrap. Bench unchanged (recall 93%, correct 81%, confident-wrong 0).

## Phase 46: Pokémon sized by their real height, moving the way they do
- `server/speciesData.json` (built by `scripts/species-build.mjs` from PokéAPI's data files on GitHub): every
  Pokémon's Pokédex height and weight, body shape, types and Levitate, plus forms that differ (Mega, Gigantamax,
  regional). `server/species.js` looks it up by Pokédex number, by a model's form folder, or by a card's name
  ("Team Rocket's Moltres ex", "Charizard VMAX" → 28 m). `/api/battles/fighters` and `/api/battles/cards/:id` send it.
- `public/js/creature/body.js` (pure, tested): how it moves (walk, quad, slither, swim, fly, hover, hop) from shape,
  types and abilities; walking pace from leg length (Froude number: a person walks ~1.4 m/s), step and wing-beat
  rates by size; `battleScale` (both shrink together only past 2.4 units; long bodies count at 60%); `battleBody`.
- `public/js/creature/animate.js`: the models have skeletons but almost never clips, so gaits are made in code:
  bones found by name (LThigh, RArm, Tail3, Spine2; a flyer's LFeeler1 is its wing) and turned about the model's
  own axes; models without bones move as a whole.
- Sanctuary and Reef: true scale beside the 1.75 m trainer; swimmers live in the lake (mostly under water), flyers
  take off to travel and land to rest, levitators float; spacing, reach and nameplates by size.
- Battles: real metres (Pikachu 0.4 m beside Charizard 1.7 m); the camera steps back for tall fighters; flyers and
  levitators float; in real time each side's radius, reach, speed (0.8–1.2×) and fall follow its build.
  The intro panel shows "Real size".
- Owner: "fit the screen, but a big Pokémon should look big and a small one small". True scale hid small ones
  (Wailord is 36× Pikachu), so sizes are compressed on a power curve (`displayHeight`: anchor 1.75 m, power 0.55,
  0.3–7 m in the Sanctuary; anchor 1 m, power 0.5 in battles, at least 0.3 units): order kept, Snorlax over the
  trainer, Pikachu knee-high, Joltik visible, giants fit. Pace, spacing and gaits follow the drawn size.

## Phase 47: 30th Celebration cards, sharper number reading, close-ups
- 30C stands for two TCGdex sets (`setCodes.js` `more`/`setIdsForCode`): `30th` (128 cards) and `30th-c`, the Classic
  Collection, whose cards print their original numbers ("58/102") while TCGdex numbers them 001–030. `tcg.js`
  matches a renumbered set by name; `identify.js` counts name + code 30C + a total that isn't 128 as the Classic
  printing; the dataset's `me55c` (no printed total) is found by `findSets`' fallback; prices use its own
  TCGplayer group. Delta Reign (DLR, `me06`) added. Codes starting with digits are read through letter look-alikes
  (3OC → 30C); an all-digit token ("58" of "58/102") is no longer taken for a Japanese code (S8).
- Add cards: a quick first read (sharpest reads only) and the full read only when unsure; a re-read from a cut at
  the photo's own resolution (as the scanner does); an unsharp mask (`area({ sharpen })`) on number reads; digits
  allowed in the code box. Close-ups (no card outline): text lines found by `textBands` (vision/textline.js) and
  read one by one, copyright and illustrator lines dropped, looked up with and without names and by number alone;
  never better than "Review needed". Reference photos: Voltorb close-up 066/193 now found; Voltorb photo
  recognised in 3 s (was "Review" in 6 s). Bench unchanged (recall 93%, correct 81%, confident-wrong 0).

## Phase 48: Livelier Pokémon (wings, arms, skeletons, blinking, fire, colour)
- Wings: a flyer's wing on each side is the chain that reaches furthest out (`animate.js` `wingSide`): a bird's
  arms (Pidgeot, Pidgey), a dragon's feelers (Charizard). The beat lags down the wing; perched, wings fold back.
  Numbered rigs ("050 Head", "050_Head" in three.js) were missed before: birds didn't move at all.
- Arms: hang with bent elbows and sway when standing, tuck in while flying, forearms bend, and an attack throws
  them forward (`gesture()`, battles).
- `creature/autoRig.js`: models without a skeleton (Snorlax, Ponyta, Magmar, Onix, a plain-mesh trainer) get one
  from their shape (upright, four-legged, chain, winged) with soft skin weights; pure layout tested.
- `creature/blink.js`: eye materials ("…Eye1") get an eyelid in the body's colour; blinks every 2.5–6 s.
- `creature/flames.js`: fire parts (named Fire/Flame, Ponyta's mane, Charizard's tail tip by its bone) glow
  unshaded and flicker, grey stencil textures become an orange glow, embers rise, a light on High.
- Colour: `vividColour` (1.22× saturation, a little contrast) on every model material, a stronger rim, and a
  vibrance grade in the High post-process. All wired through `creature/life.js` `bringToLife` (Sanctuary,
  Reef, battles); `battle/modelLoader.js` `patchShader` chains shader changes.

## Phase 49: Ash, Iris and May as trainers, also in battles
- At the owner's request the three trainer models they supplied ship with the app (`public/assets/trainers/`,
  CC-BY-4.0 on Sketchfab, credits in `manifest.json` and SOURCES.md), changing the earlier "never committed" rule for
  these files only; Pokémon models are still never committed. `/api/trainers` lists them first (`builtin`, can't
  be removed). Ash is the default trainer until another is chosen (`pokedex.trainerModel` = `none` for the figure).
- Ash has no skeleton: `trainer.js` gives clip-less models one (`autoRig`) before `rigDriver` (arms down from his
  T-pose); Iris and May use their own rigs.
- Battles (`battle/trainers.js`, `scene.js addTrainers`): your trainer stands to the left of your Pokémon, the
  opponent gets another trainer model (stable per card); they cheer on attacks and slump on a faint; in real time
  they step back to the field's edge.

## Phase 50: Grass like grass, rocky mountains, real trees and wood, smoother frames
- Grass (`world.js grassField` `follow`): in the Sanctuary a 56 m field of blades follows the camera, each blade fixed
  in the world (the tile repeats), standing on a baked height/grows-here texture (`groundTexture`); even density
  everywhere you walk, fuller blades, lighter roots, bent aside by the trainer and nearby creatures
  (`setGrassPushers`). Dirt patches halved; the ground photo leans on the meadow's green.
- Mountains: ridges domain-warped with crags (`terrainHeight` beyond 140 m), a denser ground mesh on desktop (340
  segments), rock strata and darker steep faces, and the photo rock kept far out instead of flat paint.
- Trees: broadleaf crowns of 3–5 separate clumps on branches, each tree its own green (`leafCards` `tinted`), barked
  trunks (`battle/wood.js`), shared materials; the far forest spaced so crowns don't merge, with leaf cards on
  Standard too. Leaf and needle cards keep their own normals on both sides (black needle stripes and dark leaf
  patches were back faces lit from inside).
- Wood (`battle/wood.js`): procedural bark and plank textures (grain, knots, seams) on logs, posts, the dock, boats,
  signs (carved lettering), driftwood and the beach pier; photo planks (Poly Haven, new `planks` slot) on High.
- Frames: the Sanctuary draws between its 60 Hz steps (smooth at 120/144 Hz); `perf.js` aims at the screen's own
  refresh rate (`frameTargets`); the mirror water renders only on screen, every other frame; nameplate widths
  cached; fireflies written in place. A graphics change lets the new level settle for 2 s (`perf.settle()`) before
  its frames are judged, so High's shader-compiling first frames don't switch its passes straight off.

## Phase 51: No hitches when models appear; models may be committed
- The owner lifted the "never commit models" rule (2026-11-26). Ash, Iris and May were already committed and Ash is
  the default trainer (phase 49); the files the owner sent again were byte-for-byte the same.
- A Pokémon or trainer arriving used to stall a frame: its first draw uploaded its textures and compiled its
  shaders, and its generated skeleton (`autoRig`) ran in the same task. Now `modelLoader.js` `warmUp` uploads the
  textures one per task and compiles the shaders in the background (`compileAsync`) before the model joins the
  scene; `bringToLife` runs in its own task. Used in the Sanctuary, the Reef, battle fighters (before the battle
  starts) and trainers (`trainer.load({ prepare })`).
- Real-time battles draw between their 60 Hz steps (`realtime.js` `between`), like the Sanctuary, and the chase
  camera glides by time, not by frame: smooth and the same at 60, 120 or 144 Hz.
- Habitat signs stand on two posts at the board's ends; the single middle post ran through the name.
- `perf.js` raises the resolution only after 3 easy seconds in a row (each change resizes the buffers), and the
  Sanctuary's nameplates write their styles only when they change.

## Phase 52: Smooth running, turning and swimming
- The owner saw the Sanctuary jitter when running and turning, and the Reef too.
- Turning while sprinting re-aims the velocity, so the speed dipped under the run threshold and the trainer's
  animation flipped between run and walk every few frames: `rig.js` `trainerState(p, prev)` now has a margin
  (run 5.5 → 4.4 m/s), and the stride's rhythm eases. The simple figure's stride was `sin(t × (6 + speed))`, so
  any speed change jumped its legs: it now adds up a phase.
- The camera's pull-in past trees and rocks and its lift over the ground are eased (`look.js` `approach`: in
  fast, out slowly) instead of jumping; the Reef's camera the same between floor and surface.
- The Reef now draws between its 60 Hz steps (swimmer, creatures, camera), as the meadow does.
- Shadows follow the trainer in whole texels (`world.js` `snapToTexel`, `followSun`): no shimmer.
- Models load in the background from the start, nearest first, one at a time in idle time, and never start
  while sprinting or gliding. `warmUp` no longer uses three.js `compileAsync`, which can throw inside its timer
  (a material without a program) and then never finish, leaving that model as a card for good.
- The loops no longer make garbage or touch the page every frame (pushers, prompt, stamina ring, battle camera).
- F3 (or `?fps`) shows frame times: fps, the slowest frame and the long frames (`battle/frameMeter.js`).

## Phase 53: A ski lift up the mountain, and a paraglider back down
- The owner asked for a ski lift up the mountain and paragliding down to the plaza and round the map.
- `world.js` `LIFT`: the base is at the plaza's east edge (between the warm rocks and the lake), the top on the
  highest summit 190–240 m east (about 58 m up). `terrainHeight` flattens a pad round each station (the raw land is
  `rawHeight`); the forest keeps 9 m clear of the line.
- `skiLift.js`: wooden stations with roofs and bullwheels, steel towers placed by `liftLine` so the chairs ride
  8 m over the land (they come down to knee height at the decks), the haul rope, and instanced chairs going round.
  E at a station rides a chair (`lift` mode, seated pose); Space on the way up jumps off into the paraglider.
- `player.js` `PARA` / `stepParaglide`: opened with Space held while falling 6 m or more up; it flies at 9 m/s and
  sinks 1.1 m/s (W faster, S slower, A/D bank), climbs over the warm rocks, goes anywhere within 300 m, uses no
  stamina and lands by itself. On foot, a trainer landed outside the meadow can walk back in but no further out.
  The short stamina glider stays for low drops.
- `paraglider.js`: the canopy (22 ribbed cells, lines to the harness) inflates, banks into turns and breathes.
  Trainers sit (`rig.js` poses `sit`, `paraglide`), also models with their own clips (`trainer.js` poses them in code).
- The camera pulls back and swings round behind in the air, and the haze thins high up.

## Phase 54: Your own public website: anyone can sign up
- The owner wants a real HTTPS website anyone can open, with a Cloudflare domain and their PC off.
- `POST /api/auth/register` (with `ALLOW_SIGNUP=1`): anyone creates an account (not the owner), at most 5 an
  hour per visitor and 60 in all; the sign-in screen offers "Create an account".
- `SETUP_CODE`: on a public site the owner profile needs the code the setup script prints, so a stranger
  can't claim the app first.
- Fair use for other accounts: `USER_STORAGE_MB` of photos (500) and `USER_PRICE_LOOKUPS` live price lookups a
  day (25; PokemonPriceTracker and eBay refreshes). The owner has no limits.
- `scripts/cloud-setup.sh` with `CLOUDFLARE_TUNNEL_TOKEN`: installs cloudflared as a service for the owner's
  tunnel (its public hostname → `localhost:3000`), opens sign-up and prints the setup code; Tailscale stays
  for the owner (`POKEDEX_TAILSCALE=0` skips it). Behind the tunnel, `TRUST_PROXY=loopback` gives the
  visitor's real address. USER_GUIDE: "Your own website (anyone can sign up)".

## Phase 55: Riding flying Pokémon
- The owner asked to ride flying Pokémon round the map and up and down the mountain, fully animated.
- The creature wheel shows **🪽 Ride** on flyers (`plan.mode === 'fly'`, model loaded). The Pokémon grows smoothly to
  carry the trainer (at least 2.4 m tall, the owner's choice), shrinks back afterwards, and leaves the wander
  simulation while ridden (`c.ridden`).
- `player.js` `FLY` / `stepFlyer` (pure, tested): a throttle (W/S, hovering when slow), A/D bank, Space climbs, Ctrl
  or C dives, Shift boosts; it skims over the land and the lake, lands when slow near the ground (then walks), takes
  off again, a 140 m ceiling and 300 m of air. E gets off; up high, into the paraglider.
- Animated: the mount pitches with the climb and rolls into turns; `creaturePose` / `animate.js` take an `effort`
  (wide fast wing beats climbing or hovering, wings held out to glide when diving or fast); its blinking and flames
  carry on. The trainer sits astride (`rig.js` `ride`, leaning into turns), clip-animated models too.
- Touch: a Dive button while riding; gamepad A climbs, LT dives, RT boosts.

## Phase 56: A free public address with no domain (Tailscale Funnel)
- The owner chose the cheapest hosting: their Oracle Always Free server and a free public address, no domain.
- `cloud-setup.sh` `POKEDEX_PUBLIC=1`: `tailscale funnel --bg 3000` makes the server's `https://pokedex.<tailnet>.ts.net`
  address public (its own certificate, no open ports), opens sign-up and prints the setup code, as the Cloudflare
  tunnel path does. USER_GUIDE: "A free public address, no domain" (Oracle steps; idle reclaim; Pay As You Go).
- Behind a proxy that passes no visitor address, every visitor looks like 127.0.0.1: `auth.js` `visitorKey` drops
  loopback addresses, so the sign-in lockout goes by username only and sign-up by the total (60 an hour) only;
  per-visitor limits stay where a real address arrives.
- A `node_modules` symlink slipped into phase 54's commit (a side checkout's link); removed, and `.gitignore` now
  ignores `node_modules` as a file too.

## Environment limits seen during development
The cloud sandbox could reach only GitHub (including raw files) and the npm registry. TCGdex, eBay,
PokemonPriceTracker, tcgcsv.com and Scrydex were blocked, so those integrations are tested
against local mocks (`tests/helpers/mock-sources.js`) built from their docs and source code. The owner can
check the real services with `npm run check:live`.

## Phase 57: A settings menu: keys, mouse look, graphics and an FPS · CPU · GPU readout
- The owner sent a video of the Sanctuary stuttering. Among other things, they asked for:
  - a settings icon and menu with key bindings and graphics settings;
  - a toggle for FPS, CPU and GPU use;
  - the camera to follow the mouse without clicking, with left-click and drag as a setting.
  The rest of the request follows in the next phases.
- `public/js/game/settings.js` (pure, tested), saved in this browser (`pokedex.gameSettings`):
  - the actions and their default keys;
  - `normalizeSettings`: old or broken settings fall back to the defaults;
  - `bindKey`: a key belongs to one action at a time, two keys at most;
  - `actionFor`/`held`, `keyLabel`;
  - `mouseTurn`: sensitivity, invert Y.
- `settingsMenu.js`: the ⚙ button (or **P**) in the Sanctuary and the Reef opens four tabs:
  - Controls: click a key, press the new one;
  - Mouse: follow the mouse, or left-click and drag; sensitivity; invert;
  - Graphics: quality, resolution (auto or fixed), grass, view distance, shadows, extra effects, frame limit;
  - Performance: the FPS, CPU and GPU lines.
- Mouse look by default: the first key press or click locks the pointer to the view (a browser allows it only
  then). **Esc** frees it, and any dialog gives the cursor back.
- `frameMeter.js`: the readout adds the page's CPU time per frame. Where the browser can time the GPU
  (`EXT_disjoint_timer_query_webgl2`, on most desktop GPUs, NVIDIA included), it adds the GPU's time too. Each shows
  as a share of the frame.
- `perf.js` changes the resolution by itself only on "Auto". `world.setOptions` applies grass, shadows, effects and
  resolution.
- The e2e now:
  - rebinds a key, turns the readout on and tries mouse look;
  - steps a second card of the same Pokémon aside before meeting one (two Voltorbs stood together, and E met the
    other).

## Phase 58: Smoother frames, and grass over the whole meadow
- The owner's video showed repeated frames (the game falling behind the screen), a one-frame camera jump, and grass
  only round the middle of the map.
- **Stalls removed:**
  - three.js's shader error check made the browser wait for each new shader. It is now off for players
    (`shaderChecks`) and stays on in tests and with `?debug`.
  - `precompile` compiles every shader at the start, including those of hidden things (paraglider, glider, lift),
    so nothing compiles when it first appears.
  - The lake mirror is drawn every frame, not every other one: alternating heavy and light frames judder.
- **Resolution changes settle (`perf.js`):** a change needs at least 5% difference, at most one comes every
  4 seconds, and more pixels come back only after 5 easy seconds. Each change resizes the buffers, and a see-saw
  shows as a stutter.
- **Less main-thread work:**
  - Pokémon out of view aren't animated;
  - no model loads while riding, gliding, paragliding or on the lift;
  - `world.setOptions` redoes the level only when a graphics choice changes (a key rebind no longer recompiles
    everything).
- **Camera:**
  - A frame time below zero could happen on the first frame (the browser's frame time can come a moment before the
    setup's clock reading). That pushed everything drawn between steps far off after a teleport. It is now clamped
    at 0 in the Sanctuary and the Reef.
  - The camera no longer pulls in for trees far below it when flying.
- **Grass everywhere it is green:**
  - The grass reads the ground from the terrain mesh itself (`meshGroundTexture`, no extra load time). It grows
    over the whole land, but not in water, on sand, on the plaza, or on rock and snow.
  - A second ring of bigger, simpler blades (22–86 m, lighter roots so no dark specks) carries it to the distance.
  - The HD ground breaks up the photo texture's repeats (a second rotated sample chosen by noise) and paints
    lusher and drier meadow patches, so the land reads as a field from the air too.
- The renderer can't be timed on a real graphics card here: the ⚙ Performance readout (Phase 57) shows the CPU and
  GPU share on the owner's PC.

## Phase 59: A sky drop, a power dive, hands that hold on, and no stiff arms
- The owner asked for a way to fly down from the sky (both a sky drop and a mount power dive), hands that
  touch the paraglider's handles and the Pokémon they ride, and no Pokémon with stiff arms.
- **Sky drop** (`player.js` `SKY`, `startSkyDrop`, `stepSkydive`; G, or Y on a gamepad):
  - up 300 m over where you are, then a freefall at up to 50 m/s belly down (72 m/s head down with the dive key);
  - W tracks forward, A/D turn, S spreads out;
  - Space opens the paraglider, and it opens by itself 45 m up;
  - the trainer lies belly to the wind (`rig.js` `skydive`, turned about the hips), and the camera looks down.
- **Power dive** (`stepFlyer`): holding dive on a flying Pokémon builds into a steep dive (up to 30 m/s down,
  60% faster), and the descent is held to what the height allows, so it pulls up by itself.
- **Hands:**
  - `rigDriver` has two-bone arm IK (`reachArm`): the hand on its target, the elbow turned down and out. Rigs
    without hand bones (autoRig's Ash, Iris, May) use a point fixed in the forearm's frame.
  - The paraglider has brake lines and handles (`paraglider.js` `HANDLES`); the inside handle comes down in a turn.
  - Riding: the seat and both hand holds are found once on the Pokémon's back (a ray down onto its body).
  - The built-in figure's arms now hinge at the shoulder and point at what they hold.
- **No stiff arms:**
  - `creature/armSwing.js`: on a Pokémon moved by its own clips, arms the clips leave still (turning less than
    0.12 rad) sway standing and swing walking. It never adds up when a clip doesn't set them; the Sanctuary now
    runs it after the mixer.
  - Procedural arms sway more, not mirrored, and swing up with each hop.
- Tests: `tests/sky.test.js` covers the freefall, the power dive, the poses, IK within 1 cm (with and without hand
  bones) and the arm overlay. The e2e does a sky drop.

## Phase 60: A stylized, immersive Sanctuary: forests, grass everywhere (Quaternius nature pack)
- The owner wanted grass covering everything, trees filling the map like a forest, and a cleaned-up video-game
  look. They supplied Quaternius' Stylized Nature MegaKit (Standard, CC0) and approved a mock-up rendered in the
  real game before the build.
- `scripts/build-sanctuary-nature.mjs` packs the 24 models used into one GLB (2.8 MB: shared textures once,
  quantized vertices, WebP textures; the see-through texels take the leaf colour so far crowns don't frost).
  `scripts/bake-sanctuary-nature.mjs` bakes each tree from 8 directions × 4 elevations into a far-view atlas.
- `sanctuary/natureLayout.js` (pure, tested): ~3,200 trees in clumps over most of the land (meadows between,
  pines up the slopes, the odd twisted or dead tree), bushes, ferns, plants and mushrooms under them, rocks,
  stepping-stone paths from the plaza, and grass clumps worked out per 16 m cell. Nothing on the plaza, lake
  shore, lift line or pads, or the habitats' middles.
- `sanctuary/nature.js`: trees within 90 m (55 m on Standard) are the models, beyond that baked cards; plants
  within 120 m; grass clumps within 60 m, filled as you go (every 6 m). Leaves and grass sway. One draw per model
  part. The trainer walks round trunks and big rocks (`world.natureSolid`). The habitats' old trees are drawn as
  pack trees (same spots and collision). Basic, or missing files, keep the procedural woods.
- Colour: the owner asked for the orange and purple trees in Quaternius' previews (those are in the paid PRO
  edition). Since the pack is CC0, the build recolours the leafy trees' leaves into autumn-orange and lilac
  variants (`CommonTree_N_Autumn`, `_Lilac`; +60 KB). `groveAt` places them in groves (about 15% and 9% of the
  leafy trees). The owner chose this over a photo-real Poly Haven forest after side-by-side renders.

## Phase 61: The Sanctuary on iPhone: ground, mountains, rocks, Pokémon and grass
- The owner's iPhone recording showed a pale grey ground, no mountains (with rocks hanging in the sky where they
  stood), no ground shadows, Mewtwo as a black silhouette and thin grass. Headless renders use Basic graphics,
  so none of it showed there.
- Ground and mountains: one mesh, whose photo-ground shader (`hdScenery.js`) the phone's GPU evidently refused,
  silently (error checks are off for players), so nothing was drawn. The shader now uses 7 photo textures
  instead of 9, 13 texture reads instead of ~25, no textures passed to functions and no `sin()` hash
  (`tests/hdGround.test.js`). `battle/shaderGuard.js` reads whether a material's program built; if the photo
  ground's didn't, the painted ground is used (remembered per device), and `?debug` lists refused shaders.
- Black Pokémon: some game exports (Mewtwo's) have no normals; lit, they shaded as NaN, which Apple GPUs draw
  black. `smoothNormals` (`modelLoader.js`) gives them normals first (battles, Reef and trainers too).
- Things on the ground: trees, rocks and the habitat trees sit on `meshHeight` (the mesh's own triangles; on
  phones it is up to 7 m off the exact height on crags), not on slopes over ~40°, rocks a little deeper.
- Grass: clumps 25% denser and a quarter wider, drawn to 45 m on Standard (60 m on High, as before); the ground under
  them is mostly the meadow's green. The Sanctuary's shadows reach 16 m round you (10 m before).

## Phase 62: iPhone follow-up: no tracers, the whole map to walk, no rocks on the peaks, no black Pokémon
- A second iPhone recording (on High) showed coloured streaks ("tracers") across the sky and the snowy
  mountains, Hop's Zacian ex as a black silhouette, and grey specks on the peaks; the owner also wanted to
  walk the whole map.
- Apple GPUs (`shaderGuard.appleGpu`, a pure `isAppleRenderer` test) now skip High's extra passes
  (occlusion, bloom, mirror water: their half-float buffers came out garbled; 8-bit ones drew black in
  testing) and keep each Pokémon's own glTF materials instead of the converted realistic ones (Zacian:
  metallic, vertex-coloured; the converted material drew black there). Everything else on High stays.
- On foot you can go 290 m out (was 78): the whole forest and the foothills; the Pokémon still live within 78 m.
- No rocks above the snowline (they read as specks floating against the snow).
- Slow devices: the frame-time governor (`perf.js`) ignored every frame over 250 ms and the Sanctuary fed it
  times capped at 100 ms, so a device managing a few frames a second was never helped. Now one long frame
  is still a pause, but long frames in a row count (a second each at most), and under 10 frames a second
  the resolution comes down second by second. Far grass clumps (beyond 40% of the grass distance) are the
  pack's lighter ones: about a quarter fewer triangles. The e2e's High step waits up to 2 minutes for the
  select: CI's software renderer takes seconds per High frame since the forest.

## Phase 63: Smooth and solid: no stutter, a real seat, descend and land, no black blocks in the Reef
- The owner's desktop recording (Windows, NVIDIA, High) showed stutter, the trainer floating over a ridden
  Pokémon, no way to come down when flying or paragliding, and black blocks in the Reef.
- Stutter: the nature refill (`nature.js`) rebuilt every instance in one frame every 6 m of camera movement,
  and cleared its whole grass cache now and then (a 70 ms freeze about every 50 s of flight). Now:
  - grass cells are worked out once (at most 2 a frame, ahead of you) and kept as ready matrices, the oldest
    dropped a few at a time; near trees and plants come from a 32 m grid; every tree's far card is written
    once and the cards inside the near ring fold away on the GPU (one shared far-card program);
  - the sets follow the player (`world.setFocus`), not the swinging camera; only trees within 30 m cast
    shadows (a shadow-only layer); the lake's mirror leaves grass and plants out;
  - when nature loads its shaders build in the background (`compileAsync`) and only its own switches change;
  - resolution changes need two slow seconds in a row and happen at most 3 times a minute; an unchanged pixel
    ratio isn't set again (each set reallocates every buffer);
  - fire Pokémon take a light from a fixed pool (`flames.js flameLights`): the light count never changes, so
    no shader in the scene is rebuilt when one appears;
  - Pokémon models never load while you're in the air, riding or sprinting, even mid-load; card pictures are
    decoded off the main thread and uploaded one a frame; at most 3 catch-up steps after a slow frame.
  - `tests/natureSmooth.test.js` flies 1.5 km frame by frame: never more than 2 new cells or 8 dropped a frame
    (the slowest frame here is about 6 ms; it was 70 ms).
- Riding: the seat is found on the body (rays down the back, past wings, arms, tail and head: `seat.js`)
  and pinned to the bone under it, so the trainer moves with the Pokémon as it flaps, pitches and bobs; the
  mount animates before the rider is placed; the trainer's own hip height; legs astride (`thighOut`).
- Descend and land: the dive key (Ctrl/C, LT, touch Down) descends on the paraglider too (5.5 m/s, flaring
  to a soft touchdown); a new Land key (X, LB, touch Land) brings a ridden Pokémon down to land (it waits
  over the lake) and the paraglider straight down; low on the wing, E lets go. The help line follows the mode.
- Reef black blocks: the light shafts did `pow(vH, …)` with vH a hair below 0 at their rim (MSAA), giving NaN,
  which High's bloom spread into black blocks. Every such `pow` is clamped (Reef, caustics, rim light, lake,
  stadium water), the bloom and final passes zero any NaN/Inf, and zero-length model normals are filled in
  (`tests/stability.test.js`).
- Dry hollows aren't water any more: only the lake (`inLakeWater`).

## Phase 64: Dirt paths and gentle hills
- The owner asked for dirt paths and hills on the map.
- `sanctuary/paths.js` (pure): one layout of worn trails from the plaza to every habitat's sign, the ski
  lift's pad and two trails out into the forest, with a gentle wiggle; `distance`/`mask` lookups (8 m grid).
  Everything uses it: the ground is painted dirt along them (vertex paint and the photo soil layer), a draped
  strip (`pathStrips`, soft edges, photo soil on Standard and High) gives them crisp edges, grass blades and
  clumps, trees, rocks and habitat props keep off them, and stepping stones lie along them.
- `meadowHills` in `terrainHeight`: gentle hills 28–142 m out (up to about 2.9 m, never steeper than about
  18°), only rising, lying down near the lake, the lift, the habitats' middles and the paths.
- `tests/paths.test.js`: every path's line, ends and dryness; hills only rise and stay gentle; nothing on a path.


## Phase 65: A live scanner that works on iPhone, touching cards split apart, a zoom-in code reader
- The owner (iPhone over Tailscale HTTPS): the live scanner showed "Camera on, nothing found"; two touching
  cards came out as one outline; and they asked for something that zooms in to read the card's code.
- **Live scanner** (`scanner.js`, `scan/live.js` pure): detection on a reused ~1024 px frame drawn straight
  from the video (`findCardsIn`, no JPEG round trip), one full-resolution grab only once the cards hold still
  (matched by nearest centre, 6% of a card's width); a 1.2% minimum card size for live frames; status lines
  ("Loading the card finder…", "Found 3 cards · hold still…"); errors to the console; 3 px outlines above
  the video; the camera's own zoom slider where offered, else a digital zoom; `?debug` line. OpenCV and the
  other vendor files are served gzipped (`server/gzipStatic.js`: 10.9 → 3.5 MB) and warmed up on opening.
  `warpCard` copies only the card's part of a big (> 6 MP) photo; temporary canvases are freed (Safari's cap).
- **Touching cards** (`vision/split.js`, pure): an outline is split where a straight seam runs right across
  it, into both ends 3–8% in (past the rounded corners; a picture's frame stops short of the plain border),
  found leaning too and centred on the edge; enough with a clean seam, each card's border line beside it, or
  a card found elsewhere that is one piece's size; never an outline the size of a card found elsewhere, nor
  into pieces much smaller than the other cards (half a card is card-shaped). Split among the candidates,
  before the group rule (a pair lost to its cards' picture frames) and before the neighbour proposals (the
  third of three touching is proposed by the pieces). Cropper: **✂** splits an outline in two.
- **Zoom-in code reader** (`vision/codeStrip.js` pure, `scan/codes.js`): the code line is cut straight out
  of the original photo (perspective map of the card, one cubic resampling, capitals ~32 px), found in its
  window by its text, evened out (CLAHE on the darkest channel); the number is picked out of the line by its
  marks (`numberSpan`: past the boxed regulation mark and set code) and read four ways, digits only; the
  bottom right too (old cards). Sent as `codes`; `findNumber` counts a number only when two or more reads
  agree on it and its total is a real set total; a number only they give never makes 'high' without the
  name agreeing (the M2 lesson). Used by the Add page, the scanner (also turned round) and the benchmark.
  Close-ups are read at up to 3200 px.
- Benchmark (`npm run bench:scan`): new `synthetic-touching` group (the owner's layout, three in a row, a pair
  alone). Touching cards found each on its own 50% → 88% (target 90%: the miss is an outline running over a
  gap onto the next card, not a merge); the other groups unchanged. Cards read correctly 82% (before the code reader) → **93%**,
  numbers read right 59% → 73%, confident but wrong 0, median read 1.6 → 1.2 s. Blurred photos still 0%.
- Tests: `split.test.js`, `codeStrip.test.js`, `scanLive.test.js`, identify (`codes` agreement), e2e (✂ Split,
  an upright hand-held fake camera).

## Phase 66: Sanctuary map v2, planned (waterfalls, climbing, buildings, pathways)
- The owner asked for a map design roadmap: a map of today's Sanctuary, and mockups of a map with
  waterfalls, rock climbing on the mountains, buildings and pathways. Their choices: top-down maps plus
  in-game views; all four kinds of buildings (village, summit lodge, lookouts and ranger post, lakeside
  cabins and dock); the roadmap in the docs and on a shareable page.
- The maps are drawn from the game's own pure functions (shaded relief from `terrainHeight`, `PATHS`,
  `HABITATS`, `planNature`'s 3,093 trees). The proposal's sites were placed on the real heights: the falls on
  the western range's steepest face above the north valley, the river along the valley floor, the village on
  the flat land west of the plaza, the lookouts on `meadowHills`' highest points.
- Mockups: rough prototype meshes (water ribbons and sheets, mist, holds and rope, timber-frame houses, the
  lodge, cabins, dock, bridges, a cobbled road) dropped into the running game, shot from the same camera
  as today's view. Not shipped: the game code is unchanged.
- `docs/ROADMAP.md`: Workstream D (D0 layout; milestones D1 map plan and map screen, D2 river and falls,
  D3 pathways, D4 buildings, D5 climbing, D6 iPhone polish). Images: `docs/screenshots/42-map-*.jpg`,
  `43-map-v2-mockups.jpg`.

## Phase 67: 3D models for the whole collection, and where they are kept
- Asked: where the models are on the server, then "all the Pokémon models, and the location", then
  "just the ones in my collection".
- Battle and Sanctuary models are downloaded one at a time on first use and kept in
  `data/models3d/<form>/<Pokédex number>.glb` (on the cloud server, `~/LLMModel-main/data/models3d`).
- Profile & settings → **3D models**: one button downloads the default model of every Pokémon card in your
  collection (by name, else Pokédex number; copies and printings share one file; 4 at a time) in the
  background (`POST`/`GET /api/battles/models/collection`), then lists each Pokémon's file and size, the
  folder (the full server path for the owner) and the Pokémon the API has no model for.
- Measured the Pokémon 3D API: 1,253 of its 2,302 listed files download (968 of 1,025 regular models;
  the newest Pokémon and most shiny forms are missing), about 686 MB in all. The size cap went from 15 to
  20 MB, as Zygarde's 718_3 forms (15.7 MB) and Lugia (15.0 MB) were at or over the old one.

## Phase 68: a backup source for the 3D models the Pokémon 3D API lacks
- Spidops showed "The 3D model isn't available (404)": the Pokémon 3D API lists 56 regular models (mostly
  #850+) and 875 shiny ones whose files aren't there. The owner asked to look in Nostalgia64's Pokémon
  Champions catalogue as a backup.
- `server/models3d.js`: on a 404 it remembers the file as missing (a week, `missing.json`) and looks the same
  form up in the backup (its sitemap, then the Pokémon's page, whose game id must match the Pokédex number),
  downloads the `.glb` from Nostalgia64's CDN into `data/models3d/backup/`, and serves it at the same address,
  so battles, the Sanctuary and 3D Pop-out need no change. `MODELS3D_BACKUP_URL` (empty = off).
- The collection download shows where each model came from; a Pokémon in neither source is under "No 3D
  model yet" (it fights as its card), not a red error. Checked live: Armarouge and shiny Pawmot come from
  the backup, Spidops is in neither; a real Champions model (rigged, 17 clips) battles upright at its size.

## Phase 69: Spidops made in Blender, and every card image in one ZIP

- **Spidops** was in neither the Pokémon 3D API nor the backup, so it fought as its card. It's now built from
  code in Blender (`tools/blender/spidops.py`, run with the `bpy` module), traced to the official art with a
  pixel-aligned orthographic render and overlays, and reviewed by screenshot before any GLB: a khaki helmet
  with a green face mask (the same on both sides, bolts on each), navy eye sockets with sleepy white crescents,
  a curled green beard, khaki and green bamboo-banded limbs (left arm raised high, right arm out, four legs and a
  khaki centre foot), a grey-pink four-segment belly, ink outlines (inverted hulls), and a flat web with filled
  corners strung between the hands and a foot. Idle, Attack and Faint. 1.5 MB.
  The web is single faces, each strand a hair in front of the last: coplanar overlaps render black.
- Models made for this app ship in `public/assets/models3d/<form>/<file>` and are used when neither source's
  copy is on disk (`bundledDir`); `Models3D.file()` serves any copy already on disk without the model list.
  Profile → 3D models shows them as "Made for this app". The tests' "in neither source" Pokémon is now Tarountula.
- **Profile & settings → Card images**: a job gets the official picture of every card in the collection the
  server doesn't have yet (one per official card, 4 at a time), lists unlinked cards and pictures no source
  has, then `GET /api/cards/images.zip` streams them as one stored ZIP by set (`server/zip.js`, no dependency).

## Phase 70: Download my collection (card data, pop-out pictures and 3D models in one ZIP)
- **Profile & settings → Download my collection** (`server/collectionExport.js`, routes in `app.js`): a job gets,
  for each official card, its picture, its full official record (TCGdex or the dataset, via `battle.js`'s
  `rawCard`, kept a week in `data/card-data/<key>.json` with the chosen model) and its Pokémon's 3D model.
  The browser then draws each card's **flattened 3D Pop-out picture** (`public/js/exportPopout.js`: the gallery
  tile on one transparent PNG: aura, pedestal, sparkles, the card tilted strip by strip, the model picture or
  diorama/prepared scene) and sends it with its "recipe", so it's redrawn only when what it shows changes.
  `GET /api/export.zip`: `README.txt` plus `Set (CODE)/number Name/` with `card.json`, `official.*`,
  `popout.png`, `model.glb`. Unlinked cards and anything missing are listed in the README and the panel.
- `server/zip.js` takes in-memory entries and switches to **ZIP64** past 4 GB / 65 535 files (a model is
  copied into every card's folder); checked with Python's zipfile and Info-ZIP.
- Gallery fix: a big card picture stretched its 3D Pop-out tile (`aspect-ratio` boxes grow to fit their
  content); `min-height:0` on `.card-img`. The tests' 63×88 pictures never showed it.

## Phase 71: a smoother Sanctuary (fewer triangles, smaller textures, no double ground shader)
- The engine comparison (three.js WebGL and WebGPU, Babylon.js, PlayCanvas, same scene) showed the gap was
  settings, not the engine: kept three.js. This phase is the smoothness half; an Ultra level comes next.
- `npm run bench:3d` (Playwright): a fixed walk through the Sanctuary and a swim in the Reef, printing median,
  p99 and slowest frame, 1% low, draws and triangles. Standard, 640×360, SwiftShader: about 2.8–3.5 M
  triangles a frame before, 2.2–3.0 M after; frames about 10% faster there.
- Nature (`nature.js` `blockedSet`): sets over 24k triangles go per 64 m block with their own bounds, so
  three.js culls them in the view, the mirror and the sun's shadow map (all the rocks were drawn into the
  shadow map every frame). Stepping stones (480k triangles over the whole map) only within the plants' distance.
- Grass blades behind the camera are skipped in the vertex shader (`viewCone.js`, tested at every pitch).
- Phones, iPads and small machines load 512 px photo textures (`halfTextures`): 32 MB instead of 128 MB.
- Every nature material's shaders are compiled before the nature shows (`warmGroup`), not when a far plant
  first appears. The F3 readout adds the "1% low".
- Fix: the photo ground's shader was patched twice when High was switched on while it loaded
  ("'aLayers' : redefinition"), so the painted ground showed instead (`hdScenery.js` loads once).
- Not done: KTX2 textures (building the Basis encoder was not allowed here; the half-size copies stand in)
  and a cached shadow map (the culled shadow pass took most of its cost; animated Pokémon need it every frame).

## Phase 72: bulk scanning (add by card number, set mode, quicker reading)
- Asked: scan hundreds of cards faster and match them by their card ids, with the official picture.
- **Type or paste card numbers** (Scan page): one card per line, `PAL 66`, `PAL 066/193 x3 rev`, `sv02-066`,
  `SV2a 100`, `151 25/165`, `Paldea Evolved 66`, `Pikachu PAL 66`, up to 500 lines (`server/codeLookup.js`,
  `POST /api/identify/codes`). Exact lines come in ticked with their official picture; several fits → choose; lines
  not found stay in the box. A typed name that disagrees with the number never picks a card.
- **Set mode** ("All these cards are from"): the set's checklist pictures are hashed once (`scan/setMode.js`,
  `scan-image?small=1`), each card's artwork is ranked against the whole set, and `/api/identify` gets a `setHint`
  that stands in for the code and total but never makes a match 'high' on its own (the name, or a code or total
  actually read, must agree). Number + picture agreeing confirms; the picture alone only suggests (`setModeVerdict`).
- **Quicker reading:** a quick first pass (5 reads) trusted only when the name read agrees (`nameChecked`); otherwise
  the full pass reuses its identical reads. An OCR worker pool (`ocrPoolSize`: 1 on phones, 2, or 3 on 8+ cores) reads
  the cards of a photo in parallel, added in photo order; the tray redraws at most once a frame; 1000 cards a session.
- Measured (same browser, old and new alternating, 98 cards): per card 156 s → 151 s (clear reference photos about 30%
  faster); photos with 3+ cards 111 s → 71 s with 2 workers; correct 91 → 92; confident but wrong 0 → 0.
  `bench:scan --app` (new) times the Scan page's own pipeline: 93–94% correct, 0 confident but wrong.
- Problem hit: the first quick pass matched a sleeved Punk Helmet as another card with 'high' (092 read as 032, no
  name read); fixed by the name check above.
- Distance test (real faces shrunk into a 4K frame, the live finder and reader): reads every card down to ~380 px card
  height (about 70 cm with a 4K iPhone camera, 35 cm at 1080p); below that the finder's minimum size (1.2% of the view)
  drops them at 1×, and at 2× zoom the print is too small to read.


## Phase 73: map editor plan (roadmap only)
- `docs/ROADMAP.md` gains Workstream E, a Halo Forge-style map editor for the owner: E1 Sanctuary object editor
  (stored edits over the generated map, owner-only routes, undo/redo, per-block budget), E2 battle arena editor,
  E3 terrain, paths and water, E4 extras. Nothing built yet.

## Phase 74: ✎ Edit map, the owner's Sanctuary map editor (roadmap E1)
- Asked: a Halo Forge-style map editor for the Sanctuary, owner only.
- **What's saved:** only the owner's changes on top of the generated nature (`public/js/sanctuary/mapEdits.js`):
  removed pieces (model + spot, matched within 0.6 m) and added ones (`id`, model, x, z, size, turn); heights come
  from the ground. `server/maps.js`: `/api/maps/sanctuary` (everyone reads, `canEdit` for the owner; the owner saves
  with `baseVersion`, 409 when another window saved first), checked models/limits, `data/maps/sanctuary.json` plus
  the 20 saves before in `data/maps/history/`, restore as a new save.
- **The editor** (`forge.js`): a fly camera (right-drag look), a palette of the pack's trees, bushes, plants, rocks and
  stones with pictures rendered from the models, a ghost preview (red when steep, wet, against a trunk or over the
  block budget: 1.3× the busiest generated 64 m block), select by click (`pickAlongRay`), `TransformControls`
  (1 move, 2 turn), Q/E, [ ], Delete, snap, undo/redo, Save, Discard, Earlier saves. Not on touch screens.
- **Nature:** `nature.replacePlan()` rebuilds the lookups, collisions, rocks and far cards for an edited plan (the
  habitats' trees stay drawn-only extras); `modelGroup()` for previews; `world.natureReplace`, `natureBasePlan`,
  `natureWet`, `natureModel`. Every visit draws the saved edits.
- Tests: `tests/mapEdits.test.js`, `tests/maps.test.js`; e2e places a pine, moves it, undoes and redoes, removes a
  rock, saves, and finds both changes after the Sanctuary opens again. Screenshots `47-map-editor*.png`.

## Phase 75: many cards on a table in one photo (and arena editor groundwork)
- Asked: the owner photographed about 50 cards laid out on a table: how many does the scanner find? Keep at it
  until 90% are found. Measured against 50 hand-checked outlines (IoU ≥ 0.75): **0 of 50 before, 46 of 50 (92%) after.**
  (The usual pass looks for a card of at least 3% of the photo; each card there is about 0.5%.)
- `findCards` (`public/js/vision.js`): when a big photo (≥ 1600 px) gives 5 cards or fewer, a second look with
  `MANY_CARDS` (`minArea` 0.003, 1600 px working copy); kept when it finds 6 or more. About a second more, in the worker.
- In that mode only (`detect.js`, `many`): gaps closed at the card's scale, not the photo's; `splitDoubles` cuts outlines
  holding 2 or 3 cards (side by side, overlapping or stacked); neighbour guesses try steps of 1.02–1.34 cards and
  ±3° (cards lie apart), skip bare table (`insideDetail`); `fitCardSize` refits every outline as a card of the usual
  size, scored by `sideAcross`: edge strength across each side only (a structure tensor), so holo patterns and
  pictures, which cross the sides, don't pull outlines off their cards. One-card photos are found exactly as before.
- `bench:scan`: a `many-cards` group (2 synthetic tables of 50 cards, found only, not read) and its target; other groups
  unchanged. The owner's photo stays off the public repo (put it in `data/scan-bench/` to measure it locally).
- Arena editor (E2) part 1, groundwork: `battle/arenaPieces.js` (keep-clear rules for the battle line and camera,
  obstacles from trunks and rocks), real-time fighters bump round obstacles and jump onto rocks, shots stop on them.
  Tests: `tests/manyCards.test.js`, `tests/arenaPieces.test.js`.

## Phase 76: the battle arena editor (E2, the rest)
- Asked: carry on with the plan: E2, custom battle arenas.
- **✎ New arena** (owner only, PokéBattles page): a name and a base (Meadow, Night, Floating, League or Beach; not the
  Reef yet), then the Sanctuary's editor round the field: `sanctuary/forge.js` now takes a `store` (load, save, radius,
  own rule, a total triangle budget instead of per-block, an extra panel; the Sanctuary's is the default, unchanged).
  The battle line and the camera's view are shaded red and refused (`arenaPieces.js` `arenaProblem`, the same rule
  the server checks). Page: `battle/arenaEditor.js` (`#/battles/arena/<id|new>`), drawn by a `BattleStage` with
  `freeCamera` (the editor's fly camera moves it).
- Server (`server/maps.js`): `GET /api/maps/arenas` (everyone), `GET/PUT/DELETE /arenas/:id` (PUT and DELETE owner
  only; 409 on a stale save), one file each in `data/maps/arenas/<id>.json`, ≤ 50 arenas, ≤ 300 pieces, ≤ 500,000
  triangles in all (about 80 big trees: battles run on phones too).
- Battles: "Your arenas" in the Arena list (remembered as `custom`); the world (`buildWorld({ arena })`) draws the pieces
  with the nature pack on every graphics level, on the meadow's land, the beach's sand or a stadium floor; real-time
  battles get `arenaObstacles` (trunks stop everything, a jump clears a rock).
- Tests: `tests/maps.test.js` (arena checks and routes), `tests/battleEngine.test.js`; e2e makes an arena on League,
  is refused on the battle line, places a pine beside the field, saves, and starts a real-time battle with it as an
  obstacle. Screenshot `48-arena-editor.png`.

## Phase 77: shaping the ground and drawing paths (E3, part 1)
- Asked: start on E3 (ground, paths and water for the Sanctuary). Split in two: this is the ground and the paths; the
  lake and ponds come next.
- **Ground brushes** in ✎ Edit map: raise, lower, flatten, smooth, and back to the original; size 3–30 m, strength; one
  stroke is one undo step. Stored as `land` in the map document: how far each point of a 2 m grid moved, in whole
  centimetres, only in the chunks touched (`sanctuary/landEdits.js`, pure; up 40 m, down 12 m). `landKeep`
  (`battle/world.js`) fades changes out round the plaza, the habitats, the lake and the ski lift, whatever a file says.
- **One height for everything:** `sanctuary/landShape.js` works the move out at the land mesh's own points and reads it flat
  across its triangles, so walking (`world.heightAt`), trees, rocks, grass, the Basic woods and the paths all follow
  the ground exactly as drawn, on phones' coarser mesh too. Only the changed part is worked out and uploaded again.
- **Dirt paths:** click points, Enter to finish (`paths` in the document, `drawnLine` smooths them); refused across the lake or
  where steeper than the trainer climbs (`MOVE.maxClimb`), and flagged in the list if the ground is changed under
  one later. Generated trees, plants and rocks make way; the owner's own pieces stay.
- Also fixed: closing the editor without saving left the discarded pieces on screen until it was opened again; the lake's
  rippling light no longer shows in dry hollows, which now have grass.
- Server: `validSanctuaryMap` checks `land` and `paths` (older saves without them still load).
- Tests: `tests/landEdits.test.js`, `tests/maps.test.js`; e2e raises a hill, undoes and redoes, draws a path, saves and finds
  both after reopening. Screenshot `49-map-editor-ground.png`.

## Phase 78: moving the lake and adding ponds (E3, part 2)
- **Water** in ✎ Edit map: 💧 Add a pond (10–50 m across, at most 12), and ✥ Move for the lake (16–50 m) and each pond; a
  click places it, the slider, wheel or [ ] changes its size, ↺ puts the lake back, 🗑 deletes a pond. The ring is blue where
  it fits and red where it doesn't (plaza, habitats, lift, paths, other water, map edge, ground too steep).
- Stored as `lake` and `ponds` in the map document (`sanctuary/waterEdits.js`, pure; checked by `server/maps.js`; older saves
  still load). The level isn't stored: water lies just under the lowest ground round its rim and moves when the bank is
  shaped. The hollow is laid over the ground (`landShape.js` `shape`), so removing water restores the ground exactly.
- **What follows:** swimming (`world.waterAt`), the pier, boat, palms, sign and beach (`moveShore`, `placeShore`), a path to the
  new sign where one can be walked straight there, the shore's Pokémon (`settleCreatures`), travel, the dive to the Reef and back,
  sound and ripples. Trees, rocks and grass make way. The old bed fills in and can be shaped.
- Fixed on the way: the lake's sand was a flat disc hiding half of the water (now a beach draped on the ground); the thick grass read a
  private copy of the baked ground, so it stayed at the old height after an edit (since Phase 77).
- The cloud launcher's test asks the system for a free port: its random one could be 4190, which `fetch` always refuses.
- Ponds have no mirror on High (each would draw the scene once more).
- Tests: `tests/waterEdits.test.js` (water held in on both meshes, ground restored, places refused, shore, creatures),
  `tests/maps.test.js`; e2e adds a pond, moves the lake, saves, and comes up from the Reef in the moved lake. Screenshot
  `50-map-editor-water.png`.

## Phase 79: the Windows game, groundwork (G0)
- Asked: turn the Sanctuary and PokéBattles into an installed Windows game, keep the Pokédex as it is, and plan a small
  Unity prototype to measure before any rewrite. Plan: `docs/ROADMAP.md` (G0–G5); reasons: `docs/adr/`.
- Nothing changes on screen. The land's formulas moved from `battle/world.js` to `sanctuary/terrain.js` and the habitats'
  layout from `habitats.js` to `sanctuary/habitatPlan.js`, both without three.js. Heights compared bit for bit
  before and after on 6,889 points, and again with Phase 78's water rules (`lakeFill`, `landKeep`, `WATER_KEEP_OUT`) moved in.
- `game/gateway.js`: every call the game makes to the server, in one place (before: `fetch` in six files). An expired
  sign-in now also shows the sign-in page from the Sanctuary and the Reef, as elsewhere; a trainer model that can't
  be removed says why.
- Tests: `tests/architecture.test.js` (the layers, following imports), `tests/gateway.test.js` (against the real server),
  `tests/terrain.test.js` (recorded heights).

## Phase 80: the Windows game's own window (G1)
- `apps/windows` (Electron, its own `package.json`): finds the Pokédex on this PC (or its `remoteUrl`, or makes a collection
  of its own), uses the server that's running or starts it, and shows the new `/game.html`. How: `docs/WINDOWS_GAME.md`.
- **Game page:** title screen (Sanctuary, PokéBattles, the Reef, settings, My Pokédex), a loading screen until the world is
  drawn, and a pause menu (Esc, or switching away) that stops all drawing and movement. The pages behind it are unchanged.
- **Sharing one server:** closing the Pokédex used to stop the server under the game. Now each app holds a lease, a lock keeps
  the game out while an update moves `data/`, "Restart to update" waits for the game, and a server whose app crashed ends itself.
- `battle/quality.js` split from `world.js`, so the title can show the graphics level without loading the 3D world.
- Tests: `runtimeLease`, `windowsGame`, `gameShell`; e2e walks the game page (screenshot `51-game-title.png`);
  `apps/windows/test/run.js` drives the real window, on Windows in CI.

## Phase 81: Anthropómorphic, the installed game (G2)
- The owner's choices: the name, the icon (a ball upside down with a skin of deep space, `build/icon.mjs`) and public releases.
- **Installer:** `npm run dist` in `apps/windows` stages only what the game needs (189 MB of the project's 640) and builds an NSIS
  `Setup.exe`: per user, choice of folder, shortcuts; uninstalling leaves the collection.
- **Online:** a raised version on `main` publishes a GitHub release (`release-game.yml`); installed games update when they close.
- **Smooth play:** the loading screen waits for the scenery and the nearest Pokémon; a first-run speed test picks the graphics level;
  the fast graphics card and raw mouse movement are asked for; a graphics driver restart brings the page back by itself.
- Tests: speed test, mouse, updates and staging in Node; the walkthrough loses its graphics card once; `test/installer.js` on Windows.

## Phase 82: contracts another game client can use (G3)
- `/api/v1/game`, read-only: your Pokémon, battle data, the Sanctuary's finished world with the owner's map edits, arenas, and
  the asset list with checksums and licences. Contract, units and the conversion to Unity: `contracts/`; why: ADR 0006.
- The world's layout moved out of `battle/world.js` into `sanctuary/worldPlan.js` (no three.js), used by the game and by the server.
- **Profile → Connected programs:** a key per program, stored hashed, for one profile and this API only; Disconnect ends it.
- `npm run golden` records what the JavaScript rules do (`contracts/golden`, made-up creatures); every test run compares.
- Tests: `gameApi` (real answers against the contract; new dev tools `ajv`, `yaml`), `golden`; the walkthrough compares the API's
  world with the one on screen, and makes, uses and disconnects a key (`52-connected-programs.png`).

## Phase 83: what the owner's recording showed
- The first measurements on the owner's gaming PC: `docs/WINDOWS_GAME.md`. 1% low above 60 at 1440p on High, as wanted; the freezes weren't.
- **Map editor:** picking a piece froze the game for up to half a second, every time: its see-through preview got new materials, so new
  shaders (2 for a rock, 4 for a tree, counted in the browser). Now one per material, kept, built in the background; the second pick builds none.
  The palette's pictures are built and read back without waiting too.
- **F3:** the GPU line stopped for good once the GPU fell five frames behind. It goes on now.
- The stamina ring no longer stands in the middle of the screen while the map is edited.
- Tests: the readout after falling behind, previews keep their materials, warming up for another target; the walkthrough checks the pictures and the ring.
- Released as Anthropómorphic 1.0.1.

## Phase 84: the move to Unity starts with the rules (G4, first half)
- The owner decided: the Sanctuary and PokéBattles move to Unity 6.7 LTS; the benchmark becomes a quality check (ADR 0007, roadmap G4–G10).
- `unity/Anthropomorphic/Packages/com.anthropomorphic.rules`: both kinds of battle, the computer player, all movement, creature sizes and poses, in C# without Unity code.
- Proven the same: every recording in `contracts/golden` (new: `poses.json`), and 2,000 made-up battles (`golden.mjs many`). A new CI job runs both.

## Phase 85: a first piece of the Sanctuary in Unity (G4, second half)
- `unity/Anthropomorphic` can be opened in Unity 6.7: the land, paths, water, nature and habitats from `/api/v1/game`, a trainer, 8 of your Pokémon, one
  real-time battle. It sets itself up on the first opening. `unity/get-project.ps1` downloads and updates it (tested on Windows in CI).
- New C# rules, each with recordings: who lives where and how they wander (`zoo`), bones for models without any (`skeletons`), the trainer's limbs (`trainer`).
- Contract 1.1.0: a model with `?pictures=png` (Unity's reader has no WebP; `server/glbPictures.js`), and a habitat's `ring`.
- Checked without Unity: the game's scripts and URP shaders compile against Unity's published sources, the editor scripts against the signatures there, and the
  client's own types read a real server's answers.
- URP 17.7's volumetric fog is switched off by Unity (`VOLUMETRIC_FOG`), so the distance uses ordinary fog.
- First opening on the owner's PC: the game's code compiled; the set-up script missed a reference to `Unity.RenderPipelines.GPUDriven.Runtime` (Unity keeps
  `GPUResidentDrawerMode` there). Every other package type used was then checked against the assembly it lives in. Unity's warnings about static tables are
  off (`csc.rsp`): they never change, so there is nothing to reset between plays.
- Second opening: the set-up ran and stopped at a nature picture Unity had not read as a texture. Two likely causes, both fixed: those pictures' `.meta` files
  didn't name an importer, and the set-up could start while Unity was still reading files. A picture that still fails is read once more, then the error says what is known.
- Third opening: **it runs** (the owner's screenshot, 2027-01-01). What it showed, measured in the picture: everything in shade nearly black, and the ruins
  brown-black. Unity's ACES curve is harsher than three.js's, so the look uses Neutral with a little more sky light; ruins get pale stone made from the
  cliff picture; wood is lighter; signs' names are bold and fill the board. Set-up version 2: projects make these again by themselves.

## Phase 86: the speed check, and the habitats' furniture in Unity (G5, start of G6)
- **F8 in both games** flies the same 58 seconds past seven places and saves a page: frames a second, 1% low, slowest frame, a picture of each place. The
  path, the sums and the page are rules (`sanctuary/speedCheck.js`, `game/frameStats.js`; `SpeedCheck.cs`) with a recording, so both measure alike.
  PresentMon isn't needed: one key instead of a tool to install.
- A menu entry builds the Unity game and starts it: the Editor slows a game down. 24 unused materials keep the Pokémon models' shaders in the built game.
- **Real furniture** instead of stand-ins: palms, rowing boat, pier, ruined pillars and walls, stone ring, logs, campfire with flames and its own flickering
  light, glowing mushrooms, fireflies, plank signs, the plaza's ring of stones, pollen in the air. Built from blocks, lathe shapes and bent sheets
  (`ShapeBuilder`, `Furniture`), with the same random draws as the web game, so the same pillars stand.
- Checked without Unity: the shape code ran against a small copy of Unity's vector classes; every triangle faces outwards, and the shapes were drawn in a
  browser. Not seen yet: how they, the fire and the fireflies look in Unity. Set-up version 3.
- **All your Pokémon live there**: as their card at first, then the nearest 24 get their 3D model, 6 before you start and the rest while you play (not while you
  run or jump). Names within 14 m. E opens a wheel (follow me, pet, card, battle); 1–8 travel to a habitat, as in the web game.
- **Sounds without sound files** (`SoundMaker`): wind, lake, campfire, birdsong from the trees round you, footsteps on grass and in water. M: on or off.
- Contract 1.2.0: a card's picture with `?pictures=png`, as Unity can't read WebP.
- **Day, evening and night** (T; `Daylight`, `Sky.shader`): the sun, the light from every side, the haze and what water mirrors change together in a few seconds.
  At night a moon, stars, crickets and more fireflies; the campfire and the mushrooms light their surroundings. The web game's sunset photograph has
  houses in it (it only takes light from it), so the evening is made from the day's own clouds (`EveningSky`). Drawn in a browser to check it.
- **Blinking and fire** (`CreatureLife`, `Eyelid.shader`, `Flame.shader`; the names are rules, `Looks`): eyes shut now and then, a Charmander's tail and a Ponyta's mane glow, ripple and throw embers and light.
- **PokéBattles in Unity** (G7): B or the wheel opens a menu (against whom, where, weather, real-time or turn-based, level, computer or a friend).
  `BattleStage` shows any battle (Pokémon, trainers, effects, camera: behind, from the side, round the winner); `RealtimeView` and `TurnView` run the rules on it.
  The Night, Floating and League stadiums are built in code like the web game's (`Stadium`, `Picture`, `Spectators`; `Crowd.shader` makes the crowd jump), far
  from the Sanctuary, with their own light. Weather (`WeatherView`) tints sky, light and haze. Sounds and crowd are made from numbers too.
  Stadiums drawn in a browser to check them; nothing of it seen in Unity yet.

## Phase 87: flying in Unity (G8, first half)
- **Ski lift, sky drop (G), paraglider, riding**: the rules were there (G4a); now they are drawn and played. New in the rules: `SkiLift`, `LiftRide`, `Saddle`
  (getting on and off, where a rider sits), the trainer's four poses in the air, warm air over the warm rocks. New recording: `flying.json`.
- **Hands hold on**: to the brakes, which come down in a turn, or to the Pokémon's back (`ArmReach`). The seat is found on the model's back once and follows the
  bone under it. The mount grows to carry you, its wings work with the flight, and it drifts down if you let go up high.
- In the air the camera stands back and swings behind you, the haze thins and the wind rushes.
- The paraglider leans into a turn. In the web game it leans out of it (`paraglider.js`, `rotation.z = -roll`): not changed there.
- **Arms that hang still** in a Pokémon's own animation now sway and swing (`ArmSwing`, after `armSwing.js`). The last of G6.
- Checked without Unity: lift, wing and arms ran against a small copy of Unity's objects and were drawn in a browser; hands 0 mm from the brakes.

## Phase 88: the Reef in Unity (G8, second half)
- **The Reef's layout stands apart from its drawing** (`reef/reefLayout.js`) and is recorded (`reef.json`): seabed, kelp, rocks, a school of fish, drifting Pokémon.
  The C# rules (`Reef`, `FishSchool`, `Zoo.Drift`) match it.
- **Dive** in the middle of the lake (E): swim, hold Space at the surface to come back. Your Water types swim there; follow, pet, card, battle as on land.
- **Look**: light nets and shafts, a surface seen from below (the sky through a round window, mirrored water around it), red lost with distance, haze by depth,
  kelp that sways, coral that glows, mantas that beat their wings. All shapes are made in code (`ReefShapes`), all sounds too (`ReefSounds`), after Abyssal Garden (MIT).
- **Battles in the Reef**, always in clear water.
- **Colours were darkened twice** in the stadiums, the haze, the sun and the attacks: Unity takes colours as they look on a screen, and those were amounts of light.
- Web game: mantas now swim nose first.
- Checked without Unity: shapes drawn in a browser, shaders through Microsoft's compiler, sounds measured. Nobody has seen it in Unity yet.

## Phase 89: the Tropical Beach in Unity (the last place of G7)
- An island of sand under palms, a rowing boat, driftwood, a pier with a lamp, two bobbing buoys, and the sea breaking on the shore (`StadiumBeach.cs`, `Beach.shader`).
- The sea is the lake's water with its own colours and a swell (`_Sea` in `Water.shader`). The sand is dark and shining where the waves have just been.
- It has the Sanctuary's own sky: day, evening or night (T), not only a day and a sunset as in the web game.

## Phase 90: the map editor and your own arenas in Unity (G9)
- **F6** opens the editor in the Unity game: fly over the Sanctuary, place, move, turn, resize and delete nature, shape the ground with brushes, draw paths, make ponds,
  move the lake, undo and redo, save, and go back to earlier saves. It also makes **arenas for battles**, and the battle menu lists them.
- **The rules stay on the server** (`sanctuary/mapDesk.js`, contract 1.3.0, `/api/v1/game/maps`). The game says what you did; the server says why it can't be, or
  what changed, and only that part of the land is drawn again. Both games save the same map, and keep what the other made.
- **A key only reads unless its owner lets it edit**: "May edit the map and arenas" when making it. Keys made before stay as they were. Arenas are deleted in the web app only.
- **The cover map was painted wrong** in Unity: paths hardly showed, and grass grew on the plaza.
- Checked without Unity: the editor's own code was played against a real server (place, drag, brush, path, pond, lake, save, restore, arenas), and after each save
  the land it showed was the same as a fresh one. The browser walkthrough caught two mistakes in the web app on the way.

## Phase 91: menus, settings and connecting without a key (G10)
- **No key to copy:** the Unity game asks the Pokédex, which opens in the browser with the same code as the game shows; **Connect** there is all.
  (`server/pairing.js`, contract 1.4.0: the secret stays with the game, a code lasts 10 minutes, the key is given once.) Typing in a key still works.
- **Title, pause (Esc) and settings:** picture (High, Balanced, Fast or your own mix), frames, window, mouse, view, sound, names, **your own keys**, and **your
  trainer** (Ash, Iris, May or a model you added: `/api/v1/game/trainers`). Losing the window pauses. In the first seconds of play a slow PC gets an easier picture.
- **Gamepad** on foot, in the air and under water, as in the web game.
- **Installing:** Anthropómorphic → Install the game on this PC builds it and gives it shortcuts and a place under Installed apps. It has the game's icon.
- **[What each game has](UNITY_PARITY.md)**, with what the Unity one doesn't and what is still to decide. Nothing was published.
- Checked without Unity: the settings were played by a script (every choice, keys, broken saves, a slow and a fast PC), the connecting page in a real browser
  against a real server, the installer by the Windows checks.

## Phase 92: the Unity game checks itself
- **Check everything** (Unity's menu, or Esc → Settings): the game plays through all it has in five to eight minutes and saves one page with a picture of each part,
  its speed and its errors. It finds missing shaders (pink), black and empty pictures by itself. Nobody but the owner can see the Unity game, so this is how
  the rest gets fixed: one file instead of hours of looking and describing.
- **Sharpness by itself:** the built game draws fewer points while the graphics card can't keep up, and more again when it can. It asks the card how long it took, so a
  late processor isn't "helped" with a blurry picture.
- **Map editor:** pieces can snap to a grid (0.5, 1 or 2 m), as in the three.js editor.
- Checked without Unity: the flying parts of the check with the real rules on the real land, the page in a browser, the grid in the editor against a real server.
