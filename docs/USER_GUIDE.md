# My Pokédex: user guide

A personal catalog for the Pokémon cards you own, and the packs, tins, kits and bundles they came from. Snap a photo, and the app finds each card, cuts it out, reads it and matches it to the official card. It then shows rarity, how hard the card is to pull, its market value, eBay sold prices and a growing price history.

Contents:
1. [Getting started](#1-getting-started)
2. [Finding your way around](#2-finding-your-way-around)
3. [Adding cards](#3-adding-cards)
4. [Your collection](#4-your-collection)
5. [A card's page](#5-a-cards-page)
6. [Packs, tins, kits and bundles](#6-packs-tins-kits-and-bundles)
6b. [Set completion](#6b-set-completion)
6c. [Pre-grade a card (experimental)](#6c-pre-grade-a-card-experimental)
6d. [PokéBattles](#6d-pokébattles)
7. [Searching any card](#7-searching-any-card)
8. [Prices, rarity and pull chance explained](#8-prices-rarity-and-pull-chance-explained)
9. [eBay sold prices](#9-ebay-sold-prices)
10. [Price history and graded sales (PokemonPriceTracker)](#10-price-history-and-graded-sales-pokemonpricetracker)
11. [Updates, backups and your data](#11-updates-backups-and-your-data)
12. [Using it on your phone](#12-using-it-on-your-phone)
13. [Troubleshooting](#13-troubleshooting)
14. [Glossary](#14-glossary)

---

## 1. Getting started

### What you need
- A Windows, Mac or Linux computer with **[Node.js](https://nodejs.org) 22.5 or newer** (choose the "LTS" download).
- An internet connection for looking up cards, pictures and prices. Your collection itself is stored on your computer.

### Install the desktop app (Windows, recommended)
Paste this into **PowerShell** once:

```powershell
irm https://raw.githubusercontent.com/ksotox/LLMModel/main/desktop/install.ps1 | iex
```

A **Pokedex** icon appears on your Desktop and in the Start menu, and the app opens. The first start downloads the app into `C:\Users\<you>\LLMModel-main`, which takes a minute or two.

From then on:
- **Open it** from the icon. It opens in its own window, without browser tabs or an address bar.
- **Close the window** to stop it.
- **It updates itself.** Every time it opens, it installs the newest version first. While it's open, a green bar appears when a new version is ready: click **Restart to update**.

### Other ways to start it
- **`Start Pokedex.cmd`** in the app folder starts the app in your normal browser. Keep its black window open while you use the app.
- **From a terminal** in the app folder, run `npm install` once, then `npm start`, and open <http://localhost:3000>.

### Optional keys
| Key | What it adds | How to set it (PowerShell, once) |
| --- | --- | --- |
| PokemonPriceTracker | eBay sales by grade (PSA 10…), extra price history, and pictures for brand-new promos | `[Environment]::SetEnvironmentVariable("POKEMONPRICETRACKER_API_KEY", "your-key", "User")` |
| eBay developer keys | Automatic eBay sold listings, once eBay approves your app | `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`, set the same way |

After setting a key, close the app and open it again. If it doesn't pick the key up, sign out of Windows and back in.

### Your profile and signing in
The first time the app opens, it asks you to **create your profile**: a username, a display name and a password (6+ characters). Any cards already in the app become yours.
- **Signing in:** each browser stays signed in for 30 days. After 5 wrong passwords, wait 10 minutes.
- **Your name (top right)** opens a menu: **Profile & settings**, **Dark mode / Light mode**, and **Sign out**.
- **Profile & settings:** theme (Light, Dark or Match my computer), display name, password (changing it signs out your other devices), and iPhone photo conversion.
- **More profiles:** as the owner (the first profile), you can add a profile for each person under **Profile & settings → Profiles**. Everyone has their own collection, packs and settings. Deleting a profile deletes its collection.
- **Forgot the password?** There's no reset yet. Ask for help: the profile can be reset from the database without losing cards.

---

## 2. Finding your way around

The red bar at the top has four buttons:

| Button | What it opens |
| --- | --- |
| **Collection** | All your cards, with search, filters, sorting and the total value |
| **Packs** | The packs, tins, kits and bundles you've recorded, and what came out of each |
| **Sets** | How complete each expansion is, with every card you own and still need |
| **Pre-grade** | An experimental condition check of a card from a front and back photo |
| **PokéBattles** | Your Pokémon cards come to life in 3D: try their moves, or battle two of them |
| **Scan deck** | Scan many cards at once with the camera (or deck photos), check each one, then save them. **One card at a time (quick add)**, also opened by **📷 Scan with the camera** on Add cards: hold cards up one by one inside the frame; each is read live (several times if needed, until the readings agree), added with a chime and ticked as checked; show the same card again for another copy. **Type or paste card numbers** adds a list (`PAL 66 x2 rev`, `sv02-066`, `SV2a 100`, up to 500 lines) with the official pictures; **All these cards are from** (set mode) matches cards within one set by number and picture |
| **Search** | Any Pokémon card, including ones you don't own yet |
| **+ Add** | Add cards from photos (or packs) |

Click any card to open its page (see [section 5](#5-a-cards-page)).

---

## 3. Adding cards

Go to **+ Add**.

### Step 1: Pulled from (optional)
Choose the pack, tin, kit or bundle the cards came from, or **Not from a pack / not sure**. To record a new one, choose **New pack, tin, kit or bundle…**, give it a name, and optionally add photos of it.

### Step 2: Card photos
Click **Choose photos** or **Take photo** (on a phone this opens the camera), or drag photos onto the box. You can add several photos at once, and **a photo can contain several cards**: lay them out side by side.

For each photo, the app:
1. **Finds every card** in it, even tilted or photographed at an angle.
2. **Cuts each card out** along its own edges and straightens it. Only the card is kept, with rounded corners and no table or background.
3. **Reads the card**: the name at the top, and the set code and number at the bottom left (for example `PAL 066/193`, or `MEP 060` on promos).
4. **Matches the official card** and fills everything in. You'll see **"Read from the photo — please check it's the right card"** with the match underneath.

All of this happens inside your browser: your photos aren't sent to any outside service. **iPhone HEIC photos** are converted to JPEG first (this takes a few seconds; you can turn it off in your profile).

**While cards are read,** a bar shows **Reading card N of M**. Each card then gets one of these labels:

| Label | Meaning |
| --- | --- |
| **Recognized** (green) | Read and matched to its official card. |
| **Review needed** (amber) | Probably right, or only partly read: check it's the right card. |
| **Unrecognized** (red) | Couldn't be read. Type its details, or click **Read again**. |
| **Checked** (green) | You picked the match or typed the details yourself. |

After a batch, a summary shows how many cards are in each group. **Review N uncertain cards** shows only the ones to check; **Show all cards** brings the rest back. **Read again** (on a card, or for all unrecognized cards at once) reads the card a second time, also upside down in case it was photographed that way. It never replaces anything you typed: it only fills empty boxes, and if it finds a match after you typed, it offers it instead of choosing it.

### If something isn't right
- **The outline is off.** Click **Adjust cards** (or **Crop / split**). In the editor:
  - drag a card's corner handles onto the card's real corners;
  - draw a new box for a card it missed;
  - delete a box that isn't a card (**×**);
  - split a box that holds two cards touching side by side (**✂**): it becomes two boxes, one per card.

  Three buttons help too: **Auto-detect cards** tries again, **Split evenly: N × N** splits a neat grid of cards, and **Whole photo** treats the photo as one card. Click **Apply** when you're done.
- **The wrong card was matched, or none was.** Type the **set code** and **number** from the bottom-left corner of the card (for example `PAL` and `066/193`), or just the name. Pick the right card from the matches that appear. Anything you type is never overwritten by the automatic reading.
- **Variant.** Normal, **reverse holo**, **holo**, **full art** or **promo**. It changes the price and pull chance. The app suggests it (see below).

### The variant suggestion
Under each card's **Variant** box you'll see something like **✨ Suggested: Reverse holo · 85% sure**, with the reasons. Click **Use** to accept it. The app never changes the variant on its own unless the answer is certain.

It combines three things:
1. **Which printings exist.** The online card database lists the printings each card was made in. For example, a common Voltorb exists only as normal or reverse holo. Some answers are certain and filled in for you, marked **certain**:
   - **Full art:** ex Illustration Rares, Special Illustration Rares and Hyper Rares.
   - **Full art:** any card whose number is above the set total (e.g. `190/182`), which makes it a secret rare.
   - **Holo:** "Double Rare" ex cards.
   - **Promo:** promo cards.
   - **Only one printing:** filled in as that printing.

   If a card also exists with a special **Poké Ball or Master Ball pattern** foil, or with a stamp, the suggestion says so. Those you check by eye.
2. **The foil in your photo.** Foil has a fine sparkle texture that printed ink doesn't, so the app compares the area around the attacks with the artwork. A sparkly body next to the art means **reverse holo**; a smooth one means **normal** (or **holo** for rares). Glare on a glossy card can fool a single photo, so it's never more than 85% sure.
3. **Tilt scan (most reliable).** Click **Tilt scan** and take 1–2 more photos of the same card in the same light, tilting it a little left or right each time. On a phone, the camera opens. Foil changes its shine as the card tilts, and ink doesn't, so this tells normal, reverse holo, holo and full art apart. **Add another angle** takes a third photo.

### Step 3: Save
Click **Save N cards**. **If a card is already in your collection** (same card, same variant), or appears twice in what you're adding, a popup lists them and asks **Would you like to add it anyway?**
- **Yes, add anyway** saves everything, so you have another copy.
- **No** saves nothing and outlines the duplicates in amber, so you can remove them and save again.

The date added is recorded automatically. Each card is saved with:
- your photo;
- a local copy of the official picture;
- its rarity, pull chance and price.

**If the internet is down,** the card is still saved with your photo, and it's linked to its official card automatically later.

### Japanese cards
Japanese cards work the same way, and the app recognises them by themselves:
- **Reading:** the bottom-left corner shows a Japanese set code and number, e.g. `SV2a 100/165` (151), `SV4a`, `M1L` or `SV-P` for promos. When the app sees one, it also reads the card's name in Japanese (ビリリダマ). The first time, it downloads a small Japanese reading model (about 2 MB).
- **Finding:** it looks the card up in TCGdex's Japanese card database, with its official Japanese picture. Its printings are included, such as 151's Poké Ball pattern reverse holos.
- **Typing it in yourself:** enter the set code and number as printed (`SV2a` and `100/165`), or the name in Japanese (`ピカチュウ`).
- **In your collection:** Japanese cards carry a black **JP** tag. Type `japanese` or `jp` in the search box to list only them.
- **Prices** come from Cardmarket, which sells Japanese cards, shown in US dollars.
- **No pull chance:** Japanese packs hold different numbers of cards and rarities, so there's no pull-chance estimate.
- **Search page:** use the **Language** box (Any / English / Japanese).

### Tips for good photos
- Use daylight or a bright room, and avoid glare on holo cards (tilt the card slightly).
- Use a plain background that contrasts with the card's yellow border (dark wood works well).
- Keep the bottom-left text sharp: that's what identifies the card.

---

## 4. Your collection

The **Collection** page shows:
- **Totals:** number of cards, unique cards, packs, and the **estimated value** of everything priced.
- **Quick views (chips):** **Most valuable**, **Recently added** (last 30 days), **Missing prices**, **Unmatched cards**, **Duplicates**, **Grading candidates** (raw cards worth $20 or more in near-mint or unknown condition) and **For trade or sale**. Click one again to turn it off.
- **Search box:** type anything, such as a name, set code, number (`066/193`), rarity, type, variant, pack name, storage place or notes. Every word must match.
- **Pack, set and sort:** one pack or bundle (or **Not from a pack**), one set, and **Newest first**, **Oldest first**, **Name A–Z**, **Set & number**, **Highest value**, **Hardest to pull**, **Most copies** or **Condition**.
- **Filters:** rarity, type, variant, language, condition, plans (keeping / for trade / for sale), graded or raw, a price range, a date-added range, owned twice or more, not matched yet, and no price yet. All the filters you set apply together. **Clear filters** resets them.
- **Update prices:** refreshes rarity, pull chance and price for every card. It also links cards that aren't matched yet and fetches missing official pictures.

**Views** (your choice is remembered for your profile):
- **Compact:** picture, name, number, rarity and price.
- **Detailed:** also pull chance, date added, condition, grade, plans and pack.
- **Table:** one row per card with name, set, number, rarity, variant, quantity, condition and value. Click a column heading to sort by it.
- **Density:** **Compact**, **Comfortable** or **Large** tiles.
- **Official / My photos:** shows the official picture or your own photo on each tile. The other one appears as a small inset.
- **3D Pop-out** (the switch next to Official / My photos): each card stands on a glowing pedestal in its type's colour, with sparkles and a frosted panel for its details:
  - **dioramas:** a card with its own diorama shows it: the card standing tall on a glowing pedestal, its Pokémon (or trainer) bursting out of it with elemental effects, and a small copy of the card. The 27 dioramas made for your cards come with the app. Each card you add from now on gets one made automatically on your computer, for free: it appears a little while after you save the card, while the app is open. A card's page shows its diorama, says when it's still being made, and has **Try again** if making it failed (or **Make a 3D diorama** for an older card). The ones made on your computer are simpler than the 27 you were given: they're drawn from the card's official picture, with the character cut out of its artwork, not painted by an AI. The 27 are decorative: the card's real details (HP, attacks, prices) always come from the app's data;
  - a few cards have prepared artwork of the Pokémon bursting out of the card (for now: Ethan's Typhlosion DRI 190, Mega Dragalge ex CRI 104, Mega Slowbro ex PBL 031, Team Rocket's Spidops DRI 020);
  - every other Pokémon card shows its 3D model (the same models as PokéBattles) stepping out of the card. Each Pokémon is drawn the first time it scrolls into view, which can take a moment, and is then saved, so it appears instantly afterwards on every device;
  - Trainer and Energy cards, and Pokémon without a 3D model, stand on the pedestal as they are;
  - it only works with **Official** pictures: **My photos** and **Select** show the plain gallery. Your choice is remembered.
- **Group copies:** several copies of the same card and variant show as one tile with **×2**, **×3**…. Turn it off to see each copy.

The collection loads 60 cards at a time and loads more as you scroll, so large collections stay fast.

**Each tile shows:**
- the card's name, then its set code (red tag) and number;
- its rarity badge (for example ● Common, ◆ Uncommon, ★ Rare, ★★ Double Rare) and its **price**;
- how hard it is to pull ("1 in 23 packs") and the date it was added;
- condition, grade and plans, if set, and the pack it came from;
- **"Not matched yet"** if the card isn't linked to its official card. Open it to fix that.

### Changing many cards at once
Click **Select**, then click the cards you want (or **Select all shown**). A bar appears with:
- **Move to pack…**, **Set condition…**, **Mark as…** (keeping, for trade, for sale) and **Storage…** (for example "Binder 2, page 5");
- **Export CSV:** a spreadsheet of the chosen cards (opens in Excel);
- **Delete:** asks first, then moves the cards to the **Trash**. An **Undo** button appears for a few seconds.

Click **Done selecting** to finish.

### Trash
Deleted cards stay in the **Trash** (button at the top of the collection) for 30 days. There, select cards to **Restore** them, or **Delete for good** (with their photos).

---

## 5. A card's page

Click a card to open its page:
- **Pictures:** your photo and the official card side by side. Click either one to see it full size.
- **Rarity, Pull chance, Market price:**
  - the price shows the low–high range and its source;
  - hover over a converted price to see the original amount (for example "converted from €6.09");
  - **Refresh price** updates it now. Prices also refresh automatically when they're over a day old.
- **Details:** set, number, variant, category, HP, type, pack, condition, grade, price paid (and how its value compares now), storage place, plans, date added and notes.
- **Edit:** change the name, set code, number, set name, variant, pack and notes, and under **This copy**: condition (NM, LP, MP, HP, DMG), grading company and grade, price paid, where it's stored, and your plans for it.
- **Your copies:** if you own more than one of this card, a table lists every copy with its condition, storage place, plans, price paid and value. Click a row to open that copy.
- **+ Add a copy:** adds another copy of the same card, then lets you set its condition.
- **Find official card** or **Change official card:** search and pick the right official card.
- **Retry official image:** appears if the official picture couldn't be downloaded earlier.
- **Replace my photo** or **Add my photo:** a new photo is cut out automatically.
- **Delete:** moves the card to the Trash (with **Undo**).
- **Price history & graded sales:** see [section 10](#10-price-history-and-graded-sales-pokemonpricetracker).
- **eBay sold prices:** see [section 9](#9-ebay-sold-prices).

When you open a card that isn't matched yet, the app tries to match it straight away. You'll see **"Found the official card"** if it succeeds.

---

## 6. Packs, tins, kits and bundles

**Packs** lists everything you've recorded (booster packs, tins, kits, bundles, Elite Trainer Boxes, collection boxes, blisters, booster boxes), with photos and the number of cards from each.
- **Add packs** records one or several at once, with photos. A photo of several packs can be split, as with cards.
- **Opening a pack** shows its cards, a search box for just that pack, and **Add cards from this pack**.
- **Edit pack** lets you rename it, change its type or set, add notes, or **Replace photo**.
- **Delete:** your cards are kept, and become "Not from a pack". You can choose to delete the pack's cards too.

---

## 6b. Set completion

**Sets** shows each set you own cards from, with a progress bar and how many of its numbered cards you have. **Browse any set** opens any English or Japanese set, even ones you haven't started.

A set's page shows:
- **Cards owned, Total cards, Completion, Missing** and **Duplicate copies**;
- **Est. value of missing:** click **Estimate** to price the cards you still need (it looks up each one, so it takes a moment);
- **Goal:** **Main set** (the numbered cards, e.g. 1–193), **Master set** (also the secret rares numbered above that) or **Reverse holo set** (one reverse holo of every card that has one);
- **Filters:** **All**, **Missing**, **Owned**, **Duplicates** and **Missing illustration rares**;
- every card in the set: the ones you own in colour, the missing ones greyed out. Click a card you own to open it, or a missing one to see its price and **Add to my collection**.

Rarities (for illustration rares and the reverse holo goal) are available for English sets.

---

## 6c. Pre-grade a card (experimental)

> **Experimental CV estimate — not professional grading.** It uses computer vision with provisional rules: no trained model, no accuracy guarantee, and it isn't a PSA, BGS or CGC grade. Don't decide on a paid grading submission from it alone.

**What it checks,** from a fresh photo of the card's front and back:
- **Centering:** the border on each side, as left/right and top/bottom ratios (for example `L/R 55/45`). Left/right is the more reliable one.
- **Corners, edges and surface:** possible whitening, wear and scuffs, with an overlay drawn on the card.
- **Photo quality:** sharpness, glare and size. If a photo isn't good enough, the report says **Retake recommended** and shows no overall estimate.

The **experimental estimate** (for example "~8/10") comes from centering and surface only, the lower of front and back. The corner and edge readings are shown for information: on ordinary photos they aren't reliable enough to count.

**How to use it:**
1. Open **Pre-grade** and pick the card (each copy separately), or open a card and click **Pre-grade card**.
2. Choose a **Front** and a **Back** photo: the whole card, straight on, out of its sleeve, on a plain contrasting surface, with no glare. JPEG, PNG or WebP, up to 8 MB each.
3. Click **Analyze both photos**. The report, your original photos and the overlays are saved with that card.
4. **Earlier inspections** lists every report for the card: **View** reopens one, **Delete** removes it and its photos (the card stays).

Reports go with the card: moving the card to the Trash keeps them, deleting it for good deletes them.

### Reading the report
- **The slab:** your card in a virtual graded case, with its name, set, number and the experimental estimate on the label, and a condition word (for example "Near Mint–Mint"). **↻ Flip** turns it over to the back; moving the pointer over it tilts it like a real case. **Flattened** shows your card cut out and straightened; **Original photo** shows the photo as you took it. **Save as image** downloads it as a picture. The label always says it's an experimental estimate and not a professional grade.
- **Grade breakdown:** centering, corners, edges and surface, each with a front and a back score, what was measured, and the areas flagged. **Counts toward estimate** or **Screening only** says whether that category is part of the overall number.
- **Precision scan:** a close-up of every corner and edge, front and back, with its own score. The buttons under each one change the view: **Contrast**, **Inverted** and **Detail** make wear easier to see; **Map** marks the pixels the measurement counted (pink = bright and colourless, possible whitening; cyan = dark spots; white box = the area measured). If the marked pixels are printing (text, symbols, holo) rather than wear, that's a false alarm: the blind corner and edge test can't tell them apart, which is why it doesn't count toward the estimate. **Surface** shows the card with small scratch- or scuff-like features marked in amber (holo patterns show up too).
- **Everything flagged:** one list of every flagged area, worst first, with what was measured.
- **Sold prices by grade:** if you've used PokemonPriceTracker for this card, its saved graded eBay sales are listed next to the raw price, for reference only.

### Setting it up (once, optional)
Pre-grading runs a small separate program on your computer. Without it, the rest of the app works as usual and Pre-grade shows "Grading service offline".

**Windows:**
1. Install **Python 3.10 or newer** from [python.org](https://www.python.org/downloads/). During setup, tick **Add python.exe to PATH**.
2. Install **Git** from [git-scm.com](https://git-scm.com/download/win), if you haven't already.
3. In PowerShell, run:
   ```powershell
   cd C:\Users\kevso.KEVRYZEN\LLMModel-main
   powershell -ExecutionPolicy Bypass -File scripts\grading-setup.ps1
   ```
   This downloads Viridian (the open-source grading engine, MIT license) and its Python packages into the app folder. It takes a few minutes.
4. **With the desktop app:** close it and open it again. It starts the grading service by itself whenever it's set up, keeps the setup through updates, and stops it when you close the window.
5. **Without the desktop app:** start it in a second PowerShell window and keep that window open:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\grading-start.ps1
   ```

**Mac / Linux:** `sh scripts/grading-setup.sh`, then `sh scripts/grading-start.sh`.

The service only listens on this computer (`127.0.0.1:8765`). Your phone can still use Pre-grade, because it goes through the app.

**Back centering:** Viridian measures back centering by comparing with a picture of a clean, perfectly centred card back, which isn't included. Without it, back centering shows "—". You can add your own scan or photo of a well-centred back as `third_party\viridian\data\refs\card_back.jpg`.

---

## 6d. PokéBattles

Pick Pokémon cards from your collection and watch them come out of their cards in 3D.

**Choosing:** open **PokéBattles** and tap one or two of your Pokémon cards (Trainer and Energy cards aren't listed).
- Each card shows whether it has a **3D model** and, when there are several, a **3D form** to choose: regular, shiny, Mega, Gigantamax, Alolan, Galarian or Hisuian. The app picks the one that fits the card (a "Mega Lucario ex" starts as Mega Lucario, a VMAX as Gigantamax).
- With two cards, choose **vs Computer** or **Two players** (you take turns on the same device).

**The summon:** the card drops onto its platform and lands face up. A Poké Ball bounces onto it, glows in the Pokémon's type colour and pops open, and the Pokémon comes out standing on its card, like an AR card scanner. A label floats above it: the card's picture, name, set and number, type and HP, then its attacks, ability and weakness. **Skip intro** jumps straight in.

**One card: Showcase.** Drag to turn the Pokémon around, and scroll or pinch to zoom. Tap one of its attacks to see it used on a practice target and how much damage it would do. Tap its ability to see it power up. **3D form** and **Summon again** replay it.

**The battle screen** fills the whole window (the red menu is hidden until you leave):
- **Top left:** the opponent's name plate. **Top right:** **← Back**, the **Graphics** choice and a full-screen button.
- **Bottom:** your name plate, the message box, and your moves: attacks on the left, abilities and **Rest** on the right (underneath on a phone).
- An attack shows the first line of its card text; tap the small **i** on it to read all of it.

**Two cards: Battle.**
- Name plates show each Pokémon's HP and energy. The message box tells what happens.
- On your turn, pick an attack, an ability, or **Rest**. With **vs Computer** the computer plays the other side; with **Two players** the box says whose turn it is.
- The battle ends when one Pokémon reaches 0 HP. It then asks what's next:
  - **Same battle again:** the same two Pokémon, from full HP;
  - **Different opponent:** back to the list with your Pokémon still chosen; pick a new opponent and press **Battle!**;
  - **Choose both again:** start over.

**The rules** are simple ones made for this app from each card's own data. They aren't the official card game rules (tap **How PokéBattles work** for the summary):
- HP is the card's HP.
- Each side gains 1 energy per turn (up to 6). An attack needs as much energy as its cost shows, and uses it up. **Rest** gives 1 more energy.
- "30+" flips a coin to double. "20×" flips 3 coins: 20 for each heads. An attack with no damage heals 20 (if it mentions healing) or gives 2 energy.
- Weakness and resistance work as printed on the card being hit.
- Each ability can be used once per battle and powers up the next attack by 50%.

**Real-time battles** (pick **Real-time** beside **Turn-based** before you start; needs 3D graphics):
- Both Pokémon move, dodge and attack at the same time. Your camera follows behind your Pokémon, and moving forward always goes towards the rival.
- **Keys:** WASD move · Space jump · Shift dodge · Q, E, right click and F (or 1–4) use the moves shown at the bottom. A second player uses the arrows, K (jump), L (dodge) and U, I, O, P.
- **Gamepad:** left stick · A jump · B dodge · LB, RB, LT, RT moves. **Touch:** the joystick and the Jump, Dodge and move buttons.
- Your moves are the card's attacks, then its ability (a 10-second power-up, once), then a free **Quick Strike**. Attacks cost energy (20 per energy symbol on the card) and wait a moment before they can be used again. Energy refills by itself.
- Fire, Water, Lightning, Psychic, Grass, Dragon and Fairy types throw their attacks; the others lunge in close. Step aside or **dodge** (2 charges, refilling) to avoid them: a dodge can't be hit for a moment.
- Hit in a row and a Pokémon is stunned; the fifth hit in a row knocks it down.
- **Floating Stadium:** fall off the edge and you're out. **League Stadium:** the field closes in after 30 seconds.
- Against the computer, choose **Easy**, **Normal** or **Hard**. A battle lasts at most 3 minutes; then the side with more HP left (as a share) wins.

**Arena and weather** (chosen under your Pokémon before you start, and remembered):
- **Arena** changes the scenery only:
  - **Meadow:** the grass field by the lake (described below).
  - **Night Stadium:** a packed stadium at night, with mown stripes, lit boards, a strip of pink light and a ring of floodlights.
  - **Floating Stadium:** a platform on a pillar over a deep pit, the crowd far below, a giant screen, and a city and mountains behind.
  - **League Stadium:** a stone coliseum on a cool, cloudy day, with flags, banners and a scoreboard tower.
  - **The Reef:** under the sea, among kelp, light shafts, a sunken ship and manta rays. The weather is always clear there.
  - **Tropical Beach:** pale sand in a turquoise sea with foam on the shore, palms that sway and throw their shadows on the sand, a rowing boat, a pier and buoys. In dark mode it is a sunset over the sea.
- **Weather** changes the picture and the battle:
  - **Clear:** no effect.
  - **Sunny:** Fire attacks deal 50% more damage, Water attacks half.
  - **Rain:** Water attacks deal 50% more damage, Fire attacks half.
  - **Sandstorm:** at the start of its turn, a Pokémon that isn't Fighting or Metal type loses 10 HP. It never takes a Pokémon's last 10 HP.
  - **Snow:** Water-type Pokémon take 10 less damage from attacks.
- The move buttons already show damage with the weather counted in, and the computer plans with it too.
- The stadiums and the kinds of weather follow the open-source fan game PokeBrawl. They are redrawn in this app's own graphics, and the weather rules are adapted to card types.

**Good to know:**
- Japanese cards battle too. A card not linked to its official card gets one basic attack (Tackle, 20).
- The 3D models come from the free, fan-made Pokémon 3D API (about 1,000 Pokémon). Each is downloaded the first time it's shown, then kept on your computer, so it opens instantly and works offline next time.
- A Pokémon with no model (or no internet the first time) fights as its card, standing on the platform.
- On a phone, the floating card details shrink to a small tag after a few seconds; tap it to open them again.
- **Graphics** (top right of the battle screen):
  - **High:** the sharpest picture, detailed shadows, and the densest grass and forest, plus:
    - soft shading where things meet the ground and in corners;
    - a gentle glow round the sun, its glint on water, lamps and the Reef's sparkles;
    - lakes and the sea that mirror the trees, palms and sky round them;
    - pines with layers of needles and leafy distant woods.
    If frames get slow, these extras switch off by themselves before the picture gets less sharp.
  - **Standard:** lighter, for phones and older computers (fewer grass blades, a lower resolution).
  - High and Standard also give surfaces their grain, light the scene from the sky, and put soft shadows under rocks and trees.
  - **Basic (fastest):** for computers without a graphics card (virtual machines, remote desktop, missing drivers): no shadows, grass blades, pollen or clouds, at a slightly lower resolution.
  - The app picks a level for your device the first time and remembers your choice.
- **The meadow:** an open landscape outdoors:
  - a blue sky with drifting clouds and a real-looking sun (a pink sunset in dark mode);
  - hills rising to rocky, snow-capped peaks, fading into a blue haze, with mist in the valleys;
  - a small lake with rippling water that reflects the sky and glints in the sun;
  - woods of pines and leafy trees, old stone pillars and walls, rocks;
  - thick grass bending in gusts of wind, patches of flowers, pollen drifting in the air;
  - a dirt battle field with chalk lines inside a ring of cut stone blocks.
- **The battle view** looks across the field from behind your Pokémon and drifts slowly. When a hit lands, the screen flashes and the camera shakes (both turned off if your device asks for reduced motion). An attacker steps back before it lunges; a fainted Pokémon topples over.
- The name plates are frosted glass, and each attack button has an edge in the Pokémon's type colour.
- **The Pokémon models** are the same game-style models as before (the 3D API has no more detailed ones). What changed is how they're lit (sunlight, sky light and soft shadows) and the world around them.

---

## 6e. Sanctuary

Open **Sanctuary** in the top bar to walk among your own Pokémon in the meadow.

- **Who is there:** one of each different Pokémon in your collection. Each lives where its card's type belongs: Water at the lake shore, Grass in the woods, Fire on the warm rocks, Lightning on the open plain, Psychic at the old ruins, Fighting and Metal on the stony ridge, Darkness, Dragon and Fairy in the shady hollow, and Colorless on the meadow round the plaza.
- **How they look:** the nearest ones (up to 24) are shown as 3D models, walking and idling with their own animations where the model has them (otherwise they hop, waddle and breathe); the others stand as their cards until you come close.
- **Paths and hills:** dirt paths lead from the plaza to every habitat, the ski lift and out into the forest, over gentle hills.
- **The forest:** on High and Standard the Sanctuary is a stylized world of forests (with groves of autumn-orange and lilac trees among the green), meadows full of grass and flowers, bushes, ferns, mushrooms, rocks and stone paths (Quaternius' Stylized Nature pack). You walk round tree trunks and big rocks. Lower **⚙ Grass** if the GPU line runs high. Basic keeps the simpler woods.
- **The habitats** each have scenery of their own, and a sign: a grove with ferns and logs, warm red rocks round a fire pit, tall grass on the plain, old ruins and a stone ring, a stony ridge with a cliff, a shady hollow of dark pines with glowing mushrooms and fireflies, and a sandy lake shore with palms, a boat and a pier. You walk round trees, rocks and ruins.
- **Moving:** WASD (or the arrows) to walk, **Shift** to sprint, **Space** to jump. Hold **Space** while falling to open your glider. The camera follows your mouse once you press a key or click (**Esc** gives the cursor back); you can switch to left-click and drag in ⚙ Settings. The mouse wheel zooms. **1–8** take you straight to a habitat. On a phone, use the joystick and the **Jump** and **Sprint** buttons.
- **Gamepad:** left stick walk, right stick look, **A** jump (hold to glide), **B** or **RT** sprint, **X** meet a Pokémon, **Start** trainer, **Select** next habitat. On the wheel, the D-pad picks (up Follow, right Pet, down Card, left Battle) and **B** closes it.
- **Ski lift and paraglider:** the lift's station is at the plaza's east edge, past the warm rocks. Press **E** there to ride a chair up the mountain (and **E** at the top to ride down). On the way up, **Space** jumps off into the paraglider; at the top, walk off the summit's edge and hold **Space**. Anywhere 6 m or more above the ground, holding **Space** while falling opens it. Flying it: **W** faster, **S** slower (sinking less), **A/D** turn, **Ctrl** or **C** descends (a steeper glide), **X** lands (straight down, softly; on a phone **Down** and **Land**, gamepad **LT** and **LB**); low down, **E** lets go for the last few metres. Otherwise it sinks slowly, rises over the warm rocks and lands by itself. It goes anywhere within the mountains, and it doesn't use stamina.
- **Riding a flying Pokémon:** walk up to one (Pidgeot, Charizard, any Pokémon that flies), press **E** and choose **🪽 Ride**. It grows to carry you. **Space** takes off and climbs, **Ctrl** or **C** dives, **W** speeds up, **S** slows to a hover, **A/D** turn, and **Shift** boosts. Fly it round the map and up the mountain. Press **X** to land: it slows, comes down to the ground under you and lands (over the lake it waits until you're over land; **Space** calls it off). Slowing down near the ground lands too; **E** gets off. You sit on its back and move with it as it beats its wings. Up high, **E** jumps off into the paraglider, and your Pokémon flies home. On a phone: the joystick steers, **Jump** climbs, **Down** descends (hold to dive) and **Land** lands. Gamepad: **A** climbs, **LT** descends and dives, **LB** (or D-pad down) lands, **RT** boosts.
- **Sky drop:** press **G** (gamepad **Y**) to be lifted high over the land and fall: **W** glides forward, **A/D** turn, **S** spreads out (slower), **Ctrl** or **C** dives head down (faster). **Space** opens the paraglider; low down it opens by itself. A Pokémon you're riding is let go first. Your trainer holds the paraglider's brake handles, and pulls the inside one down in a turn.
- **Power dive:** riding a flying Pokémon, hold **Ctrl** or **C**: it folds its wings and plunges, faster and faster, and pulls up by itself near the ground. Your trainer holds on to its back.
- **Stamina:** a ring appears when you sprint or glide. When it runs out (it turns red), you walk slowly and can't sprint or glide until it has partly refilled.
- **Water:** you swim across the lake. Your Pokémon stay on land.
- **Meeting a Pokémon:** walk up to it and press **E** (or tap its name at the bottom). A wheel opens:
  - **Follow / Stay:** it comes along with you, or goes back to wandering.
  - **Pet:** hearts, and a happy hop.
  - **Card:** its card, with a **Battle** button.
  - **Battle:** opens PokéBattles with that Pokémon already chosen.
- **Trainer:** **👤 Trainer** changes your trainer's colours (three to choose from). Your choice is remembered.
- **Graphics:** the same High, Standard and Basic settings as PokéBattles.
- **✎ Edit map (owner only):** shape the Sanctuary's forest yourself, like a map editor in a game. Only the owner profile sees the button (top right; not on phones), and it needs Graphics on Standard or High.
  - **Fly:** WASD, **Space** up, **C** (or Ctrl) down, **Shift** faster. Hold the **right mouse button** and drag to look; the wheel flies forward and back.
  - **Place:** pick a tree, bush, plant, rock or stepping stone on the left. A see-through preview follows the mouse (red where it can't go: too steep, in the lake or on the ski lift, against a trunk, or an area that's full). Click to place it. **Q/E** or the wheel turn it, **[ ]** make it smaller or bigger. **Esc** stops placing.
  - **Change:** click any tree or rock (yours or the forest's) to select it. Drag the arrows to move it, **2** for the turning ring (**1** back to arrows), **Q/E** turn, **[ ]** size, **Delete** removes it.
  - **Snap** lines pieces up on a 0.5, 1 or 2 m grid (and turns in 15° steps).
  - **Ctrl+Z** undo, **Ctrl+Y** redo. **Save** (or Ctrl+S): everyone who opens the Sanctuary sees your map. **Discard changes** goes back to your last save; **Earlier saves** keeps your last 20 saves to go back to.
  - Only your changes are saved (`data/maps/`), on top of the forest the game makes; back that folder up with the rest of `data/`.
- **⚙ Settings** (top right, or **P**):
  - **Controls:** change any key. Click the key next to an action, then press the new one (**Esc** cancels). A key does one thing, so taking it for one action takes it off another. **Reset keys** puts them back.
  - **Mouse:** follow the mouse (the default) or left-click and drag to look; sensitivity; invert up and down.
  - **Graphics:**
    - quality;
    - resolution: Auto lowers it a little by itself to keep the game smooth, or pick a fixed one;
    - grass (it grows across the whole meadow; lower it if the GPU line is near 100%) and view distance;
    - shadows and extra effects (High only);
    - a frame limit (a steady 60 can feel smoother than an uneven 100).
  - **Performance:** a readout in the bottom-left corner. It shows:
    - frames a second, the "1% low" (the frame rate of the slowest 1% of frames: far below the average means the game stutters) and the slowest frames;
    - the CPU's time per frame;
    - the graphics card's (GPU) time per frame.

    The CPU and GPU lines each show their share of the frame. If the GPU's share is near 100%, lower the resolution or the grass; if the CPU's is, lower the quality. **F3** shows or hides it all. Some browsers can't time the GPU; the readout says so.
  - Settings are remembered on this device.
- Without 3D graphics, the page lists your Pokémon by habitat instead, each with a **Battle** button.
- **Sound:** wind, birdsong and the lake's water, made live by the app (no sound files). It starts with your first click or key; **M** or the 🔊 button turns it off (remembered).

**The Reef (underwater):** swim to the middle of the lake and press **E** to dive, or use **🌊 Reef**.
- Your **Water-type** Pokémon live here, among kelp forests with light shafts pouring down from the surface, rippling light on the sand, a sunken ship, a stone whale tail, rock arches and floating boulders, a purple grotto of coral and sponges, manta rays, fish schools and bubbles.
- **Swimming:** WASD, **Space** or **E** up, **Ctrl**, **C** or **Q** down, **Shift** to swim fast (it uses stamina). Your ⚙ key settings apply here too. You glide along rocks and the wreck instead of passing through. **F** meets a Pokémon (the same wheel as on land). Gamepad: A up, B down, RT fast, X meet.
- **Back up:** hold up at the surface, or press **⬆ Surface**: you come up in the lake.
- Its sound (a deep rumble, a slow drone, bubbles, chimes and distant whale calls) is after the open-source project Abyssal Garden.

---

## 7. Searching any card

**Search** looks up any Pokémon card, even ones you don't own:
- search by name (`Charizard`), or by set code and number (`PAL` + `066/193`);
- cards you already have show **Owned ×N**;
- open a result to see its rarity, pull chance and price, then **Add to my collection**. You can add your own photo later from the card's page.

---

## 8. Prices, rarity and pull chance explained

**Prices are always in US dollars.** The app takes the first price it finds:
1. TCGplayer market price (from TCGdex);
2. TCGplayer price (from tcgcsv.com);
3. Cardmarket (a European site) price trend, converted from euros to dollars at that day's European Central Bank rate. The price's tooltip says when this happened. If the rate can't be fetched, an approximate fixed rate is used, and the tooltip says "approximate rate".

The price is for your card's variant when there is one, for example the reverse holo price. **Prices are estimates of market value, not offers.**

**Rarity** is the rarity printed on the card (Common, Uncommon, Rare, Double Rare, Illustration Rare, Special Illustration Rare, Hyper Rare, ACE SPEC…).

**Pull chance** estimates how likely you are to get *that exact card* from **one booster pack**:

> chance = (how many cards of that rarity an average pack holds) ÷ (how many cards of that rarity are in the set)

- The rates come from TCGplayer's published studies of thousands of opened packs.
- It's available for Scarlet & Violet and Mega Evolution era sets.
- Older sets, promos and special sets (Paldean Fates, Prismatic Evolutions…) show "Not available".
- Real odds vary between products and boxes.

---

## 9. eBay sold prices

On a card's page, **eBay sold prices** shows:
- the **average sold price**, median, range and number of sales. Filter by **All**, **Ungraded** or **Graded**, because one PSA 10 can skew the average a lot;
- a **trend chart** by week or month: **green** where the price went up, **red** where it went down, **yellow** where it held within 2%. Above it is the overall direction and rate of change;
- **every sale** behind the numbers: title (linked to eBay), price, date and condition or grade (read from the title, for example "PSA 10"). Remove any sale that isn't really your card.

### Adding sales: copy and paste (works right away)
1. Open **Add sales from eBay.com (free)**, then **Open the sold listings on eBay ↗**. This is eBay's own "Sold items" search for the card. Sign in to eBay if asked.
2. Select the results (Ctrl+A, or "Select all" on a phone) and copy them.
3. Paste into the box (**Paste here**).

The app keeps only sales of that exact card (same name, number and set) and skips lots, bundles and other cards. Sales are saved with the card, so its history keeps growing every time you paste.

### Adding sales: eBay's API (automatic, needs eBay's approval)
eBay must approve your free developer app for its Marketplace Insights API. After that, set `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` (see [Optional keys](#optional-keys)) and an **Update from eBay** button appears.

---

## 10. Price history and graded sales (PokemonPriceTracker)

**Your own price history (always on).** The app saves each card's price once a day: when you add it, when you open it, and from an hourly background check while the app is running. The **Price history & graded sales** section on a card's page charts it:
- pick a line in the menu, for example TCGplayer market price, or eBay average for PSA 10;
- the colours are the same as the eBay chart;
- the change since the first day is shown.

The longer you use the app, the longer the history.

**With a PokemonPriceTracker key** (free: 100 credits a day, no credit card), the same section adds:
- **eBay sales by grade**: PSA 10, PSA 9, CGC 9.5… with count, average, median, range and last sale;
- PokemonPriceTracker's own recent price history;
- population counts, when your plan includes them;
- **official pictures for cards no other source has yet**, such as the newest promos.

**How credits are spent.** About 3 credits per card refresh. The app keeps you inside your 100 a day by itself:
- each card is refreshed at most once a day;
- a card that isn't found, or a picture search that found nothing, isn't retried for a day (or a week, for pictures);
- the hourly background check always leaves 30% of the day's credits for cards you open yourself;
- credits used are counted even across restarts.

The footer shows "N of 100 credits used today". **Update now** forces a refresh and uses about 3 credits.

---

## 11. Updates, backups and your data

### Where your collection lives
Everything is in the **`data`** folder inside the app folder (`C:\Users\<you>\LLMModel-main\data`):
- `collection.db` holds the cards, packs, prices and history;
- `uploads\` holds your photos;
- `official\` holds the official pictures.

**Back up this folder to back up your collection.**

### Updates (desktop app)
Each update:
1. **Backs up** `collection.db` to `LLMModel-main.backups\`. The last 10 copies are kept.
2. **Downloads** the new version next to the app folder and installs it.
3. **Swaps the folders**, moving `data` into the new version. The replaced code is kept as `LLMModel-main.previous`.
4. **Puts the previous version back**, cards included, if the new version doesn't start.

If the collection can't be moved (a file is locked), the update is cancelled and the current version keeps running. A collection ever found left behind in `.previous` is moved to `LLMModel-main.rescued-data-…`, never deleted.

### Moving to a new computer
Install the app on the new computer, close it, and copy your old `data` folder over the new one.

### Keeping it running with your PC off (free cloud server)
Your Pokédex can live on a free always-on server, such as an Oracle Cloud "Always Free" machine. Your PC and phone then open it from anywhere. The step-by-step guide is in the README, under **Run it in the cloud for free**. In short:
1. **Create the free server** and run one setup command on it. It installs the app as a service and gives it a private HTTPS address through **Tailscale**, such as `https://pokedex.tail1234.ts.net`.
2. **Install Tailscale on your PC and phone** with the same account, then open that address.
3. **Optional:**
   - Run the PowerShell line from the README so the **Pokedex** icon opens the cloud server.
   - Run `cloud-move.ps1` to copy your PC's cards there.

What the server does by itself:
- **Updates** itself from GitHub as soon as a new version is merged. A version that won't start is put back to the previous one.
- **Restarts the app** if it stops.
- **Backs up** your collection every night, keeping 14 days. These backups stay on the server, so copy them to your PC now and then (the README shows how).
- **Stays private:** only devices signed in to your Tailscale account can open it.

Use one place for your cards: the cloud server and the app on your PC are two separate collections.

### A free public address, no domain (anyone can sign up)
The cheapest way to put the app online for everyone: **$0**, on your free always-on server (Oracle Cloud "Always Free" works well). Tailscale **Funnel** opens the server's own Tailscale address, such as `https://pokedex.tail1234.ts.net`, to the whole internet with a real HTTPS certificate. You don't need a domain, and the server opens no ports.

1. **Make the server, if you haven't yet.** On Oracle Cloud: **Compute → Instances → Create instance**, image **Canonical Ubuntu 24.04**, shape **VM.Standard.A1.Flex** (Always Free; for example 2 OCPUs and 12 GB). Keep the SSH key it offers.
2. **Connect** with **Cloud Shell** (the >_ button at the top of the Oracle console) or SSH as `ubuntu`.
3. **Run:**
   ```
   curl -fsSL https://raw.githubusercontent.com/ksotox/LLMModel/main/scripts/cloud-setup.sh | POKEDEX_PUBLIC=1 bash
   ```
   - When a Tailscale link appears, open it and sign in (a free account).
   - If it asks you to turn on **HTTPS** or **Funnel** for your network, open the link it shows, turn it on, and the script carries on.
4. At the end it prints your **public address** and a **setup code**. Open the address and create your owner profile with that code.
5. Anyone else uses **Create an account**. The same fair-use limits apply (500 MB of photos and 25 live price lookups a day per account), as described in the next section.

Good to know:
- The address is long and can't be changed to your own name; a Cloudflare domain (next section) can.
- Funnel is meant for personal sites: fine for you and your friends, not for heavy traffic.
- **Oracle can reclaim a free machine that sits nearly idle for a week.** Upgrading the account to **Pay As You Go** stops that, and stays $0 within the free limits.
- To make the address private again: `sudo tailscale funnel reset && sudo tailscale serve --bg 3000`.

### Your own website (anyone can sign up)
A public address such as `https://pokedex.example.com`, open to anyone, with your PC off. Visitors make their own accounts (each gets their own collection, Sanctuary and battles); your collection stays yours. It runs on the same always-on server, with a **Cloudflare tunnel** in front: Cloudflare gives it HTTPS and keeps the server itself closed to the internet.

**What you need:**
- **A server:** the always-on server above. The AWS free plan covers it until 22 December 2026; after that, a t4g.small costs about $12 a month. An Oracle Cloud "Always Free" machine costs nothing (`cloud-move.ps1` moves your collection over).
- **A domain on Cloudflare:** buy one in the Cloudflare dashboard (**Domain Registration → Register Domains**, about $10 a year for a `.com`), or move one you have to Cloudflare.
- **A free Cloudflare account.**

**Steps:**
1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels → Create a tunnel**, choose **Cloudflared**, and name it `pokedex`.
2. On the install page, copy the long **token** (the text after `--token` in any of the commands). Don't run those commands: the setup script does it.
3. Under **Public Hostname**, add your address (for example `pokedex` on `example.com`) with service **HTTP** and URL `localhost:3000`. Save.
4. On the server, run the setup command with your token and address:
   ```
   curl -fsSL https://raw.githubusercontent.com/ksotox/LLMModel/main/scripts/cloud-setup.sh | CLOUDFLARE_TUNNEL_TOKEN=paste-your-token POKEDEX_DOMAIN=pokedex.example.com bash
   ```
   It installs the app and Cloudflare's connector as services that start with the machine. It also opens sign-up and prints a **setup code**.
5. Open your address. The first screen creates **your** owner profile, and it needs that setup code, so nobody else can claim it.
6. Visitors choose **Create an account** on the sign-in screen.

**Keeping it fair:**
- Each visitor's account can keep **500 MB** of photos and make **25 live price lookups a day**. Saved prices are always free, and the owner profile has no limits.
- Change the limits in `~/pokedex/pokedex.env` (`USER_STORAGE_MB`, `USER_PRICE_LOOKUPS`), then run `sudo systemctl restart pokedex`.
- To close sign-up again, set `ALLOW_SIGNUP=0` in the same file and restart.
- Your PokemonPriceTracker and eBay keys stay on the server and are never shown to visitors.

---

## 12. Using it on your phone

The app runs on your computer, and your phone opens it in its browser.

**Same Wi-Fi:**
1. Find the computer's address. In PowerShell, run `ipconfig` and look for **IPv4 Address**, something like `192.168.1.23`.
2. On the phone, open `http://192.168.1.23:3000`.
3. Optional: add it to your home screen. In Safari, tap Share → **Add to Home Screen**. In Chrome, tap ⋮ → **Add to Home screen**.

**+ Add → Take photo** opens the phone's camera.

**If the phone can't connect:**
- Allow Node.js through the Windows Firewall on **Private** networks.
- Make sure your Wi-Fi is set to **Private** (Settings → Network & internet → Wi-Fi → your network).

Sign in with your profile on the phone too.

**Away from home:** install **Tailscale** (free) on both the computer and the phone, and open `http://<computer-name>:3000`. Don't expose the app to the internet with port forwarding, even with a password.

**Live camera on the phone (Scan deck):** phones only allow the camera on secure (HTTPS) pages. Without this, **Scan deck** still works with **Upload deck photos**. The free cloud server (section 11) is HTTPS already. To serve HTTPS from your computer instead:

1. In PowerShell on the computer, get a certificate for its Tailscale name: `tailscale cert <computer-name>.<your-tailnet>.ts.net`. It writes a `.crt` and a `.key` file.
2. Tell the app where they are, then restart it:
   ```powershell
   [Environment]::SetEnvironmentVariable("POKEDEX_TLS_CERT", "C:\path\to\<name>.crt", "User")
   [Environment]::SetEnvironmentVariable("POKEDEX_TLS_KEY", "C:\path\to\<name>.key", "User")
   ```
   Set both. If only one is set, the app stops at start-up and says so.
3. On the phone, open `https://<computer-name>.<your-tailnet>.ts.net:3443`. To use another port, set `HTTPS_PORT`.

**Using the live camera:**
- The first time, the camera shows **Loading the card finder (the first time only takes a little while)…** while the card finder downloads; after that it starts at once.
- It then says what it sees: **Looking for cards…**, **Found 3 cards · hold still…**, then reads them. Hold the phone still for a moment once the outlines appear.
- **Zoom:** if your phone's camera can zoom, a **Zoom** slider appears; otherwise a **Zoom** list (1×, 1.5×, 2×, 3×) zooms in on the middle of the picture. Zoom in when the cards are small in the picture: the card's code and number (bottom left) are tiny print.
- The set code and number are read by zooming in on that corner of the camera's full-resolution picture, several times; a number only counts when the reads agree.
- Something not working? Open the scanner with `?debug` at the end of the address (for example `https://…/?debug#/scan`): a line under the picture shows how long each look takes, the picture size and how many outlines were found. A screenshot of it helps.

**Scanning tips:**
- Lay the cards flat. They can touch (two cards side by side are told apart by the line between them), but a little space between them is still the most reliable. Start with 5–10 visible cards, and move slowly.
- Check every card before saving: tick **I checked the card, finish and physical copy count**.
- The picture check is a simple image fingerprint, so a card with similar artwork can look alike.
- Accuracy on a real deck, and on an iPhone, hasn't been measured yet. Please report how it goes.

---

## 13. Troubleshooting

| Problem | What to do |
| --- | --- |
| The icon shows "Node.js isn't installed" | Install Node.js LTS from nodejs.org, then open the app again. |
| The icon shows "The Pokedex couldn't start" | Read the end of `%LOCALAPPDATA%\Pokedex\launcher.log`. Running the install command again repairs the setup. |
| The app opens but didn't update | It updates only when it starts and isn't already running. Close every app window (and any old "Start Pokedex" window), then open it again. |
| A card shows "Not matched yet" | Open it (it tries automatically), or use **Find official card** and type the set code and number. |
| No official picture | Click **Update prices**, or **Retry official image** on the card. Very new promos may need a PokemonPriceTracker key. |
| No price | Some cards have no recent sales. Prices are refreshed daily. |
| A Japanese card wasn't matched | Check the bottom-left code and number (e.g. `SV2a 100/165`) and type them in. The Japanese name can be typed too. |
| "You already have this card" when adding | The same card and variant is in your collection. Choose **Yes, add anyway** for another copy, or **No** to go back. |
| An iPhone photo won't open | Turn on **Convert iPhone HEIC photos** in **Profile & settings**, or on the iPhone choose Settings → Camera → Formats → **Most Compatible**. |
| Pre-grade says "Grading service offline" | Set it up once (see [section 6c](#6c-pre-grade-a-card-experimental)), then reopen the desktop app or run `scripts\grading-start.ps1`. |
| Pre-grade: "Could not find the full card" | Photograph the whole card, flat, on a plain surface that contrasts with its border. |
| PokéBattles shows a card instead of a 3D Pokémon | That Pokémon has no model yet, or the model couldn't be downloaded (no internet). Try again online; once downloaded, it's kept. |
| Deleted a card by mistake | Open **Trash** at the top of the collection and **Restore** it (within 30 days). |
| A card was read wrong | Fix the name, set code or number, and pick the right match. Blurry or dark photos are the usual cause. |
| `npm` errors about `package.json` | PowerShell is in the wrong folder: `cd` into the app folder first. |
| Phone can't connect | See [section 12](#12-using-it-on-your-phone). |
| Checking which online sources work | In the app folder, run `npm run check:live`. It tests every source and prints ✓ or ✗. |

---

## 14. Glossary

| Term | Meaning |
| --- | --- |
| **Set code** | The three letters at the bottom left of a card (`PAL` = Paldea Evolved). |
| **Number** | The card's number in its set, e.g. `066/193`. Promos have no total (`MEP 060`). |
| **Variant** | The printing: normal, reverse holo, holo, full art, promo. |
| **Official card** | The card's entry in the online card databases, with its official picture and details. |
| **Pull chance** | The estimated chance of getting that exact card in one booster pack. |
| **Graded** | A card professionally rated and sealed, e.g. PSA 10 (perfect). |
| **Population** | How many copies of a card have received each grade. |
| **Credits** | PokemonPriceTracker's daily allowance (100 a day on the free plan). |

More: [README](../README.md) (setup and technical details) · [SOURCES](SOURCES.md) (every website and API used) · [HISTORY](HISTORY.md) (how the app was built).
