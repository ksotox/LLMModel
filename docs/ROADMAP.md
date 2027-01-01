# Roadmap: scanner v2, 3D Pop-out for every card, animated moves, and the gaps to close

## Context
The owner asked for an architecture plan to execute, covering:
1. a better card scanner (camera and text reading);
2. automatic 3D for every card in 3D Pop-out mode;
3. more realistic, animated moves in PokéBattles;
4. remaining architecture recommendations and gaps.

The owner's choices:
- **3D for all cards:** made from each card's own artwork, free, on the owner's PC. No 360° AI models and no cloud service.
- **Scanner:** live camera on the owner's phone, plus better detection in photos. Recognising cards by their picture is not in scope; it is listed as a later option.
- **AI models:** free models, downloaded once and run on the owner's devices, with a classic fallback.
- **Earlier plan:** its unbuilt stages (battle graphics, phone bottom menu, tidier collection page) are folded in after the new work.

**Status (2026-11-12):** approved by the owner. M0 is done (PR #16, merged). M1 is done (PR #17), M2 is done (PR #18): synthetic detection 93% against the 95% target (see A4). The rest is not started. Build the milestones in order, one draft PR each. Tick a milestone off in the table below when its PR is merged.

## Where things stand (facts the executor needs)
- **Repo:** `ksotox/LLMModel`, branch `claude/pokemon-collection-catalog-aw6vsc`, `main` at PR #15. Node ≥ 22.5, Express 5, `node:sqlite`, vanilla ES modules with no build step, three.js 0.180 served from `/vendor/three`.
- **Scanner today:**
  - `public/js/add.js` takes photos from a file input. There is no live camera.
  - `public/js/vision.js` `findCards` finds card outlines two ways (Otsu brightness and Canny edges), scores each quad, snaps it to the real edge, and `warpCard` straightens it. It runs on the main thread.
  - `public/js/ocr.js` `readCardText` reads fixed regions with Tesseract (name strip and set line, 9 readings).
  - `server/identify.js` `identifyCard` votes across the readings and returns high / medium / low confidence.
- **OpenCV.js already bundled** (checked in Node): it has `grabCut`, `inpaint`, `HoughLinesP`, `CLAHE`, `adaptiveThreshold`, `distanceTransform`, `Laplacian`, `ORB`, `findHomography` and `readNetFromONNX`.
- **Pop-out today:**
  - `public/js/pokemon-popout.js` holds the switch, 4 prepared scenes, and `registerArtwork` with `{scene}` or `{background, foreground}` layers.
  - `public/js/popoutRender.js` draws a Pokémon's species model once and saves it through `/api/popout/pictures/<form>/<id>`.
  - Trainers, Energy and unmatched Pokémon stay flat.
  - The Pokédex number is looked up per request and not stored.
- **Battles today:**
  - `public/js/battle/scene.js` (948 lines) has `attack()` (step back, lunge, one particle stream per type colour), `hit()` (shake, flash) and `faint()`.
  - Models have no skeletons.
  - Engine events (`engine.js`): `use`, `coins`, `hit`, `heal`, `energy`, `boost`, `ko`, `end`.
  - A new renderer and world are built for every battle, showcase and rematch.
- **Sandbox limits:**
  - The cloud sandbox reaches only GitHub and npm, so TCGdex and Hugging Face are untested there; use mocks, and extend `npm run check:live` for the owner to run.
  - There is no GPU, so 3D e2e steps are slow (90 s limits).

## Rules that still hold
- **Photos stay in the browser.** The server gets only the cropped card and text readings.
- **Free sources only.**
- **Typed text wins:** automatic readings never overwrite what the user typed.
- **No native npm dependencies.**
- **Assets:** nothing derived from card art or Nintendo models goes into git; it lives in `data/`.
- **Workflow:**
  - one draft PR per milestone;
  - `npm test` and `npm run test:e2e` green before pushing;
  - update `MEMORY.md` (≤ 10 KB), `docs/HISTORY.md`, `docs/USER_GUIDE.md`;
  - merge only when the owner says "merge";
  - no model names in commits or PRs.

## Workstream A: Scanner v2

### A1. One detection module, off the main thread
- Move `vision.js` into `public/js/vision/`:
  - `detect.js`: the pipeline;
  - `strategies/*.js`: one file per way of finding outlines;
  - `score.js`, `quality.js`;
  - `warp.js`: the existing `warpCard`.
- Run it in a Web Worker (`public/js/workers/vision.worker.js`) behind a small request/response helper (`workers/rpc.js`). Photos go in as `ImageBitmap`. `images.js` `cardQuads` keeps its signature.
- **Strategies** (each returns candidate quads; all are scored and merged as today):

  | Strategy | Finds |
  |---|---|
  | brightness (existing), edges (existing) | cards on plain tables |
  | adaptive threshold + CLAHE | uneven light, glare |
  | colour distance from the photo's border colour (Lab) | dark cards on dark tables |
  | lines (`HoughLinesP` → rectangles of 63:88) | borderless full-art cards, sleeves, toploaders |
  | grid completion | binder pages: when 4+ quads form a grid, the missing cells are inferred |
  | saliency mask (AI, when available) | cluttered backgrounds |

- **Scoring** adds two terms to today's aspect × fill × parallel:
  - edge support along all four sides (reusing `snapToEdges`' measure);
  - agreement with the other cards' size in the same photo.
- **Quality gates** (`quality.js`): sharpness (variance of `Laplacian`), glare share, and size in pixels. A weak crop gets "Retake: blurry / glare / too small" instead of a silent bad read.
- **Orientation:** choose upright among the 4 rotations by reading confidence of the name strip, before the full read. This replaces today's retry-only 180° check.

### A2. Reading v2
- **Regions by layout:** `public/js/vision/layouts.js` describes name, HP and set-line regions per card kind (modern Pokémon, older eras, Trainer, Energy, full-art, Japanese). The set line is located by text components in the bottom strip, where today it is fixed fractions.
- **Confidence:** keep Tesseract's per-word confidence and send it with each reading. `identifyCard` weights votes by it. Add a digits-only pass for `NNN/NNN`.
- **Optional AI reader:** a small recognition model (PP-OCR mobile, Apache-2.0) through onnxruntime-web, behind the same `readCardText` interface. It is used only if the benchmark shows it beats Tesseract.
- **Rule kept:** `confidence === 'high'` is still required for automatic linking. The benchmark tracks "confident but wrong", which must stay at 0.

### A3. Live scanner on the phone
- **HTTPS listener** (`server/https.js`):
  - **Why:** phones only allow the camera in a web page over a secure connection.
  - **Certificate:** on first start the server creates a self-signed certificate in `data/tls/`, using the pure-JS `selfsigned` package, pinned.
  - **Ports:** it serves `https://<pc>:3443` beside `http://localhost:3000`. The desktop app keeps using http on localhost.
  - **Cookies:** session cookies are `Secure` on https.
  - **Phone page:** the Profile page shows the https address as a QR code, with the one-time "accept the warning" steps.
- **Scanner screen** (`public/js/scanner.js`, opened from Add cards):
  - a full-window camera view using `getUserMedia` with the rear camera;
  - the worker detects at low resolution several times a second, and outlines are drawn live;
  - **Auto-capture:** a full-resolution frame is taken when the same outline has been steady, sharp and glare-free for about half a second;
  - **No repeats:** a small picture fingerprint of the crop stops the same card being captured twice;
  - **Controls:** torch toggle, a count of captured cards, and a tray of thumbnails;
  - captured cards flow into the existing `addPhotos` → `buildSourceCards` review list.
- **Fallback:** without https or camera permission, the current "take a photo" button remains.

### A4. Benchmark (built first, used by A1–A3)
- **`npm run bench:scan`** runs the real pipeline in headless Chromium over:
  - the photos in `docs/reference/`;
  - a synthetic set (`scripts/make-scan-set.mjs`): fixture cards pasted on backgrounds with tilt, blur, glare, sleeves and binder grids, with known corners and identities;
  - the owner's own labelled photos in `data/scan-bench/` (git-ignored), listed in `data/scan-bench/labels.json` (same format as `tests/fixtures/scan/reference.json`; a page to label them comes with M1).
- **Reports:** detection recall and precision (corner error ≤ 2% of card width), top-1 identification, confident-wrong count, and time per card.
- **Targets:**
  - synthetic detection recall ≥ 95%;
  - binder pages ≥ 8 of 9 cards;
  - many cards on a table (the `many-cards` group, found only): ≥ 90% (2026-12-20: 78% at this strict corner tolerance; the owner's 50-card photo: 92% at IoU ≥ 0.75);
  - confident-wrong = 0;
  - no main-thread task over 100 ms while scanning.
- **Baseline (M0, 2026-11-11, today's `vision.js` and `ocr.js`, mock catalog, headless Chromium):**

  | Group | Photos | Cards | Found | Precision | Corner error | Read correct | Sure but wrong |
  |---|---|---|---|---|---|---|---|
  | reference | 3 | 5 | 100% | 100% | 0.06% | 100% | 0 |
  | synthetic-single | 6 | 6 | 17% | 17% | 1.43% | 1 of 1 | 0 |
  | synthetic-row | 5 | 15 | 7% | 11% | 1.51% | 1 of 1 | 0 |
  | synthetic-binder | 3 | 27 | 96% | 96% | 0.92% | 46% | 0 |
  | synthetic-dark | 4 | 8 | 100% | 100% | 0.86% | 63% | 0 |
  | synthetic-glare | 4 | 8 | 0% | 0% | — | — | 0 |
  | synthetic-sleeve | 4 | 8 | 13% | 25% | 1.11% | 1 of 1 | 0 |
  | synthetic-blur | 4 | 8 | 0% | 0% | — | — | 0 |

  Synthetic recall overall: 46% (target 95%). The misses were checked on overlays and are real detector faults, not label errors:
  - on wood, an edge snaps to the card's shadow or an inner line (3–7% corner error);
  - on a light desk the card isn't separated at all, and the whole photo is returned;
  - glare and blur break the outline.

  Finding takes about 230 ms a photo; reading a card about 640 ms.

- **After M1 (2026-11-12, `public/js/vision/`, finder in a worker):**

  | Group | Before | After |
  |---|---|---|
  | reference | 100% | 100% (corner error 0.06% → about 0.5%) |
  | synthetic-single | 17% | 100% |
  | synthetic-row | 7% | 93% |
  | synthetic-binder | 96% | 100% |
  | synthetic-dark | 100% | 100% |
  | synthetic-glare | 0% | 100% |
  | synthetic-sleeve | 13% | 63% |
  | synthetic-blur | 0% | 75% |
  | **synthetic overall** | **46%** | **93%** (target 95%) |

  - Binder pages pass; confident-but-wrong stays 0; the longest main-thread task while finding is about 50 ms (target 100 ms).
  - Finding takes about 250 ms a photo, in a worker.
  - **Reading:** the reference cards are read 5 of 5 and binder cards 56% (was 46%); 72% of the cards found are read correctly. An unsure reading is retried on cuts with slightly different margins, because the reader is that sensitive to the exact cut (a 2 px shift lost the Froakie promo). Making reading robust is M2's job.
  - **Still missed:** cards on the busy patterned cloth combined with a sleeve or blur (5 cards), and one near miss on a blurred photo (2.13%). Those are the next things to work on if real photos show the same.
  - **How M1 got there:**
    - strategies `background` (table colours from the photo's outer ring) and `lines` (63:88 rectangles from straight edges);
    - snapping on a colour gradient;
    - ranking by each outline's weakest edge;
    - groups of cards and parts of a card recognised, with a part completing to the whole card;
    - sleeves peeled.

### A5. M2 results (2026-11-12)
- **Cards read correctly** (of those found): 72% → **81%**. Target 85%: not met.
- **By group:** reference 5 of 5, binder 74%, upside down 4 of 5. Blurred photos: 0%, because the text itself is unreadable.
- **Confident but wrong:** stays 0.
- **What helped:**
  - the set line is found by its text (`vision/textline.js`) and read beside the fixed band;
  - with no set code read, the matcher also searches the name alone;
  - a number one digit off in a matching set gives "please check", never an automatic link;
  - a card nothing was matched for is read turned round too.
- **Tried and dropped:**
  - a digits-only read: it made a misread set total confident and gave a wrong match;
  - choosing upright by the name strip's OCR confidence: turned round, that strip holds the crisp copyright line, so upright cards got turned and accuracy fell to 54%.
- **Not done:** per-word confidence weighting (not needed for these results); the optional AI reader (not needed yet).
- **Scanner tests:** Profile → Scanner tests lets the owner mark cards in their own photos (`server/scanLabels.js`, `public/js/scanLabels.js`). `bench:scan` adds them as the `own` group. The photos stay on the owner's PC, by the owner's choice.

### A6. Phase 65 results (2026-12-02)
- **Cards read correctly:** 82% (this bench before the code reader; M2: 81%) → **93%** (the 85% target is met); numbers read right 59% → 73%; confident but wrong 0.
- **What did it:** the zoom-in code reader: the code line cut from the original photo in one cubic step, found by
  its text, and the number picked out by its marks and read on its own (the boxes beside it threw Tesseract off).
  The M2 lesson holds: a number counts only when two or more reads agree on a real set total, and never makes
  'high' without the name.
- **Touching cards:** 50% → 88% found each on its own (target 90%), with `vision/split.js`.
- **Still 0%:** blurred photos (the print itself is gone). Not measured: a real iPhone (the owner's `?debug` line).

## Workstream B: 3D Pop-out for every card

### B1. Asset model
- **New table `popout_assets`**, with a versioned migration:
  - **key:** `tcg_id`, or a hash of the official image for unlinked cards;
  - `kind`: `scene` | `species` | `layers` | `relief` | `flat`;
  - `status`: `queued` | `ready` | `failed`;
  - `gen_version`, file names, quality score, timestamps.
- **Files** live in `data/popout/art/<key>/`. The existing species pictures (`data/popout/<form>/<id>.webp`) stay.
- **Routes** (`server/popoutAssets.js`, a router):
  - `GET /api/popout/assets?ids=`: status and URLs for a batch of cards;
  - `PUT /api/popout/assets/:key/:file`: signature-checked WebP/PNG, with a size cap, and the key must belong to a card the profile owns;
  - `POST /api/popout/assets/:key/retry`.
- **Invalidation:** bumping `GEN_VERSION` regenerates everything.

### B2. Which look a card gets
1. A prepared scene (`registerArtwork`), as today.
2. **Species model** for Pokémon, with better matching:
   - store the Pokédex number in a new `cards.dex_id` column when a card is linked;
   - backfill existing cards in the background;
   - owner-prefixed and Japanese names then resolve without a lookup (for example "Ethan's Typhlosion", "Team Rocket's Spidops").
3. **Own-art pop-out** for everything else (Trainers, Energy, items, Pokémon without a model), generated as in B3.
4. `flat` (today's tilted card on its pedestal) when the art gives no clean subject.

### B3. Generating from the card's own art
Runs in a worker (`public/js/popout/generate.worker.js`) on PC-class devices only. Phones display what the PC has made.
1. **Input:** the cached official image (`/media/official/...`). The server caches it first if it only has a web address.
2. **Art window:** find the illustration box using the layouts from A2. For full-art cards it is the whole card.
3. **Subject cut-out:**
   - AI saliency mask (U²-Net small, Apache-2.0), refined with `grabCut`;
   - without AI: `grabCut` seeded from the centre and the art-box border colour.
4. **Depth:**
   - AI depth (Depth Anything V2 Small, Apache-2.0);
   - without AI: a dome from `distanceTransform` inside the cut-out, plus brightness detail.
5. **Clean plate:** `inpaint` the art behind the subject, so lifting it leaves no hole.
6. **Quality gate:** a cut-out covering under 4% or over 85% of the art, or in many pieces, is marked `flat`.
7. **Saved:** `foreground.webp` (cut-out with a soft edge), `depth.webp`, `plate.webp` and `meta.json`.

### B4. Showing it
- **Grid:** the existing CSS layer path (`.pfx-foreground` over the tilted plate, type glow, pedestal). No WebGL per tile.
- **Relief picture:** one offscreen three.js render of a 128×128 plane, displaced by depth inside the cut-out, with the subject scaled past the card frame and a rim light. It is saved like the species pictures and used in the grid when ready.
- **Card page:** a live relief with pointer and gyroscope parallax, on one canvas.
- **Queue:**
  - visible tiles first, then the rest of the collection during idle time, one at a time;
  - paused while a battle runs or the tab is hidden;
  - a chip shows "3D ready: 37 of 212";
  - new cards are queued on save.

### B5. AI model store (shared with A)
- **`server/aiModels.js`:** a manifest of model files, each with URL, SHA-256, size and licence. Files are downloaded once into `data/ai-models/` and served at `/api/ai/models/:name`, the same pattern as `server/models3d.js` (listed files only, checksum, size cap).
- **Runtime:** onnxruntime-web (MIT) vendored at `/vendor/ort`, running on WASM, or WebGPU where present.
- **Fallback:** each consumer asks `aiAvailable(name)` and uses the classic path otherwise.
- **Licences:** use only models whose code and weights are Apache-2.0 or MIT. Do not use Ultralytics YOLO (AGPL) or RMBG (non-commercial).

## Workstream C: Moves that look alive

### C1. Structure (split `scene.js`)
| New file in `public/js/battle/` | Job |
|---|---|
| `stage.js` | renderer, loop, quality; one stage kept alive and reused between battles |
| `fighters.js` | loading, summon, idle |
| `camera.js` | base framing from both Pokémon's real sizes, plus additive tracks (push, swing, orbit, shake) |
| `timeline.js` | keyframed tracks with easing, skippable, with a reduced-motion variant; pure and unit-tested |
| `moves.js` | classifies an attack into a style; pure and unit-tested |
| `choreography.js` | turns a style into a timeline |
| `deform.js` | shader squash, stretch, bend and wobble for models without skeletons |
| `effects/` | particle pool, ribbons, rings, decals, one kit per element |
| `audio.js` | synthesised sound effects (WebAudio, no files), with a mute switch |

### C2. Move styles (`moves.js`)
- **Input:** attack name, card text, type, damage.
- **Output:** `{ family, element, power, flags }`.
- **Family** from name keywords, defaulting by type:

  | Family | Example keywords | Motion |
  |---|---|---|
  | contact | tackle, bite, slash, punch, kick, tail, headbutt | dash to the target, strike, spring back |
  | projectile | ball, shot, bullet, seed, needle | wind-up, throw, travel, impact |
  | beam | beam, ray, blast, cannon, flamethrower, pulse | brace, a sustained beam with recoil |
  | area | quake, storm, wave, surf, blizzard | stomp or raise, effect across the field |
  | sky | thunder, bolt, meteor, drop | strikes from above |
  | self | heal, draw, search, energy, call | glow and rise, no travel |

- **Power tier** from damage: light < 50, medium, heavy ≥ 100, massive ≥ 200. It scales timing, shake, particle count and hit-stop.
- **Element** = the 11 card types, with a kit each (flame, water, lightning, leaves, rings, rock and dust, shadow, metal sparks, dragon beam, stars, white impact). Colours come from `TYPE_COLORS`.

### C3. What makes it read as real
- **Animation principles:** anticipation, a fast action, a 60–90 ms hit-stop on contact, follow-through, and settle.
- **Body:** `deform.js` uniforms give squash on landing, stretch in a dash, a lean into acceleration (a damped spring), and a ripple on being hit. A model's own clips still play when it has them.
- **Target:** knocked back on a spring, a white shader flash, and dust at its feet. Weakness hits are bigger.
- **World reacts:**
  - grass bends away from a shockwave (an impulse uniform in the grass shader);
  - scorch, puddle or crack decals fade out;
  - light flickers on lightning.
- **Camera:** push in on wind-up, swing to the target on impact, orbit the winner. Off with reduced motion and on Basic.
- **Extras:** a 3D coin toss for coin flips; turn-start hop; KO topple with dust; victory hop.
- **Budgets:** particle caps per graphics level, pooled objects, and no per-frame allocation.

### C4. Hooks
- `battles.js` passes the attack to the stage: `stage.attack(who, { move, type, damage })`. The engine stays pure and unchanged apart from carrying the attack in `use` events.
- `FlatStage` (no WebGL) keeps CSS animations, one per family.

## Workstream D: Sanctuary map v2 (waterfalls, climbing, buildings, pathways)

Added 2026-12-02 at the owner's request: plan the Sanctuary's next map, with waterfalls, rock climbing on the
mountains, buildings and better pathways. Nothing here is built yet. The maps below are drawn from the game's
own terrain, paths, habitats and tree plan (`terrainHeight`, `PATHS`, `HABITATS`, `planNature`); the
proposal's sites were placed and checked against the real heights.

| Today | Proposal |
|---|---|
| ![The Sanctuary map today](screenshots/42-map-today.jpg) | ![The Sanctuary map v2 proposal](screenshots/42-map-v2.jpg) |

The meadow core of the proposal: ![Map v2, the meadow](screenshots/42-map-v2-meadow.jpg)

Rough in-game mockups (prototype meshes dropped into the running game, not shipped):
![Mockups: today and v2](screenshots/43-map-v2-mockups.jpg)

### D0. The layout (all coordinates in metres; north is −z)
- **Water.**
  - *Skyfall Falls*: 3 tiers and a 50 m drop on the western range's steep face, from (−182, −178) at y 78 to a plunge pool at (−145, −168).
  - *Falls River*: from the pool along the north valley floor (y 28 → 0) into the lake's north side at (24, −31).
  - *Lift Creek Falls*: 2 tiers and 29 m below the lift top, at (206, −122) → (182, −108). *Lift Creek* runs west and joins the river at (−12, −88).
  - *Meadow Brook*: the lake's outflow, from (36, −15) south-east past the lift base to *Fern Pond* at (122, 114).
- **Climbing.** Three marked crags, each with a route and a top-out ledge:
  - *Falls Wall* (hard) beside the falls, the steepest face near the meadow (slope 2.4, about 67°);
  - *Lodge Crag* (medium) at (240, −13) below the lodge;
  - *Practice Boulders* (easy), placed boulders at (−26, −44) by the Stony ridge.
- **Buildings.**
  - *Meadowbrook Village*, round a square at (−64, 18), on open, nearly flat land (0.3–3 m) between the Woods and the Shady hollow:
    - an inn and card hall;
    - 6 houses;
    - 3 market stalls and a well.
  - The *Summit Lodge* (red roof, deck) beside the lift's top station, with a viewpoint, as in the owner's earlier summit reference.
  - 2 cabins and a boathouse on the lake's east shore, outside the Water habitat's ring.
  - A ranger post at the Falls Trail's start.
  - 3 lookout towers on the meadow's hilltops (`meadowHills`' highest points): (−36, 64), (101, 62) and (16, −68).
- **Pathways.**
  - A cobbled *loop road* about 62 m out, linking the village square, the river's Stone Bridge, the cabins, the lift base and the Open plain trail.
  - *Falls Trail* (dirt) along the river's south bank to the pool and the Falls Wall.
  - *Lodge Trail* from the lift base, then stone-step switchbacks up to the lodge.
  - Spurs to each lookout, the boulders and Fern Pond.
  - A plank boardwalk and a dock on the east shore.
  - 3 bridges: Stone Bridge (loop over the river), Brook Bridge (loop over the brook), and a footbridge on the Lodge Trail.
  - Signposts at 9 junctions.
  - Today's spokes from the plaza stay.

### D milestones (one draft PR each, in this order)
| # | Milestone | Contains | Done when |
|---|---|---|---|
| D1 | One map plan + a map screen | Pure `sanctuary/mapPlan.js`: sites, rivers, falls, crags and a path graph with types (cobble, dirt, plank, steps, bridge), read by everything else. The lift's flat pads generalised into `PADS` in `terrainHeight` (the village square, the lodge, the cabins). An in-game map (M key) drawn from the same data; travel stops for the new sites | `tests/sanctuary.test.js`: sites on flat pads, no site inside a habitat or the lift line, every path reaches the plaza |
| D2 | River and waterfalls | Channel and falls terraces carved in `rawHeight` (`riverDistance`, like `pathDistance`). A flow shader (scrolling normals, foam where it's fast) for the river and falls sheets; mist sprites; water sound in `ambience.js`. `inLakeWater` → `inWater`: wading and swimming in the river. Nature and grass keep off the water (`clear()`). Bridges with collision | ≤ 3 new draw calls; e2e walks the Falls Trail to the pool; no WebGL errors on High |
| D3 | Pathways v2 | Path types with their own ground (cobble and plank textures through `hdScenery` slots), stone steps, the loop road and switchbacks, the boardwalk and dock, signposts showing names | The hills flatten under the new paths; trees keep off them; the walk from the plaza to the lodge has no slope over `MOVE.maxClimb` |
| D4 | Buildings | A CC0 kit in the Quaternius nature style (its Medieval Village MegaKit, supplied by the owner like the nature pack; procedural houses as the fallback). One merged mesh per site with box colliders through `habitats.js` `solidAt`. Order: the village, then the lodge, the cabins and boathouse, then the lookouts (climbable ladders) and the ranger post. Later: the inn's card hall shows the owner's cards on shelves | Collision tests; on an iPhone Standard frame, the village in view costs ≤ 2 ms |
| D5 | Rock climbing | Player mode `climb` in `player.js`: attach on a marked crag face, move across it, drain stamina (the existing ring), mantle at the top, let go into a glide. A climbing pose in `rig.js` `gait`; holds and chalk drawn on the crags; faces made steep enough (cliff geometry along the crag, or a carve in `rawHeight`) | Tests: attaching only on crags, falling off when stamina runs out, mantling onto the ledge |
| D6 | Polish and iPhone budget | Far views (baked cards like the trees') for the buildings and falls; draw-call and memory budgets checked with the perf overlay; e2e steps (reach the falls, climb the boulders, enter the village) | The owner's iPhone holds its frame rate on Standard in the village and at the falls |

**Rules for D:**
- Keep the layout pure and tested in Node.
- Gameplay positions come from `mapPlan.js` only.
- Keep today's 8 habitats, the lake and Reef entry, the lift and flight.
- Every new surface goes through `meshHeight`, so props sit on the ground as drawn.

## Workstream E: Map editor ("Forge")

Added 2026-12-11 at the owner's request, after Halo's Forge mode: an **Edit map** mode only the owner can open, to
fly around the Sanctuary or a battle arena, place, move, rotate, resize or delete things, and save. Everyone who
plays then sees that version. Nothing here is built yet.

### E0. How it fits today's code
- The Sanctuary is generated: `planNature()` (`natureLayout.js`) returns plain lists `{ model, x, y, z, scale, turn }`;
  habitats (`planHabitats`) and `paths.js` work the same way.
- **Only the owner's changes are stored**, as an edits list applied on top of the generated map: *added*
  `{ model, x, z, scale, turn }`, *removed* (the generated item nearest a spot), *moved* (from, to). Game updates then
  don't wipe the work, and the file stays small.
- After an edit only the touched 64 m block is rebuilt, and its colliders (`solidIndex`, `solidAt`).
- Battle arenas are already data (`arenas.js`) plus 3D code (`stadiums.js`): custom arenas are new entries made
  from a base stadium plus edits.
- If D1 lands first, the editor writes on top of `mapPlan.js` the same way.

### E milestones (one draft PR each, in this order)
| # | Milestone | Contains | Done when |
|---|---|---|---|
| E1 | Sanctuary object editor (**done**, Phase 74: nature pieces; keys 1/2 for move/turn since S is a walking key; habitat props come later) | Owner-only ✎ **Edit map** (server checks `is_owner`, like profile management). `GET /api/maps/sanctuary` (everyone), `PUT` (owner): `data/maps/sanctuary.json`, last 20 versions kept, known models only, inside the map, ≤ 2,000 edits. Pure `sanctuary/mapEdits.js`: `applyEdits(plan, edits)`, nearest-item matching for removals, undo/redo. `sanctuary/forge.js`: fly camera (WASD, mouse look from `game/settings.js`, Space/Shift up/down), a palette of nature and habitat pieces with thumbnails, a ghost preview on the slope (red when too steep or blocked), `TransformControls` (G, R, S; Delete), snap 0.5/1/2 m or free, Ctrl+Z/Ctrl+Y, Save and Discard. A per-block triangle budget ("this area: 70% full") refuses pieces that would make the iPhone stutter | Unit tests for `applyEdits`, undo/redo, matching, the routes (owner-only, limits, versions) and budget sums; e2e: place, move, undo, redo, save, reload; another profile sees the tree but no button; `bench:3d` within 5% |
| E2 | Battle arena editor (**done**, Phases 75–76: Reef left out for now; circles only, no boxes, since every piece is round at its base) | **New arena** from Meadow, Night, Floating, League, Beach or Reef; same tools, around the battle area only; the fighting space is kept clear (pieces there refused). Saved as `data/maps/arenas/<id>.json` and listed in battle setup for everyone. Solid pieces become obstacles in real-time battles: circle and box colliders in `realtime.js` (pure) | Tests: pieces refused in the fighting space, collisions in `realtime.js`; e2e makes an arena and starts a battle in it |
| E3 | Terrain, paths, water (2 PRs, **done**, Phases 77 and 78: a 2 m grid, since the drawn mesh is no finer; the plaza, habitats, lake and lift keep their ground; water finds its own level) | An editable height layer over the `heightAt` formula (1 m grid, edited areas only); brushes raise, lower, flatten, smooth; grass and trees in touched blocks follow the ground. Draw dirt paths by clicking points (`paths.js` lines). Move or resize the lake, add ponds; swimming and the water shader follow | Walking, `meshHeight` and nature agree with the edited ground (tests); no slope over `MOVE.maxClimb` on drawn paths |
| E4 | Extras (any, as wanted) | Where each Pokémon roams and spawn points; named map versions ("Winter layout") with switch and roll back; export/import a map file; placeable signs with the owner's text | Per extra |

**Rules for E:**
- Only the owner edits; the server checks it, not just the hidden button.
- Store edits, never the whole generated map; keep the edit logic pure and tested in Node.
- Every placed piece goes through `meshHeight` and the per-block budget.
- Send the owner screenshots of the editor before merging each milestone.

**Not planned:** live co-editing as in Halo (needs real-time multiplayer, which the game doesn't have); editing on
the iPhone (maps show there, but editing needs a mouse and keyboard).

## The Windows game, and the move to Unity (G0–G10)

Added 2026-12-30 at the owner's request: the Sanctuary, the Reef and PokéBattles as an installed Windows game, for the
owner and a few friends, sharing the owner's Pokédex. The backend and the web app stay as they are. Decisions and
reasons: [`docs/adr/`](adr/README.md).

| # | Milestone | Contains | Done when |
|---|---|---|---|
| G0 | Boundaries (**done**, Phase 79) | `sanctuary/terrain.js` and `habitatPlan.js` pure, `game/gateway.js`, `tests/architecture.test.js`, decision records | Land heights identical; every test and the walkthrough pass |
| G1 | Its own window (**built**, Phase 80: [WINDOWS_GAME](WINDOWS_GAME.md)) | `apps/windows/` (Electron): finds the Pokédex's data, connects to its server or starts one, a lease so neither app stops the other's server; `public/game.html` with a title screen, loading screen and pause menu; fullscreen | Playwright drives title → Sanctuary → battle → quit; `data/` untouched |
| G2 | Installer and smooth play (**released** as 1.0.0, Phase 81) | NSIS `Setup.exe`, uninstaller that keeps `data/`; high-performance graphics card, raw mouse, warm-up behind the loading screen, first-run speed test | Windows CI installs, starts and uninstalls it; on the owner's PC: High at 1440p, 1% low ≥ 60 fps, no frame over 50 ms after loading |
| G3 | Contracts (**built**, Phase 82: [contracts](../contracts/README.md)) | `/api/v1/game` (roster, battle data, the Sanctuary's world, arenas, asset list), `contracts/openapi.yaml`, device tokens, recorded rule results | Real responses match the schemas; tokens can be revoked and see only their profile |
| G4 | A first piece in Unity | **Rules (built**, Phase 84: [unity](../unity/README.md)): C# without the Unity engine. **The Unity project (built**, Phase 85, runs on the owner's PC): the Sanctuary's land and nature, a trainer who walks, 8 creatures, one real-time battle | Every recording matches; it loads from a running server |
| G5 | Quality check (**tool built**, Phase 86: F8 in both games; waits for the owner's PC) | Same PC, path and content: seven matched places, every frame timed, a picture of each | 1% low ≥ 60 fps at 1440p, and it looks clearly better; the write-up is committed |
| G6 | The whole Sanctuary (**built**, Phase 86; the owner still has to see it) | All the land with the owner's map edits, water, habitats, weather and light, your Pokémon living in it | Everything the three.js Sanctuary shows, but for G8 and G9 |
| G7 | PokéBattles (**built**, Phases 86 to 89: all six places, weather, both kinds, two players; the owner's own arenas in Phase 90) | Arenas, attacks, effects, camera, controls, the computer and two players | Both kinds of battle played through |
| G8 | Flying and the Reef (**built**, Phases 87 and 88; the owner still has to see them) | Riding, sky drop, paraglider, ski lift, the Reef | Each way of moving, as recorded |
| G9 | The editors (**built**, Phase 90; the owner still has to see them) | The map and custom arenas | An edit made in one game shows in the other |
| G10 | The switch (**built**, Phase 91, but for updates; [what each game has](UNITY_PARITY.md)) | Menus, settings, sign-in, installer, updates | A parity checklist passes; the owner says so |

**G1's biggest risk**, the server on Electron 45.8.3's own Node (24.24, `ELECTRON_RUN_AS_NODE`) with `node:sqlite`, is checked by
CI on Windows (job "The Windows game"). The frame-rate baseline from the owner's PC: [WINDOWS_GAME](WINDOWS_GAME.md#measured-on-the-owners-pc).

**G2, decided by the owner** (2026-12-31): the name Anthropómorphic, the icon (a ball upside down, in space), and public
releases with automatic updates ([0005](adr/0005-public-releases-that-update-themselves.md)). Measured on the owner's PC: the 1% low is met; the freezes over 50 ms were in the map editor (Phase 83) and one frame after arriving.

**Decided by the owner** (2026-12-31): the Sanctuary and PokéBattles move to Unity, in the order above; the benchmark is a quality check,
not a yes or no ([0007](adr/0007-the-3d-game-moves-to-unity.md)). The three.js game stays until G10. Unity 6.7 LTS (6000.7.1f1) and a free
Personal licence are on the owner's PC.

## Folded-in stages from the earlier plan
- **G. Battle graphics remainder:**
  - Pokémon about 1.7 units tall and closer together; this goes into C1's `camera.js` work;
  - scenery (trees, field edge, larger lake, clearer peaks, softer shadows, ruins);
  - lighting polish (rim light, contact shadow, saturation lift on models).
- **L1. Phone bottom menu:** Collection, Packs, + Add, Battles, More; a slimmer top bar; a 1400 px page on large screens.
- **L2. Collection page:** one toolbar row, presets on one scrolling line, a View panel, and first cards within about 300 px on a phone; the card page as a full-height sheet on phones.

## Architecture gaps and recommendations

| # | Gap | Why it matters | Fix |
|---|---|---|---|
| R1 | The Pokémon TCG dataset's API shuts down on **2027-03-01**; it is the only source of the rarity counts behind pull chances | new sets lose pull chances | **done in M2:** rarity counts and checklist rarities from TCGdex's exact-match filters, dataset as fallback |
| T1 | No CI | "checks passed" on PRs means nothing ran | GitHub Actions: `npm test` and e2e on PRs, plus a `windows-latest` smoke test of the launcher |
| N1 | No HTTPS | no phone camera; cookies not `Secure` | A3's listener |
| N2 | OpenCV and Tesseract run on the main thread | the page freezes while reading cards | A1's worker |
| N3 | Scan accuracy is never measured | changes can make it worse unnoticed | A4's benchmark, run in CI on the synthetic set |
| N4 | A new 3D world per battle, showcase and rematch | seconds of start-up each time; risk of losing the WebGL context | one reusable stage (C1); handle `webglcontextlost` |
| N5 | Pop-out pictures have no version or status record | stale or broken pictures can't be found or redone | B1's table |
| N6 | Pokédex number not stored | repeated lookups; missed model matches | `cards.dex_id` (B2) |
| P1 | Lookups run one at a time; long actions show no progress | minutes of waiting on Update prices | a small job runner (`server/jobs.js`: SQLite table plus server-sent events); first users are Update prices, the dex backfill and model downloads |
| T3 | `server/app.js` holds every route (941 lines) | hard to change safely | split into routers as each area is touched (popout, battles, cards, packs) |
| T4 | Card-number matching is written 5 times | promo and leading-zero bugs differ per copy | one shared `cardNumber.js` with tests |
| T5 | Migrations are ad-hoc column checks | risky as tables grow (B1 adds one) | versioned migrations with `PRAGMA user_version` |
| T8 | Large untyped frontend files (`views.js` 859, `add.js` 766, `battles.js` 600) | regressions | JSDoc types with `tsc --checkJs` on new modules; ESLint; split files when touched |
| S1 | The server listens on every network interface; no password reset | exposure on shared networks | listen on localhost unless "Allow my phone" is on; an owner-run reset |
| S2 | The server downloads any `http(s)` address as an official image | can be used to probe the home network | allow only the known image hosts |
| S3 | Uploaded photos are readable by any signed-in profile that knows the file name | privacy between profiles | serve uploads through a route that checks the owner |
| D1 | Auto-update runs whatever is on `main` | a compromised account runs code on the PC | branch protection and 2-factor sign-in; optionally update only from tagged releases |
| N7 | High graphics has never been checked on a real graphics card; e2e is software-only | real-device problems go unseen | a `?perf` overlay (frame time, draw calls) and one owner check per graphics milestone |
| N8 | Backups happen only during updates; `data/` now also holds models and pictures | data loss; disk growth | a daily backup, "Back up now" and restore; a Storage page with sizes and clear-cache buttons |
| N9 | The public repo holds 4 scene images made from official art, and the updater needs the repo public | takedown risk | owner's decision: move those images to `data/` with an import button, or accept the risk |
| R3 | `SET_CODES` is hand-kept per new set | new sets are matched late | generate it from TCGdex's set data |

**Not planned, worth considering later:**
- recognising cards by their picture (ORB features plus `findHomography` against the official image, to confirm or rescue a read);
- a trained card-corner detector, if the benchmark shows the classic strategies and saliency fall short (YOLOX-Nano or a custom corner network, trained on the synthetic set);
- fighters without a species model using their relief as a "living card" in battles.

## Milestones (one draft PR each, in this order)
| # | Milestone | Contains | Done |
|---|---|---|---|
| M0 | Foundations | CI workflow (T1); worker helper; onnxruntime-web vendored; `server/aiModels.js`; versioned migrations (T5); scan benchmark skeleton (A4) | done (PR #16) |
| M1 | Detection v2 | A1, with the benchmark targets met | done (PR #17): 93% of 95%; orientation and the labelling page moved to M2 |
| M2 | Reading v2 | A2; rarity counts from TCGdex (R1), because of its deadline; from M1: upright choice by the name strip's read confidence, a page to label your own photos | done (PR #18): reading 72% → 81% (target 85%); R1 done; scanner tests page |
| M3 | Phone live scanner | A3 (HTTPS and the scanner screen); S1's localhost-by-default switch | scanner screen, iPhone fixes, touching cards and the zoom-in code reader done (Phase 65): reading 93%, touching 88% (target 90%); S1 open |
| M4 | Pop-out for all, classic | B1, B2, and B3 without AI; B4's grid display and queue | |
| M5 | Pop-out with AI | B5's models for cut-out and depth; the relief picture and card-page parallax | |
| M6 | Moves, structure | C1 split and reusable stage (N4); `camera.js` with bigger Pokémon; `timeline.js`; `moves.js`; contact, projectile and beam families; hit-stop | |
| M7 | Moves, full set | all element kits; `deform.js`; world reactions; coin toss; KO and victory; audio | |
| M8 | Battle graphics remainder | scenery and lighting polish (G) | |
| M9 | Phone bottom menu | L1 | |
| M10 | Collection page | L2 | |
| M11 | Hardening | P1 job runner, T4, S2, S3, N8, R3 | |

## Verification (every milestone)
- `npm test`, with new unit tests for each pure module (`moves.js`, `timeline.js`, the strategies' scoring, `popoutAssets`, `aiModels`, migrations).
- `npm run test:e2e`, extended per milestone:
  - **M3:** the scanner opens with a fake camera stream (Chromium's `--use-fake-device-for-media-stream` with a card video) and captures a card.
  - **M4:** a Trainer card gets an own-art cut-out; a bad cut-out falls back to `flat`; nothing is regenerated after a reload.
  - **M6–M7:** one attack per family completes, and Skip still fast-forwards.
- `npm run bench:scan` before and after M1–M3, with the table pasted into the PR.
- Screenshots on desktop and a 390 px phone, light and dark, sent to the owner.
- A Basic frame time measured before and after M6–M8; it must stay near today's.
- **Owner checks that the sandbox can't do**, listed in each PR:
  - `npm run check:live` (TCGdex, model downloads);
  - the phone's certificate warning and camera;
  - High graphics on a real graphics card.
