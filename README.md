# My Pokédex — a personal Pokémon card collection catalog

Catalog the Pokémon cards you pull and the packs, tins, kits and bundles they came from.

*How it's built, on one page:* [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

- **Upload cards one at a time or in batches.** Add as many photos as you like. Each card in a photo is found automatically, **cut out along its own edges and straightened**, even when it's tilted, photographed at an angle or fills the whole photo. Only the card is kept, with transparent rounded corners, so no table or background shows. A photo of several cards (like [`docs/reference/three-cards.jpg`](docs/reference/three-cards.jpg)) becomes several cards. You can even lay out a whole table of cards (50 or so, in rows) and take one photo from above: the scanner takes a second, closer look and finds about 9 in 10 of them. Leave a small gap between cards, and check the outlines before saving. You can fine-tune any outline by dragging its corners in the crop editor.
- **Cards are read automatically.** The app reads the **name**, **set code** and **number** printed on each card (e.g. `PAL 066/193`, or `MEP 060` on promos) and fills them in, then matches the official card, so normally there's nothing to type. You can still correct anything it gets wrong.
- **Optionally record where each card came from.** Upload one or more photos of packs, tins, kits, bundles, Elite Trainer Boxes and so on (or add one without a photo), and link the cards to them.
- **Official artwork when it exists.** Type the set code and number printed at the bottom left of the card (e.g. `PAL` `066/193`), or just the name, and the app finds the card in the free [TCGdex](https://tcgdex.dev) database. If TCGdex has no match or no picture, it checks the open [Pokémon TCG dataset](https://github.com/PokemonTCG/pokemon-tcg-data), which covers every English set. It keeps a local copy of the official image next to your own photo.
- **Rarity, pull chance and price on every card.** Each card shows its rarity (● Common, ◆ Uncommon, ★ Rare, ★★ Double Rare…), an **estimated chance of pulling it from one booster pack**, and an **estimated market price**. The collection page adds up the total value. Prices refresh automatically when you open a card, or all at once with **Update prices**. That also links any card saved without its official card (typed in by hand, or added while offline) and downloads its official image, as long as the name, number and set point to exactly one card.
- **eBay sold prices.** Open any card in your collection to see its **average sold price** on eBay (plus median and range), a **price trend chart** (weekly or monthly averages; the line is **green** where the price went up, **red** where it went down and **yellow** where it stayed about the same, within 2%), the overall direction and rate of change, and **every sold listing** behind those numbers (title with link, sold price, date, condition / grade). Filter by ungraded or graded sales, and remove any listing that isn't really your card.
- **Price history and eBay graded sales.** Every card keeps its own **day-by-day price history** in the database, saved automatically while the app runs, so you build up long-term history for free. With a free [PokemonPriceTracker](https://www.pokemonpricetracker.com/) key, the card page also shows **eBay sales by grade** (PSA 10, CGC 9.5, raw…: count, average, median, range), recent price history from PokemonPriceTracker, and grading population when your plan includes it. The app keeps well inside the free 100 credits a day by itself.
- **Japanese cards too.** Japanese cards are recognised from their printed code ("SV2a 100/165") and their name, read in Japanese. They're found in TCGdex's Japanese database with their official pictures, and tagged **JP** in your collection.
- **Profiles and sign-in.** The first start creates your profile (your existing cards become yours). Add a profile for each person: everyone gets their own collection and settings. Light mode by default, dark mode one click away.
- **Download my collection.** **Profile & settings → Download my collection** makes one ZIP with a folder for each card, by set (`Set name (CODE)/number Name/`): `card.json` (the full official card data: attacks, abilities, weakness, artist… plus what you recorded about each of your copies), `official.png` (the official picture), `popout.png` (its 3D Pop-out picture, the card with the Pokémon stepping out of it, as in the gallery) and `model.glb` (the Pokémon's 3D model, which opens in Windows 3D Viewer or Blender). Tap **Prepare the download**, keep the page open while it draws the pop-out pictures, then **Download the ZIP**. Next time only what changed is redone. A `README.txt` inside lists anything that couldn't be included.
- **Duplicate check.** Before saving, the app tells you which cards you already have (or added twice) and asks **Yes / No** before adding another copy.
- **Smarter recognition.** Each card is marked **Recognized**, **Review needed** or **Unrecognized**, with a progress bar while a batch is read, a "review uncertain cards" view, and **Read again** (which also tries the photo upside down). iPhone HEIC photos are converted automatically. What you type is never overwritten.
- **Physical inventory.** Every copy keeps its own condition (NM–DMG), grade, price paid, storage place ("Binder 2, page 5") and plans (keep / trade / sell). Copies are grouped as ×2, ×3 in the gallery, and listed on the card's page.
- **Gallery views, filters and bulk changes.** Compact, Detailed or sortable Table view; Compact / Comfortable / Large density; filters for rarity, type, variant, language, condition, value, date, graded and duplicates, all combined, plus one-click views (Most valuable, Missing prices, Grading candidates…). Select many cards to move, re-condition, mark for trade, export to CSV or delete (to a 30-day Trash, with Undo).
- **Set completion.** The **Sets** page shows how complete each expansion is, with the full checklist (missing cards greyed out), the estimated cost of the missing cards, and Main / Master / Reverse holo goals.
- **Experimental pre-grading.** Optional: from a front and back photo, the free open-source [Viridian](https://github.com/dylan7077/viridian) engine (MIT, running on your own computer) measures centering and screens corners, edges and surface. The report shows the card in a virtual slab (flip, tilt, save as image), a front/back breakdown per category, close-ups of every corner and edge with the pixels that were counted, a surface map, and a photo-quality check. Reports are saved with each card. *Experimental CV estimate — not professional grading.* Setup: [user guide §6c](docs/USER_GUIDE.md#6c-pre-grade-a-card-experimental).
- **Sanctuary.** Walk a trainer through the meadow among the Pokémon of your own collection, or dive to the underwater Reef where your Water types swim (after the open-source Abyssal Garden). Each lives in the habitat of its card's type, wanders about, and can follow you, be petted, show its card or go to a battle. The owner can reshape the forest with **✎ Edit map** (place, move, turn, resize or remove trees and rocks, raise and lower the ground with brushes, draw dirt paths, move or resize the lake and add ponds; everyone sees the saved map), and make new battle arenas the same way with **✎ New arena** on the PokéBattles page.
- **Connected programs.** For developers: **Profile & settings → Connected programs** makes a key that lets another program, such as a game you are building, read your Pokémon, the Sanctuary's map and the arenas (never prices, notes or photos), until you disconnect it. How: [`contracts/README.md`](contracts/README.md).
- **PokéBattles.** Pick a Pokémon card and it pops out of the card as a 3D model, with its details floating beside it, so you can try its moves. Or pick two and battle with their printed attacks, against the computer or a friend on the same device. Models come from the open-source [Pokémon 3D API](https://github.com/Pokemon-3D-api) and are kept on your computer after the first view (in `data/models3d/<form>/<Pokédex number>.glb`); **Profile & settings → 3D models** downloads the models for every Pokémon in your collection at once and lists where each one is. When the Pokémon 3D API lacks a model, the app looks for it in [Nostalgia64](https://www.nostalgia64.com/assets/pokemon-champions/models/pokemon/)'s Pokémon Champions models instead. Battles are turn-based (as on the cards) or **real-time** (move, dodge and attack at the same time, with keyboard, gamepad or touch), and can be held in the meadow, on a tropical beach or in three stadiums (Night, Floating and League), in clear weather, sun, rain, a sandstorm or snow, or in the owner's own arenas (listed under **Your arenas**: trees and rocks round the field, which get in the way in real-time battles); the stadiums and weather follow the open-source fan game [PokeBrawl](https://github.com/xjoje6/PokeBrawl), rebuilt in this app's own graphics. On **High** graphics, lakes and the sea mirror their surroundings, bright light glows and corners get soft shading.
- **Search any card.** The **Search** page looks up any Pokémon card, not just the ones you own, with its rarity, pull chance and price, and you can add it to your collection in one click.
- **Date added is recorded** for every card and pack.
- **Saved between sessions.** Everything goes into a SQLite database and an image folder on disk, so it's still there after you close the browser or restart the server.
- **Searchable.** Search the whole collection by name, set, number (`066/193`), rarity, type, variant, pack name or notes. You can filter by pack/bundle (or "not from a pack") and by set, or search inside a single pack.

| Add cards: found, cut out, read and matched automatically | Crop editor: drag the corners to fit tilted cards |
| --- | --- |
| ![Add cards](docs/screenshots/02-add-cards.png) | ![Crop editor](docs/screenshots/03-crop-editor.png) |
| **Collection** | **Card: your photo + official image** |
| ![Collection](docs/screenshots/05-collection.png) | ![Card detail](docs/screenshots/06-card-detail.png) |
| **Search any card** | **Rarity, pull chance and price** |
| ![Search](docs/screenshots/10-search.png) | ![Search result](docs/screenshots/09-search-card.png) |
| **eBay sold prices: average, trend chart, listings** | **A promo read from a photo** |
| ![eBay sold prices](docs/screenshots/12-ebay-sold-prices.png) | ![Promo read](docs/screenshots/11-read-promo.png) |
| **Price history & eBay graded sales** | **Duplicate check before saving** |
| ![Price history](docs/screenshots/13-price-history.png) | ![Duplicate check](docs/screenshots/15-duplicate-check.png) |
| **Table view, sortable** | **Select cards and change them together** |
| ![Table view](docs/screenshots/17-table-view.png) | ![Bulk changes](docs/screenshots/18-bulk-select.png) |
| **Set completion checklist** | **Dark mode** |
| ![Set checklist](docs/screenshots/19-set-checklist.png) | ![Dark mode](docs/screenshots/20-dark-mode.png) |
| **Pre-grade: the card in a virtual slab** | **Precision scan: every corner and edge up close** |
| ![Pre-grade slab](docs/screenshots/23-pre-grade-slab.png) | ![Precision scan](docs/screenshots/24-pre-grade-precision-scan.png) |
| **PokéBattles: the Pokémon pop out of their cards** | **The pop-out, step by step** |
| ![PokéBattles summon](docs/screenshots/26-pokebattles-summon.png) | ![Pop out of the card](docs/screenshots/29-pokebattles-pop-out.png) |
| **PokéBattles: battle vs the computer** | **PokéBattles: showcase one Pokémon** |
| ![PokéBattles battle](docs/screenshots/27-pokebattles-battle.png) | ![PokéBattles showcase](docs/screenshots/28-pokebattles-showcase.png) |
| **Pre-grade report (experimental, real Viridian run)** | **Saved slab image** |
| ![Pre-grade report](docs/screenshots/21-pre-grade-report.png) | ![Slab image](docs/screenshots/25-pre-grade-slab-image.png) |

> **New here? Read the [user guide](docs/USER_GUIDE.md)**: every feature, step by step.
>
> **More documentation:** [`docs/CODE_REVIEW.md`](docs/CODE_REVIEW.md) (known issues and improvement plan), [`docs/HISTORY.md`](docs/HISTORY.md) (how the app was built), [`docs/SOURCES.md`](docs/SOURCES.md) (every source, website and API used) and [`MEMORY.md`](MEMORY.md) (handoff notes for the next developer or AI agent).

> The screenshots come from the automated test, which runs against a mock card database, so the "official" images there are flat placeholder colours. In normal use they are the real card PNGs.

## Running it

Requires **Node.js 22.5 or newer** (it uses the built-in `node:sqlite`).

```bash
npm install
npm start            # http://localhost:3000
```

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Where the database (`collection.db`) and images are stored. Back up this folder to back up your collection. |
| `TCGDEX_URL` | `https://api.tcgdex.net/v2/en` | Main card database (cards, images, prices) |
| `TCGDEX_JA_URL` | `https://api.tcgdex.net/v2/ja` | Japanese cards (cards, images, printings) |
| `PTCG_DATA_URL` | `https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master` | Second card source (cards, images, rarities) |
| `TCGCSV_URL` | `https://tcgcsv.com/tcgplayer/3` | Backup price source and pictures (TCGplayer prices and product images) |
| `EUR_USD_RATE` | `1.15` | Dollars per euro, used only when the exchange-rate service can't be reached |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | (not set) | eBay app keys, for automatic sold listings once eBay approves the Marketplace Insights API |
| `EBAY_MARKETPLACE` | `EBAY_US` | Which eBay site to read sold listings from (e.g. `EBAY_GB`) |
| `MODELS3D_BACKUP_URL` | Nostalgia64's Pokémon Champions models | Where to look for a 3D model the Pokémon 3D API lists but doesn't have (mostly the newest Pokémon). Empty turns the backup off. |
| `POKEMONPRICETRACKER_API_KEY` | (not set) | Free PokemonPriceTracker key, for eBay graded sales and extra price history (see below) |
| `POKEMONPRICETRACKER_DAILY_CREDITS` | `100` | Your plan's daily credits. The app never spends more than this in a day. |
| `POKEMONPRICETRACKER_HISTORY_DAYS` | `3` | Days of price history to ask for per card (the free plan allows 3) |
| `POKEDEX_TLS_KEY`, `POKEDEX_TLS_CERT` | (not set) | Paths to a private key and certificate (PEM). With both set, the app also serves HTTPS, which phones need for the live camera in **Scan deck**. Set both or neither: one alone stops the app at start-up. |
| `HTTPS_PORT` | `3443` | HTTPS port, used only when the two TLS paths are set |
| `HOST` | (all addresses) | Address to listen on. The cloud setup uses `127.0.0.1`, so only Tailscale's proxy on the same machine can reach the app. |
| `TRUST_PROXY` | (not set) | Trust `X-Forwarded-*` headers from this proxy ([Express "trust proxy"](https://expressjs.com/en/guide/behind-proxies.html)). The cloud setup uses `loopback` for `tailscale serve`, so HTTPS sign-ins get a Secure cookie. |

### Desktop app for Windows (recommended)

The Pokédex can run like a normal desktop program that keeps itself up to date. Install [Node.js](https://nodejs.org) (LTS) first, then paste this into PowerShell once:

```powershell
irm https://raw.githubusercontent.com/ksotox/LLMModel/main/desktop/install.ps1 | iex
```

This adds a **Pokedex** icon to your Desktop and Start menu. Every time you open it:

1. **It updates itself.** It checks GitHub for the newest merged version. If there is one, it downloads it into `LLMModel-main` in your user folder and installs its packages (or reuses them when they haven't changed). Your collection in `data\` is moved across, and the version it replaced is kept as `LLMModel-main.previous`. If a new version fails to start, the previous one (with your cards) is put back automatically. Before each update `collection.db` is copied to `LLMModel-main.backups\` (the last 10 are kept), and the update is cancelled if your collection can't be moved.
2. **It starts the server.**
3. **It opens the app in its own window** (Edge app mode: no tabs or address bar). Closing the window stops the server.

While the app is open, it checks for new versions every 30 minutes and shows **A new version is ready — Restart to update**. Opening the icon a second time just opens another window.

- **The pieces** live in `%LOCALAPPDATA%\Pokedex`:
  - `Pokedex.exe` is built on your PC from [`desktop/Pokedex.cs`](desktop/Pokedex.cs) by Windows' own C# compiler, so there's no downloaded program to trust. It only starts `launcher.mjs`.
  - [`desktop/launcher.mjs`](desktop/launcher.mjs) is the launcher, and it updates itself along with the app.
  - `config.json` holds the settings, and `launcher.log` records what happened.
- **To use a different app folder,** run `$env:POKEDEX_APP_DIR="D:\Pokedex\LLMModel-main"` before the install command.
- **If something goes wrong,** the icon shows a message, and `launcher.log` has the details. Running the install command again repairs the setup.
- **To uninstall,** delete `%LOCALAPPDATA%\Pokedex` and the two shortcuts. Your app folder and cards stay where they are.

### Anthropómorphic: play it as a game (Windows)

The Sanctuary, the Reef and PokéBattles are also a Windows game with its own full-screen window.

1. Download `Anthropomorphic-Setup-….exe` from the [newest release](https://github.com/ksotox/LLMModel/releases/latest) and open it.
2. Windows may say **"Windows protected your PC"**, because the installer isn't signed. Choose **More info → Run anyway**.
3. Choose a folder (or keep the suggested one), then start **Anthropómorphic** from the Desktop or the Start menu.

![The game's title screen](docs/screenshots/51-game-title.png)

- **Your cards:** with the Pokédex on the same PC, the game uses the same cards and map, and both can be open together. Without it (a friend's PC), it starts a new, empty collection.
- **Graphics:** the first visit to the Sanctuary checks how fast the PC is and picks High, Standard or Basic. Change it any time in **Settings**.
- **Keys:** **Esc** pauses, **F11** switches between full screen and a window.
- **Updates:** a new version downloads while you play and installs when you close the game.
- **To uninstall:** Windows Settings → Apps. Your cards stay: a collection the game made itself is in `%LOCALAPPDATA%\Anthropomorphic`.

It is a free fan-made game, not made or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company.

### Start it with one click (Windows, without the desktop app)

The app folder contains **`Start Pokedex.cmd`**. Double-click it to:
- install the app the first time;
- start it;
- open it in your browser.

Keep its window open while you use the app, and close the window to stop it. Clicking it again while the app is running just opens the browser again.

To get a desktop icon and keep your PokemonPriceTracker key saved, paste these lines into PowerShell once. Put your key in the first line, and change `$app` if your app folder is somewhere else:

```powershell
[Environment]::SetEnvironmentVariable("POKEMONPRICETRACKER_API_KEY", "your-key", "User")
$app = "$HOME\Downloads\LLMModel-main"
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\Pokedex.lnk")
$shortcut.TargetPath = "$app\Start Pokedex.cmd"
$shortcut.WorkingDirectory = $app
$shortcut.IconLocation = "$app\public\pokedex.ico"
$shortcut.WindowStyle = 7
$shortcut.Save()
```

- **The key** is saved in your Windows user settings, not in the app folder, so it is never uploaded anywhere and is kept when you update the app.
- **The shortcut** is a **Pokedex** icon on your desktop with a Poké Ball. Its window starts minimised in the taskbar.
- **Starting with Windows (optional):** press Win+R, type `shell:startup`, and copy the desktop shortcut into the folder that opens.

To check which online sources your computer can reach, run `npm run check:live`. It looks up the three reference cards in every source and prints what each one returns.

To use it from your phone, run it on a computer on your home network and open `http://<computer-ip>:3000`. The **Take photo** button opens the camera.

## How to add cards

1. Go to **+ Add**.
2. *(Optional)* Under **Pulled from**, pick an existing pack, or choose **New pack, tin, kit or bundle…** and upload one or more photos of them.
3. Drop in card photos. Cards are found in each photo automatically. Use **Adjust cards** / **Crop / split** to fix the boxes: draw, drag, resize, delete, *Auto-detect* again, *Split evenly* (e.g. 3 × 1) or *Whole photo*.
4. For each card, type the **set code** and **number** from the bottom-left corner, or the **name**. Matching official cards appear, and if there's exactly one it is selected for you. Set the variant (reverse holo, holo…) if you like.
5. Click **Save**. If the online database can't be reached, the card is still saved with your photo. You can link it later from the card's **Find official card** / **Retry official image** buttons.

## eBay sold prices: two free ways to get them

eBay closed its open sold-listings API in 2025, and scraping eBay breaks its rules (sold searches also require signing in now), so the app supports the two free, allowed routes. Listings are saved with the card either way, so its price history keeps growing.

1. **Copy and paste (works right away).** On a card, open **Add sales from eBay.com**, then click **Open the sold listings on eBay**. That's eBay's own "Sold items" search for the card (e.g. `Voltorb 066/193`). Sign in to eBay if asked, select the results (Ctrl+A / ⌘A, or "Select all" on a phone), copy, and paste them into the box. The app reads each listing's title, price, sale date, condition and link. It keeps only sales of that exact card (same name and number, and the same set total when shown) and skips lots, bundles and other cards.
2. **eBay's official API (automatic).** eBay's Marketplace Insights API returns the last 90 days of sold listings. It's free, but eBay must approve your developer app for it:
   1. Create a free account at [developer.eBay.com](https://developer.ebay.com/) and create a production keyset (App ID / Cert ID).
   2. Apply for access to the **Marketplace Insights API** (a limited-release API; eBay reviews requests).
   3. Once approved, start the app with `EBAY_CLIENT_ID=<App ID> EBAY_CLIENT_SECRET=<Cert ID> npm start` (on Windows PowerShell: `$env:EBAY_CLIENT_ID="…"; $env:EBAY_CLIENT_SECRET="…"; npm start`).
   
   An **Update from eBay** button then appears on every card. Until approval, the app says so and you can keep using copy and paste.

**How the numbers are worked out:** the average is the mean of the sold prices shown (all, ungraded only or graded only). The chart plots the average for each week (Monday to Sunday) or month, and each step is coloured by how it compares with the period before: more than +2% green, more than −2% red, otherwise yellow. The overall trend is a straight line fitted through every sale, so one odd sale can't flip it. Its slope is the rate per week, and its rise or fall over the period, relative to the average price, gives the % change.

## Price history and eBay graded sales (PokemonPriceTracker)

The app already gets everyday prices for free (TCGplayer and Cardmarket via TCGdex and tcgcsv.com). Two things are added on top:

**Your own price history (always on, no key needed).** Each card's price is saved once per day into the database (`price_history` table): when you add it, when you open it, and from a background job that runs a minute after start-up and then every hour while the app is open. Any card not yet priced that day is updated. The **Price history & graded sales** section on a card draws each saved series as a daily chart (green up, red down, yellow flat), with the change since the first day. The longer the app runs, the longer the history.

**PokemonPriceTracker (optional, free key).** Adds eBay sales grouped by grade, its own recent price history and, on plans that include it, population counts.

1. Sign up at [pokemonpricetracker.com](https://www.pokemonpricetracker.com/) (free plan: 100 credits a day, no credit card) and copy your API key.
2. Start the app with the key:
   ```bash
   POKEMONPRICETRACKER_API_KEY=your-key npm start
   ```
   On Windows PowerShell: `$env:POKEMONPRICETRACKER_API_KEY="your-key"; npm start`. The start-up message says `PokemonPriceTracker: on (100 credits a day)`.
3. Open any card. Its graded sales appear under **Price history & graded sales**, with the credits used today and an **Update now** button.

**How the 100 credits a day are kept.** A card costs about 3 credits (1 for the card, 1 for history, 1 for eBay sales).

- **Cached for a day.** A card's data is fetched at most once a day; opening it again uses the saved copy. PokemonPriceTracker only updates daily anyway.
- **No searches when avoidable.** The card's TCGplayer id usually comes free from TCGdex. Otherwise, one small search (up to 3 credits) is made once, and the id is remembered. The search result must match the card's number, set total and set name.
- **Counted per day.** Credits spent are recorded in the database (`api_usage` table), along with the remaining credits PokemonPriceTracker reports, so restarts don't reset the count. Nothing is spent once the day's credits are used up. The saved data is shown instead.
- **A share is kept for you.** The hourly background job refreshes the cards with the oldest data, but it always leaves 30% of the day’s credits unspent, so cards you open yourself can still update.
- **Failures aren't retried all day.** A card PokemonPriceTracker doesn't have, or a failed request, waits a day before being tried again.
- **No double calls.** Two requests for the same card at the same moment share one call.

With 100 credits, that's roughly 30 cards refreshed a day. Every answer is also written into your local price history: PokemonPriceTracker's market price history, plus the average for each grade. Individual eBay sales it returns are added to the card's eBay sold listings.

> PokemonPriceTracker's API layout differs between its docs pages, so the app reads several layouts. If something doesn't show up with your key, the card page shows the error message it received.

## Card dioramas (3D Pop-out)

In 3D Pop-out, a card with its own diorama shows it: the card on a glowing pedestal, with its character bursting out of it.
- **The 27 delivered dioramas** are in `assets/card-effects/` as WebP copies of the delivered PNGs, with `manifest.json`. They were made for the owner's collection, so their ids are the collection's own card ids. On start-up, each is copied into `data/card-effects/`, but only for the card with that id and the same name or card id. Copies 7 and 17, both Armarouge, each keep their own.
- **New cards** get a diorama made for free on this device:
  - **How:** `public/js/dioramaMaker.js` draws it with canvas from the card's official picture. The character is cut out of the artwork with OpenCV's GrabCut. The pedestal, holo frame, ribbons and particles use the card's type colours.
  - **No paid service:** no AI image service or key is involved.
  - **Jobs:** the server keeps one per card (`server/cardDioramas.js`: pending → ready or failed). A card's job is made once per identity. Changing its price or storage never makes it again; relinking it to another card does. A failure waits for **Try again** on the card's page.
  - **When:** the app makes them in the background while it's open and visible.

## Scan a deck (live camera)

**Scan deck** in the top bar scans many cards in one go:
- **On a computer:** with the camera on `localhost`.
- **On a phone:** over HTTPS (see below).
- **From photos:** upload deck photos instead of using the camera.

**Hundreds of cards, fastest first:**
1. **Type or paste card numbers.** Under the camera, in **Type or paste card numbers**, write one card per line: the set code and number from the bottom left of the card (`PAL 66`, `OBF 167/197`), a catalog ID (`sv02-066`), a Japanese code (`SV2a 100`) or a set name (`151 25`). Add `x3` for three copies and `rev` or `holo` for the finish. You can paste a column straight from a spreadsheet, up to 500 lines at a time. **Find these cards** puts each one in the list with its official picture, ticked as checked when the line fits exactly one card. A line that fits several cards lets you choose. A line that isn't found stays in the box to fix.
2. **Scan a sorted pile with the camera.** Pick the set under **All these cards are from**. The app fetches that set's pictures once, then needs only the number off each card. A card whose number and picture agree is ticked as checked. The picture alone only suggests a card, for you to check.
3. **How close?** Each card needs to be about 400 pixels tall in the camera picture. That is up to about 60 cm (2 ft) away with a 4K camera, or 30 cm (1 ft) with a 1080p one. Start closer and move back while outlines keep turning green; `?debug` in the address shows your camera's picture size.
4. **Mixed piles** work as before, just faster: a short first read, the longer one only when it's unsure, and on a computer two or three cards read at once.

How it works:
- **Steady cards only.** Cards are read once they have held still for half a second.
- **No double counting.** The same card seen again is ignored. A session holds up to 1,000 different cards. Add identical copies with **+ Copy**, or a copy with a different finish with **Separate printing**.
- **Printing details.** Each card can record its foil pattern, texture, special stamps and edition. Prices are left blank for these special printings, because catalog prices can't tell them apart.
- **Nothing is saved until you check it.** You confirm the card, its finish and the number of copies first, with **I checked the card…**.
- **Your session survives a reload.** It's kept in this browser until you save or clear it. A save interrupted by a lost connection can be retried without adding copies twice.
- **Picture check.** The camera picture is compared with the official picture of each suggested card using a simple image fingerprint (a perceptual hash, not an AI model). It only flags a disagreement; it never decides on its own.
- **Accuracy so far.** Measured on the test photos only. Accuracy on a real deck, and on an iPhone, still has to be checked.

**Phone camera over HTTPS:** phones only allow the camera on secure pages. The easiest way is the free cloud server below: its Tailscale address is HTTPS already. To serve HTTPS from your PC instead:
1. Get a certificate your phone trusts for the computer's name, for example from your Tailscale tailnet (`tailscale cert`).
2. Set `POKEDEX_TLS_KEY` and `POKEDEX_TLS_CERT` to the key and certificate files.
3. Open `https://<that name>:3443` on the phone (`HTTPS_PORT` changes the port).

## Run it in the cloud for free (works with your PC off)

Your Pokédex can live on a free always-on server instead of your PC. Your PC and iPhone then open it from anywhere, privately, over [Tailscale](https://tailscale.com) (free for personal use). Only your own devices can reach it: nothing is opened to the internet.

**1. Get a free server.** Recommended: an **Oracle Cloud "Always Free"** virtual machine:
- **Size:** up to 4 ARM CPUs, 24 GB of memory and 200 GB of disk, free with no time limit.
- **Sign-up** at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/). It asks for a card to check who you are; Always Free resources aren't charged.
- **Create the machine:** **Create instance**, image **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** (1 CPU and 6 GB is plenty). Keep **Save private key**, then **Create**.
- **"Out of capacity"?** Try again later, or choose another availability domain.
- **Keep it from being reclaimed:** Oracle can take back an Always Free machine that sits idle for a week. Upgrading the account to **Pay As You Go** stops that, and the Always Free resources stay free.
- **Other free options:** a Google Cloud **e2-micro** (1 GB, free in some US regions), or an old laptop left on at home. The setup is the same on any Ubuntu machine.

**2. Set it up (one command).** Connect to the server: in PowerShell, `ssh -i <the key you saved> ubuntu@<the server's public IP>`. Then paste:

```bash
curl -fsSL https://raw.githubusercontent.com/ksotox/LLMModel/main/scripts/cloud-setup.sh | bash
```

[`scripts/cloud-setup.sh`](scripts/cloud-setup.sh) does five things:
1. Installs Node.js 22, plus some swap space on small machines.
2. Installs the Pokédex launcher, the same one the desktop app uses, as a service called `pokedex` that starts with the machine. The service:
   - keeps the app updated from `main`, rolling back a version that won't start;
   - restarts the app if it stops;
   - makes a nightly backup.
3. Installs Tailscale. **Open the link it shows** and sign in.
4. Turns on a private HTTPS address with `tailscale serve`. If it asks, open its link and **enable HTTPS** for your network.
5. Prints your Pokédex's address, like `https://pokedex.tail1234.ts.net`.

**3. Your devices.** Install Tailscale on your PC and iPhone ([tailscale.com/download](https://tailscale.com/download)) and sign in with the same account. Then open the address:
- **iPhone:** in Safari, **Share → Add to Home Screen** gives it an app icon. HTTPS means the camera works for **Scan deck**.
- **PC:** make the **Pokedex** icon open the cloud server instead of starting the app on your PC:

  ```powershell
  $env:POKEDEX_REMOTE_URL = "https://pokedex.tail1234.ts.net"   # your address from step 2
  irm https://raw.githubusercontent.com/ksotox/LLMModel/main/desktop/install.ps1 | iex
  ```

  Running the installer again without that line switches the icon back to the app on your PC.

**4. Move your collection (optional).** On a new server, the first visit creates the owner profile. To bring your PC's cards instead:
1. Close the Pokedex window on your PC.
2. Paste this into PowerShell:

   ```powershell
   irm https://raw.githubusercontent.com/ksotox/LLMModel/main/scripts/cloud-move.ps1 | iex
   ```

[`scripts/cloud-move.ps1`](scripts/cloud-move.ps1) copies your app folder's `data\` to the server over Tailscale, using Tailscale SSH: no keys, and if a link appears you open it to approve.
- **The server's earlier data** is kept there as `LLMModel-main.data-before-move-<date>`.
- **Your PC's copy** isn't changed.
- **Afterwards, use one place:** the PC and the cloud are two separate collections, so pick one.

**Backups.** Every night the server writes:
- a snapshot of the database, the last 14 days kept, in `~/LLMModel-main.backups/nightly/`;
- copies of your photos and pictures in `~/LLMModel-main.backups/files/`.

Those backups are on the same server, so now and then copy them to your PC:

```powershell
scp -r ubuntu@pokedex:LLMModel-main.backups "$HOME\Documents\Pokedex cloud backup"
```

**Settings and checks on the server:**
- **Your PokemonPriceTracker key and other settings:** put `NAME=value` lines in `~/pokedex/pokedex.env`, then run `sudo systemctl restart pokedex`.
- **Is it running?** `sudo systemctl status pokedex`.
- **What happened:** `tail -f ~/pokedex/launcher.log`.
- **To repair or update the setup,** run the setup command again.

## How cards are cut out and read

Both run inside your browser, so your photos aren't sent to any outside service. The tools are served by the app itself: [OpenCV.js](https://docs.opencv.org/) for finding cards and [Tesseract.js](https://tesseract.projectnaptha.com/) for reading text, about 25 MB downloaded once and then cached by the browser.

1. **Find each card:** looks for card-shaped outlines (63 × 88 mm) in several ways at once: by brightness, by edges, by what doesn't look like your table, and by long straight edges (for busy cloths, sleeves and blurry photos). Each side is then snapped onto the card's real outer edge, so the border is never cut off. A card in a clear sleeve is cut out without the sleeve. This runs in the background, so the page stays smooth.
2. **Straighten it:** a perspective correction turns each outline into a flat, upright card picture.
3. **Read it:** OCR reads the name strip at the top (or the second line on Trainer cards) and the set code and number at the bottom left, several times with different image processing.
4. **Match it** (`POST /api/identify`): the server votes across those readings. It fixes typical misreads (a slash read as "7", "0" for "O", a dropped leading zero), looks the card up by set and number, and checks that the name agrees before filling anything in automatically. If it isn't sure, it shows its best guesses and asks you to pick.

Small print in blurry or dim photos can still defeat it. When a card's photo is blurry, has glare on it or is too small, the card says **Retake suggested** with a tip (hold the phone steady, tilt the card away from the light, move closer). You can also type the details as before. A card photographed upside down is turned round automatically.

## Where the numbers come from

| | Source | Notes |
| --- | --- | --- |
| Card details & images | [TCGdex](https://tcgdex.dev), then the [Pokémon TCG dataset](https://github.com/PokemonTCG/pokemon-tcg-data), then TCGplayer's product picture (via [tcgcsv.com](https://tcgcsv.com), or via PokemonPriceTracker when you have a key) | All free. TCGplayer lists every card, including new promos the other two have no picture for. With a PokemonPriceTracker key, finding a promo's picture costs one small search, once. |
| Rarity | The card's own data | Same rarity names as printed on the card. |
| Market price | Always in US dollars: TCGplayer market price via TCGdex, then TCGplayer via [tcgcsv.com](https://tcgcsv.com), then the Cardmarket trend (euros) converted to dollars at the day's [European Central Bank rate](https://frankfurter.dev) | Uses the price for your variant (e.g. reverse holo) when there is one. A converted price says so when you hover over it. Prices change: treat them as a guide, not an offer. |
| Pull chance | Calculated | See below. |

**Pull chance** is an *estimate* for one booster pack:

> chance = (how many cards of that rarity an average pack holds) ÷ (how many cards of that rarity are in the set)

- Commons: 4 per pack. Uncommons: 3 per pack. Reverse holos: about 2 per pack, shared with every common, uncommon and rare.
- Double Rare, Ultra Rare, Illustration Rare, Special Illustration Rare, Hyper Rare and ACE SPEC use the per-pack rates published by TCGplayer from thousands of opened packs. Scarlet & Violet base set, 151, Temporal Forces and Phantasmal Flames use their own studies. Other Scarlet & Violet and Mega Evolution sets use the era average.
- The number of cards of each rarity in a set comes from the Pokémon TCG dataset.
- There's no estimate for older eras or for special sets with a different pack layout (Paldean Fates, Prismatic Evolutions, Black Bolt / White Flare, Ascended Heroes, 30th Celebration, promos…).

Real odds vary by product (booster packs, ETBs, bundles) and from box to box, so this tells you how rare a card is, not what you'll pull.

## Project layout

```
server/
  index.js      start-up (env config)
  app.js        Express routes: cards, packs, lookup, uploads, media, profiles, bulk changes, sets
  auth.js       profiles: password hashes, sign-in sessions, login throttle
  db.js         SQLite schema + queries (search, filters, grouping of copies, trash, stats, users)
  sets.js       set-completion checklists
  battle.js     PokéBattles: attacks, abilities, weakness and Pokédex number from the card's data
  models3d.js   Pokémon 3D API model list + download/cache of .glb models
  collectionExport.js  Download my collection: folder names, card.json, README (the job is in app.js)
  zip.js        streamed ZIP writer (stored, ZIP64 past 4 GB)
  grading/      experimental pre-grading: router (uploads, reports, cleanup) + normalize (answer sanitising)
services/grading/  optional local Python (FastAPI) adapter around Viridian, 127.0.0.1:8765
scripts/grading-*.ps1|.sh  set up (pinned Viridian commit) / start the pre-grading service
scripts/cloud-setup.sh     free cloud server: Node, the launcher as a service (--server), Tailscale HTTPS
scripts/cloud-move.ps1     copy this PC's collection to the cloud server
  catalog.js    combines the sources: search, details, image fallback, market info
  tcg.js        TCGdex client: lookup by set code/number/name, details, prices, image download
  ptcgData.js   Pokémon TCG dataset client (second source, rarity counts per set)
  prices.js     picks the right price for a variant; tcgcsv.com backup prices
  pullRates.js  pull-chance estimates
  identify.js   turns OCR readings into the actual card
  ebay.js       eBay's official sold-listings API + the eBay search for a card
  soldStats.js  average sold price, weekly/monthly trends, matching listings to a card
  setCodes.js   printed set codes (PAL, OBF, PFL…) → TCGdex set ids
  priceTracker.js         PokemonPriceTracker API client + reading its answers
  priceTrackerService.js  daily credit budget, caching, saving into the price history
  scheduler.js  hourly background job: daily price snapshot + PokemonPriceTracker top-ups
public/         no-build frontend (vanilla ES modules)
  js/add.js     upload flow for cards and packs
  js/cropper.js crop / split editor
  js/images.js  cropping + automatic card detection in photos
  js/lookup.js  official-card picker
  js/vision.js  finds cards in photos and straightens them (OpenCV.js)
  js/ocr.js     reads the name / set code / number off a card (Tesseract.js)
  js/ebay.js    eBay sold prices panel: trend chart, listings, reading pasted eBay results
  js/history.js price history chart + PokemonPriceTracker graded sales
  js/views.js   collection (views, filters, bulk bar, trash), packs, pack page, card dialog with copies
  js/search.js  search any card online
  js/sets.js    Sets page and a set's checklist
  js/account.js setup, sign-in, profile page, theme
  js/grading.js Pre-grade page and dialog
  js/gradingReport.js the report: virtual slab, breakdown, precision scan, findings
  js/battles.js PokéBattles page: picker, summon intro, showcase, battle
  js/battle/engine.js  PokéBattles rules (pure, testable)
  js/battle/scene.js   3D stage (three.js): cards, models, attacks, effects; CSS fallback without WebGL
  js/battle/world.js   the meadow, sky, fog and lights; arenas.js lists the arenas and weather
  js/battle/stadiums.js / weatherFx.js  the three stadiums and the weather on screen
  js/battle/postfx.js  High graphics: ambient occlusion, bloom, mirror water; perf.js keeps frames smooth
  js/sanctuary/        the Sanctuary: sanctuary.js (page, 3D), player.js (movement, pure), zoo.js (habitats and creature behaviour, pure), sanctuaryUI.js (wheel, trainer chooser, stamina ring), forge.js + mapEdits.js (✎ Edit map; also the arena editor, battle/arenaEditor.js)
  js/battle/realtime.js / controls.js  real-time battles (pure, testable) and their keyboard, gamepad and touch controls
  js/foilAsync.js / foilWorker.js  foil measurements in a Web Worker
tests/
  api.test.js     API tests (node:test) against mock sources
  market.test.js  pull chances, prices, second source, market API
  identify.test.js  card identification from real OCR readings of the reference photos
  ebay.test.js    sold-price statistics, trend colours, listing matching, eBay API + routes
  pricetracker.test.js  PokemonPriceTracker client, caching, credit budget, price history, scheduler
  memory.test.js  keeps MEMORY.md within its size budget
  auth.test.js    profiles, sign-in, sessions, throttling, who sees what
  collection.test.js  duplicates, grouping, paging, filters, bulk changes, trash, CSV
  sets.test.js    set checklists, goals, missing value
  battle.test.js  PokéBattles data, model forms, model proxy/cache, access
  collectionExport.test.js  Download my collection: data, pictures, models, pop-outs, the ZIP (and ZIP64)
  battleEngine.test.js  battle rules with a seeded random generator
  grading.test.js pre-grading with a mock service: uploads, limits, access, history, cleanup on delete
  grading-utils.test.js  sanitising of the grading service's answers
  desktop.test.js desktop launcher: install, update keeping the collection, rollback, server, update banner API
  fixtures/ptcg   real Pokémon TCG dataset files for a few sets
  e2e/run.js    browser walkthrough with Playwright using docs/reference photos
docs/reference/ the reference photos used for the upload feature and the tests
docs/HISTORY.md full project history
docs/SOURCES.md every source, website, API and library used
desktop/        Windows desktop app: install.ps1 (setup), Pokedex.cs (the exe), launcher.mjs (updates, server, window)
Start Pokedex.cmd  Windows one-click launcher (installs on first run, starts, opens the browser)
MEMORY.md       short handoff notes for the next agent (size-capped by tests/memory.test.js)
```

### API

| Method & path | Description |
| --- | --- |
| `GET /api/auth/state` · `POST /api/auth/setup` · `POST /api/auth/login` · `POST /api/auth/logout` | Sign-in state · create the owner profile · sign in · sign out |
| `GET/PATCH /api/auth/me` · `GET/POST /api/users` · `DELETE /api/users/:id` | Your profile and settings · list / add profiles (owner) · delete a profile (owner) |
| `GET /api/cards?q=&packId=&setCode=&sort=` | Search / list cards (`packId=none` for cards not from a pack; `sort` = `oldest`, `name`, `set`, `value`, `rarity`, `quantity` or `condition`). Filters: `rarity`, `type`, `variant`, `language`, `condition`, `status`, `minValue`, `maxValue`, `addedFrom`, `addedTo`, `graded`, `duplicates`, `unmatched`, `missingPrice`, `gradingCandidates`, `trash`. With `page` (+ `pageSize`, `group=1`) it returns `{ cards, total }` |
| `POST /api/cards/duplicates` | `{ cards }` → how many of each you already own |
| `POST /api/cards/bulk` | `{ ids, action: 'set' \| 'trash' \| 'restore', set: { pack_id, condition, storage_location, status, … } }` |
| `GET /api/cards/export?ids=` | CSV of the chosen cards |
| `GET /api/grading/health` · `GET /api/grading/cards/:id` · `POST /api/grading/cards/:id` · `DELETE /api/grading/cards/:id/reports/:reportId` | Pre-grading service status · a card's reports · new report (multipart `front` + `back`, JPEG/PNG/WebP ≤ 8 MB) · delete a report and its photos |
| `GET /api/maps/sanctuary` · `PUT /api/maps/sanctuary` · `GET /api/maps/sanctuary/versions` · `POST /api/maps/sanctuary/restore/:version` | The Sanctuary map's edits (`{ map, canEdit }`) · save them (owner; `baseVersion` must match, else 409) · the 20 earlier saves (owner) · go back to one (owner) |
| `GET /api/battles/fighters` · `GET /api/battles/cards/:id` · `GET /api/battles/models/:form/:file` | Your Pokémon cards · one card's battle data and 3D forms · a 3D model (downloaded once from the Pokémon 3D API, then cached) |
| `POST /api/battles/models/collection` · `GET /api/battles/models/collection` | Download the 3D model of every Pokémon in your collection (in the background) · its progress, each model's file, and the Pokémon with no model |
| `POST /api/export` · `GET /api/export` · `PUT /api/export/popouts/:key` · `GET /api/export.zip` | Download my collection: prepare each card's data, picture and model (in the background) · its progress and what's missing · save a card's pop-out picture (drawn by the browser) · the ZIP, a folder per card |
| `GET /api/sets` · `GET /api/sets/:lang/all` · `GET /api/sets/:lang/:id[?values=1]` | Your sets with completion · every set · one set's checklist (with missing value) |
| `POST /api/cards` | Add one or more cards: multipart with `cards` (JSON array) and one image per card referenced by `photoField` |
| `PATCH /api/cards/:id` | Edit a card. Changing `tcg_id` re-links it and fetches the official image |
| `POST /api/cards/:id/refresh-official` | Retry downloading the official image |
| `POST /api/cards/:id/refresh-market` · `POST /api/cards/refresh-market` | Refresh rarity, pull chance and price for one card · for every card |
| `GET /api/catalog/cards/:id?variant=` | Any online card with its rarity, pull chance and price |
| `POST /api/cards/:id/photo` · `DELETE /api/cards/:id[?permanent=1]` | Replace photo · move to the trash (or delete for good) |
| `GET /api/packs?q=` · `POST /api/packs` | List · add one or more packs (same multipart format, key `packs`) |
| `PATCH /api/packs/:id` · `POST /api/packs/:id/photo` · `DELETE /api/packs/:id[?withCards=1]` | Edit · replace photo · delete (cards are kept unless `withCards=1`) |
| `GET /api/lookup?name=&setCode=&number=` | Search the online card database |
| `GET /api/cards/:id/ebay?condition=all\|raw\|graded` | Average sold price, weekly/monthly trend and the stored eBay sold listings |
| `POST /api/cards/:id/ebay/refresh` · `POST /api/cards/:id/ebay/import` · `DELETE /api/cards/:id/ebay/:saleId` | Fetch from eBay's API · add pasted listings `{ listings: [...] }` · remove a listing |
| `GET /api/cards/:id/price-history?days=` | The card's saved daily price history, one series per source / grade, with change and direction |
| `GET /api/pricetracker/status` | Whether a key is set, and credits used / left today |
| `GET /api/cards/:id/pricetracker` · `POST /api/cards/:id/pricetracker/refresh[?force=1]` | Saved PokemonPriceTracker data (no credits used) · update it (uses the cache if under a day old, unless `force`; never exceeds the daily credits) |
| `POST /api/identify` | Identify a card from OCR readings `{ names: [...], lines: [...] }` |
| `GET /api/meta` | Pack kinds, variants, known set codes, stats |

## Tests

```bash
npm test             # unit and API tests
npm run test:e2e     # browser walkthrough (Playwright + Chromium: npx playwright install chromium); SCREENSHOTS=1 refreshes docs/screenshots
npm run bench:scan   # how well the scanner finds and identifies cards (--quick: find only; --strict: fail on missed targets)
                     # it includes your own photos from Profile → Scanner tests, if you marked any
```

GitHub Actions (`.github/workflows/ci.yml`) runs all three on every pull request (Linux), plus `npm test` on Windows.
`node scripts/make-scan-set.mjs <folder>` writes the benchmark's synthetic photos to a folder to look at.

The pre-grading adapter has its own Python tests: `.venv-grading/bin/python -m unittest services.grading.test_adapter` (Windows: `.venv-grading\Scripts\python.exe`).

Both suites use local mocks of the online sources (`tests/helpers/mock-sources.js`), so they don't need internet access. The Pokémon TCG dataset mock serves real data files.
