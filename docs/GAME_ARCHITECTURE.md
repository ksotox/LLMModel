# Game architecture: PokéBattles, the Sanctuary and the Reef

The 3D side of the app: how it is built, which file owns what, and where to make common changes. For the
whole app see [ARCHITECTURE.md](ARCHITECTURE.md).

## At a glance

```mermaid
flowchart TB
  subgraph Pages["Pages (routing + UI)"]
    B["battles.js<br/>#/battles"]
    S["sanctuary/sanctuary.js<br/>#/sanctuary"]
    R["sanctuary/reefSanctuary.js<br/>#/sanctuary/reef"]
  end

  subgraph Logic["Pure logic (no three.js, unit-tested)"]
    ENG["battle/engine.js<br/>turn-based rules"]
    RT["battle/realtime.js<br/>real-time sim + AI"]
    PL["sanctuary/player.js<br/>walk · jump · glide · swim"]
    ZOO["sanctuary/zoo.js<br/>habitats · creature AI"]
    HP["sanctuary/habitatPlan.js<br/>planHabitats · solidAt"]
    LAND["sanctuary/terrain.js<br/>the land: heights, lake, lift, paths"]
    LK["sanctuary/look.js<br/>camera smoothing"]
    ARN["battle/arenas.js<br/>arena · weather lists"]
  end

  subgraph Render["Rendering (three.js 0.180)"]
    ST["battle/scene.js<br/>BattleStage / FlatStage"]
    W["battle/world.js<br/>buildWorld: sky, terrain, grass, trees, lake"]
    STD["battle/stadiums.js<br/>night · floating · league · beach"]
    REEF["reef/reef.js<br/>buildReef"]
    SF["battle/surface.js<br/>normal maps, leaf/needle cards, contact shadows"]
    WX["battle/weatherFx.js"]
    FX["battle/postfx.js<br/>AO · bloom · mirror water"]
    PF["battle/perf.js<br/>dynamic resolution, crash-safe start"]
  end

  subgraph Shared["Shared"]
    CTL["battle/controls.js<br/>keyboard · gamepad · touch"]
    ML["battle/modelLoader.js<br/>glTF + Draco, pickClips"]
    TR["sanctuary/trainer.js"]
    UI["sanctuary/sanctuaryUI.js<br/>wheel · trainer picker · stamina"]
    AMB["ambience.js<br/>Web Audio"]
  end

  GW["game/gateway.js<br/>every call to the server"]
  SRV["Server: /api/battles · /api/maps · /api/trainers<br/>server/battle.js · server/models3d.js · server/maps.js"]

  B --> ENG & RT & ST & ARN & CTL
  ST --> W --> STD & REEF & SF & WX & FX
  ST --> ML & PF
  S --> PL & ZOO & HP & LK & W & ML & TR & UI & AMB & CTL & PF
  R --> PL & ZOO & REEF & ML & TR & UI & AMB & CTL & PF & FX
  W --> LAND
  S --> LAND
  B & S & R --> GW --> SRV
```

**The one rule that keeps this easy to change:** game rules, movement and AI live in **pure modules**. They hold
plain objects, take a fixed time step and return events. The three.js code only **reads** that state and draws it.
Pure modules are tested in Node (`tests/*.test.js`) with no browser.
`tests/architecture.test.js` enforces it, and that only `game/gateway.js` talks to the server
([why](adr/0004-layers-and-reference-rules.md)).

## The frame loop

```text
every animation frame (renderer.setAnimationLoop)
  ├─ read input        controls.js → intents  (keyboard / gamepad / touch → { x, z, jump, dodge, move… })
  ├─ step the logic    realtime.step(state, intents)    | stepPlayer / stepSwimmer + stepCreature / stepDrifter
  │                    (fixed 1/60 s steps, accumulated)
  ├─ apply to 3D       setPose / follow / syncShots     | trainer + creature transforms, animation mixers
  ├─ update the world  world.update(t)  (sky, grass sway, water, weather, reef life)
  ├─ draw              world.render() → postfx (High) or renderer.render
  └─ perf.frame(dt)    lowers effects, then pixels, when slow
```

## PokéBattles

### Flow
```mermaid
sequenceDiagram
  participant P as battles.js
  participant API as /api/battles
  participant St as BattleStage (scene.js)
  participant L as engine.js / realtime.js
  P->>API: GET /fighters (your Pokémon cards)
  P->>API: GET /cards/:id (HP, attacks, types, weakness, dexIds + 3D forms)
  P->>St: new BattleStage(host, {environment, weather}) and addFighter(slot, {modelUrl, card…})
  alt Turn-based
    P->>L: createBattle(a, b) → act(state, action) → events
    P->>St: attack / hit / faint (awaited animations)
  else Real-time
    P->>L: createRealtime(a, b, {arena, difficulty, weather})
    loop 60 Hz
      P->>L: step(state, [intent, aiIntent])
      P->>St: setPose, syncShots, burstAt, setZone
    end
  end
```

### Files
| File | Owns |
| --- | --- |
| `battles.js` | The page: picker, arena/weather/style/difficulty choice, showcase, turn UI, real-time HUD |
| `battle/engine.js` | Turn rules: energy, attack cost, damage (`damageFor`), weakness/resistance, weather (`weatherBoost`), CPU choice |
| `battle/realtime.js` | Real-time sim: movement, jump, dodge with i-frames, projectiles, combo stun, knockdown, ring-out, closing field, `aiIntent` with reaction delay. Tuning constants sit at the top of the file |
| `battle/arenas.js` | Lists of arenas, weathers, styles, difficulties + the saved choice (`pokedex.battleArena`) |
| `battle/scene.js` | `BattleStage` (three.js): camera, platforms, fighters, Poké Ball summon, effects, the overlay. `FlatStage`: the same API in CSS when WebGL is missing |
| `battle/controls.js` | Key maps for players 1 and 2, `readGamepad` (dead zone, edge-triggered buttons), touch joystick |

### Recipes
- **Movement effects** (dust, landing rings, afterimages, speed lines): `battle/moveFx.js`, called from `setPose`, `dodgeFx` and `liveMove` in `scene.js`.
- **New attack effect:** add it in `scene.js` (`#projectile`, `#burst`, `#sparkles`). `TYPE_COLORS` picks the colour by type.
- **Balance real-time:** change the constants at the top of `realtime.js` (`SPEED`, `ENERGY_*`, `DODGE_CHARGES`, `DIFFICULTY`). Then run `node --test tests/realtime.test.js`.
- **New rule in turn-based:** add it to `engine.js` (pure) with a test in `tests/battleEngine.test.js`. The UI picks the events up from `act()`.
- **New arena:**
  1. add an entry to `ENVIRONMENTS` (`arenas.js`);
  2. add `ARENA_RULES[id]` (`realtime.js`: radius, wall or ring-out, shrink);
  3. build the arena: a builder in `stadiums.js` with a `STADIUM_LOOK[id]` (sky, lights), or a branch in `buildWorld`;
  4. extend the arena-list test.

## 3D models: how a card becomes a Pokémon

```mermaid
flowchart LR
  C["Card in your collection"] --> BD["server/battle.js<br/>battleData(): HP, attacks,<br/>dexIds from TCGdex / dataset"]
  BD --> M["server/models3d.js<br/>forCard(card, dexIds)"]
  IDX["Pokémon 3D API list<br/>(MergedOpt.json, cached 1 day<br/>+ on disk)"] --> M
  M -->|"dexId, else cleanName(card.name)"| F["forms: regular, shiny, mega,<br/>gmax, alolan, galar, hisuian…"]
  F -->|"preferredForm(): Mega → mega,<br/>Alolan → alolan, VMAX → gmax,<br/>shiny rarity → shiny"| D["default form"]
  D --> FILE["GET /api/battles/models/:form/:file<br/>downloaded once, checked (glTF ≤ 15 MB),<br/>cached in data/models3d"]
  FILE --> LD["modelLoader.js loadModel()<br/>GLTFLoader + Draco, scaled to a height"]
  LD --> CL["pickClips(): idle · walk · extra<br/>(+ attackClip / faintClip by name)"]
```

- **Name matching:** `cleanName` strips suffixes (ex, V, VMAX, GX…) and prefixes (Mega, Alolan, Radiant…).
- **Changing the form:** players can pick another form in the UI. The `3D form` select in `battles.js` uses `FORM_LABELS`.
- **No model** (offline, or not in the list): the fighter appears as its card on the platform.
- **Realistic look** (High/Standard): `loadModel(…, { realistic, types })` swaps each material for `realisticMaterial` (physical, surface by `surfaceKind`, relief normal map from the colour texture, rim light). Tune the surfaces in `SURFACE` in `modelLoader.js`.
- **Animations** are found by clip name: regexes in `modelLoader.js`. For a model whose clips don't animate, widen those regexes.
- **Models in the repo:** the owner allows committing models (2026-11-26). The trainers that come with the app (Ash, Iris, May) are in `public/assets/trainers/`; Pokémon models are still downloaded on demand into `data/models3d/` (a cache).
- **3D Pop-out** (`popoutRender.js`) reuses `loadModel` to draw one picture per model into `data/popout/`.

## The Sanctuary (meadow)

| File | Owns |
| --- | --- |
| `sanctuary/sanctuary.js` | The page and its frame loop. It builds the world (`buildWorld({ mode: 'sanctuary' })`), habitats, creatures and the trainer, and handles input, camera, travel keys 1–8, the dive prompt and ambience. Exposes `el.sanctuary` for tests |
| `sanctuary/player.js` | `MOVE` constants; `stepPlayer`: walk, sprint, jump with coyote time and a jump buffer, glider, stamina, slope limit, solid slide, wading and swimming at the lake; `PARA`, `stepParaglide`: the paraglider (300 m in the air) |
| `sanctuary/skiLift.js` | The ski lift (terrain.js `LIFT`: base at the plaza's east edge, top on the highest summit east; flat pads in `terrainHeight`): `buildSkiLift` (stations, towers, rope, instanced chairs). The Sanctuary's `lift` player mode rides a seat |
| `sanctuary/liftLine.js` | Where the lift runs (pure): `liftLine` (towers so chairs clear the ground), `seatAt`/`chairAt` |
| `sanctuary/paraglider.js` | The paraglider's canopy (cells, lines), inflating, banking and breathing |
| Riding (`sanctuary.js` `startRide`/`endRide`, `player.js` `FLY`/`stepFlyer`) | The wheel's Ride on a flying Pokémon (`c.rideable`): it grows to 2.4 m (`mount.k`), leaves the wander simulation (`c.ridden`), and flies where steered (throttle, bank, climb, dive, clearance, landing); its animator gets `effort` (`body.js` `creaturePose`: wing beat size, `animate.js`: beat rate); the trainer sits astride (`rig.js` `ride`) |
| `sanctuary/zoo.js` | `HABITATS` (8: id, types, centre, radius), `habitatFor(card)`, `layoutHabitats`, `stepCreature` (wander, follow, idle, look at the trainer) |
| `sanctuary/terrain.js` | Pure: the land. `terrainHeight`, `meshHeight` (as drawn), `LAKE`, `LIFT`, `PATHS`, `meadowHills`, `landKeep`, `lakeFill` and `WATER_KEEP_OUT` (for `waterEdits.js`). `tests/terrain.test.js` holds recorded heights: changing them moves the ground under saved maps |
| `sanctuary/habitatPlan.js`, `habitats.js` | `planHabitats` (where props go) and `solidAt` (collision), pure; `buildHabitats` draws the props and signs |
| `game/session.js`, `game/routes.js` | Pure: what is being played, pausing it, and the game's screens. `game/shell.js` (title, loading, pause) shows them on `/game.html`, the Windows game's page ([WINDOWS_GAME](WINDOWS_GAME.md)) |
| `game/gateway.js` | Every call the game makes to the server: roster, battle data, trainers, the map, arenas |
| `sanctuary/look.js` | Mouse and stick look, with two-stage smoothing; `ease(dt, rate) = 1 - exp(-dt·rate)` (frame-rate independent) |
| `sanctuary/trainer.js` | The trainer: the built-in figure (`buildTrainer`), or an uploaded .glb (`load(url)`), animated by its clips or by `rigDriver` (bones turned about the character's own axes) |
| `sanctuary/rig.js` | Pure: `findRig` (bones by name), `trainerState(player)`, `gait(state, phase)` angles. New pose: add a case to `gait` |
| `server/trainers.js` | `/api/trainers`: upload, list, serve, delete a person's own .glb trainer models (uploads in data/trainers; the built-in Ash, Iris and May in public/assets/trainers) |
| `sanctuary/sanctuaryUI.js` | The owner's module: the radial wheel (Follow / Pet / Card / Battle), the trainer chooser (`pokedex.trainer`) and the stamina ring |
| `sanctuary/mapEdits.js` | Pure: the owner's map edits on top of the generated nature (`{ version, removed: [{ model, x, z }], added: [{ id, model, x, z, scale, turn }] }`). `applyEdits` (removals match a generated piece within 0.6 m; heights from the ground), `addItem`/`updateItem`/`deleteItem`, `createHistory` (undo/redo), `blockLoad`/`blockLimit` (triangles per 64 m block, 1.3× the busiest generated one), `groundHit`/`pickAlongRay` |
| `sanctuary/forge.js` | ✎ Edit map: `loadMapEdits` (every visit draws the saved edits), the fly camera, palette (pictures rendered from the pack), ghost preview, `TransformControls`, snap, undo, save, earlier saves. While open, the Sanctuary's loop calls `forge.frame(dt)` instead of moving the trainer |
| `sanctuary/mapDesk.js`, `server/mapsApi.js` | Map editing for other clients (`/api/v1/game/maps`): an edit in, the new map and what changed in the world out. Pure; `server/mapWorker.js` runs it on a thread of its own. `forge.js` uses the same rules directly |
| `server/maps.js` | `/api/maps/sanctuary`: everyone reads, the owner saves (`validSanctuaryMap`: known models, inside 290 m, ≤ 2,000 each); `data/maps/sanctuary.json` + the 20 saves before in `data/maps/history/` |

### Movement model (shared idea for land and water)
- **Pure stepping:** `stepX(entity, input, dt, world)` mutates the entity. `world` answers questions such as height at (x, z), water depth and solid at (x, z). Swap that `world` object in tests.
- **Velocity eases** towards the target (`accel` and `brake`), never jumps to it.
- **Solids:** the player slides along them (velocity into the solid is dropped). Swimming moves in sub-steps shorter than the body, so it never tunnels.
- **Stamina:** sprinting, gliding and fast swimming drain it. Running out sets `exhausted` until it recovers to `recovered`.

### Recipes
- **New habitat or type home:**
  1. add an entry to `HABITATS` (`zoo.js`);
  2. add its props in `planHabitats` (`habitatPlan.js`) and `buildHabitats` (`habitats.js`), with a sign;
  3. add a travel key in `sanctuary.js`.
- **Tune movement:** change `MOVE` / `SWIM` in `player.js`. The tests in `tests/sanctuary.test.js` and `tests/reef.test.js` cover jump height, coyote time, sliding and tunnelling.
- **The nature after an edit:** `nature.replacePlan(plan)` (via `world.natureReplace`) rebuilds the lookups, collisions, rocks and far cards and refills the near sets on the next frame; the habitats' trees stay separate (`addTrees`: drawn, not solid). A new placeable model: add it to the pack's manifest roles and `KIND_OF_ROLE`.
- **New creature behaviour:** add a state to `stepCreature` (pure), then a new wheel action in `sanctuary.js` / `sanctuaryUI.js`.

## The Reef (underwater)

| File | Owns |
| --- | --- |
| `reef/reefLayout.js` | Pure, and recorded for the Unity game (`reef.json`). `REEF` {top, radius} and `reefHeight` (seabed). `reefLayout`: kelp, rocks, arches, wreck, whale tail, grotto, creature spots. `blockedBy` is the obstacle test. `stepSchool` drives the fish (boids-lite) |
| `reef/reef.js` | `addCaustics` patches a shader. `buildReef` builds the 3D scene, with `setQuality` and `update` |
| `sanctuary/reefSanctuary.js` | The Reef page: swimmer, Water-type residents (`reefResidents`, `stepDrifter`), surfacing to the lake, wheel, sound |
| `sanctuary/player.js` | `stepSwimmer`: 3-D eased velocity, sub-step push-out and slide, surface ceiling, buoyancy, fast-swim stamina |
| `battle/world.js` | `reefWorld()`: the same reef as a battle arena |

The Reef follows Abyssal Garden (MIT, © 2026 Maksymilian Dendura). The manta, fish and sound graph are ported, with its notice in the files.

## Graphics pipeline

```text
buildWorld / buildReef  →  scene graph  →  world.render()
                                              ├─ Standard / Basic: renderer.render(scene, camera)
                                              └─ High: postfx.js
                                                   ├─ planarMirror  (lake / sea reflection, half res)
                                                   ├─ scene → "screen-like" HalfFloat target (MSAA + depth)
                                                   ├─ AO from depth (half res) · bloom (half + quarter blur)
                                                   └─ combine → screen
```

| Topic | Where | Notes |
| --- | --- | --- |
| Quality levels | `world.js` `setQuality`, `preferredQuality`, `pokedex.battleGraphics` | High / Standard / Basic. Basic has no shadows or grass and uses Lambert materials |
| Sky, fog, lights | `world.js` (meadow), `stadiums.js` `STADIUM_LOOK` + `lookFor(env, dark)` | ACES tone mapping. The sky dome follows the camera |
| Textures | Procedural (`noiseTexture`, `canvasTexture` / `speckle`, `leafClusterTexture`, `needleClusterTexture`); on High/Standard the **HD set** from `public/assets/realism/` (Poly Haven CC0) via `assets.js` + `hdScenery.js` | The ground blends grass / soil / sand / rock / snow by height, slope and lake (`groundWeights`, `aLayers` attribute, two scales, triplanar rock). Add an asset: add a slot to `scripts/fetch-realism-assets.mjs`, push (the workflow fetches it), use it through `surface(slot)` / `modelSet(slot)` |
| Vegetation | Instanced grass shader (`grassField`); `forest()`; `tree()`; leaf and needle cards (`leafCards`, `skirtGeometry`) | Cards sway in the vertex shader (`uTime`) |
| Water | Lake shader (`lake()`), beach sea (`stadiums.js`), mirror on High | Custom shaders write **display-referred** colour (`toneMapped: false`) |
| Light tricks | `surface.js`: sky environment map, contact shadows, `addSurfaceDepth`; `addCaustics` | |
| Post-processing | `postfx.js` `createEffects` | The render target is "screen-like" (`isXRRenderTarget` + sRGB), so custom shaders look the same with and without passes |
| Performance | `perf.js` | Slow frames: drop the effects, then lower the pixel ratio (down to 60%). A crashed load starts one level lower |
| Culling | `sanctuary/nature.js` `blockedSet`, `battle/viewCone.js` | Nature sets over 24k triangles are drawn per 64 m block with bounds round their instances, so three.js skips the blocks out of view, out of the mirror and out of the sun's shadow box. Stepping stones are drawn within the plants' distance. The meadow's grass blades behind the camera are skipped in their vertex shader (`uView`, from `viewCone`) before the wind and ground lookups |
| Texture size | `assets.js` `halfTextures` | Phones, iPads, narrow windows and ≤4-core machines load the 512 px copies of the photo textures (`scripts/half-textures.mjs`): a quarter of the graphics memory |
| Measuring | `frameMeter.js` (F3), `npm run bench:3d` | The readout's "1% low" is the frame rate of the slowest 1% of frames. `bench:3d` walks a fixed path through the Sanctuary and the Reef and prints median, 99th-percentile and slowest frame, 1% low, draws and triangles (`--level`, `--size`, `--software`, `--json`) |

**When you add a shader:** if it writes final colour itself (`toneMapped: false`), it must give the same result on the screen and in a screen-like target. Then it works with postfx and the mirror unchanged. Check by comparing the High and Standard screenshots of the same view.

## Input and sound
- **Controls** (`controls.js`):
  - **Player 1:** WASD, Space jump, Shift dodge, Q / E / right click / F (or 1–4).
  - **Player 2:** arrows, K jump, L dodge, U / I / O / P (or numpad 1–4).
  - **Gamepad:** standard mapping via `readGamepad(index, memory)`: stick moves, A jumps, B dodges, LB / RB / LT / RT attack. Used by battles and both Sanctuaries.
  - **Touch:** joystick plus buttons.
- **Sound** (`ambience.js`): Web Audio graphs made live (no sound files). Reef and meadow graphs; starts on the first input; M mutes (`pokedex.sound`).

## Saved state (browser)
| Key | What |
| --- | --- |
| `pokedex.battleArena` | Arena, weather, style, difficulty |
| `pokedex.battleGraphics` | Graphics level |
| `pokedex.3dLoad` | Load-in-progress marker (crash-safe start) |
| `pokedex.trainer` | Chosen trainer |
| `pokedex.sound` | Mute |
| `pokedex.battleKeep` (session) | A Pokémon handed from the Sanctuary to a battle |
| `pokedex.sanctuarySpawn` (session) | Come back at the lake after the Reef |

## Testing
- **Unit tests** (`npm test`):
  - `tests/realtime.test.js`: the sim, arenas and surface depth;
  - `tests/battleEngine.test.js`: rules and weather;
  - `tests/sanctuary.test.js`: movement, zoo, habitats, look, perf, postfx, needle cards;
  - `tests/reef.test.js`: seabed, layout, schools, swimming.
- **Browser walkthrough** (`npm run test:e2e`, Playwright) covers:
  - a showcase, turn-based and real-time battles, and the Reef arena weather lock;
  - the Sanctuary: walk, travel, the wheel, gamepad and High graphics with no WebGL errors;
  - diving into the Reef and surfacing.
- **Frame times:** `npm run bench:3d` before and after a change, on the same machine (see Graphics pipeline).
- **Screenshots:** `SCREENSHOTS=1 npm run test:e2e` refreshes `docs/screenshots`. Afterwards, restore any tracked shots you didn't mean to change.

## Ideas this design makes easy
- **Online play:** `realtime.js` is deterministic for a seed and works from intents. Send the intents over a WebSocket and step both sides.
- **More arenas:** follow the arena recipe above.
- **Weather in the Sanctuary:** `buildWeather` already works with any scene and camera.
- **New Sanctuary activities** (feeding, mini-games): add states to `stepCreature`, wheel actions to `sanctuaryUI.js`, and tests to `tests/sanctuary.test.js`.
- **Better animation matching:** extend `pickClips`, or add per-Pokémon clip overrides next to `FORM_LABELS`.
