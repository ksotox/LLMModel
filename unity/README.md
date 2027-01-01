# The Unity game

The Sanctuary and PokéBattles, moving from three.js to Unity 6.7 LTS a part at a time. Why: [ADR 0007](../docs/adr/0007-the-3d-game-moves-to-unity.md);
what comes when: [the roadmap, G4–G10](../docs/ROADMAP.md).

| Folder | What it is |
|---|---|
| `Anthropomorphic/Packages/com.anthropomorphic.rules` | The game's rules in plain C#: no Unity code, so they can be tested without it |
| `Anthropomorphic` | The Unity project: a first piece of the game (G4) |
| `rules-tests` | Builds the rules the way Unity does (C# 9, .NET Standard 2.1) and checks them |
| `get-project.ps1` | Downloads the project to Documents, or updates it |

## Opening it (Windows)

You need Unity Hub with **6000.7.1f1** and a Pokédex that is up to date and open.

1. In PowerShell. It makes `Documents\Anthropomorphic`; the same line updates it later (close Unity first):

   ```powershell
   irm https://raw.githubusercontent.com/ksotox/LLMModel/main/unity/get-project.ps1 | iex
   ```

2. Unity Hub → **Projects** → **Add** → **Add project from disk** → `Documents\Anthropomorphic\unity\Anthropomorphic`. Open it.
   The first time takes a while: Unity downloads its packages, then the project sets itself up and opens the Sanctuary.
3. In Unity: **▶ Play**, then **Connect to my Pokédex**. It opens in the browser and shows the same code as the game: choose **Connect** there.
   Tick **It may also edit the map and arenas** if you want to use the map editor. This is asked once.

   (With a key instead: **Profile → Connected programs** in the Pokédex makes one, **I have a key** in the game takes it.)

To have it as a program of its own: **Anthropómorphic → Install the game on this PC**, in the menu at the top. It gets a place on the desktop and
in the Start menu, and is removed under Windows Settings → Apps. Do it again after an update.

These are the usual keys; Esc → **Settings** changes them, and the picture, the sound, the mouse and your trainer.

| Key | Does |
|---|---|
| Esc | Pause: settings, the title, quit |
| W A S D, mouse | Walk, look round |
| Shift, Space | Run (in a battle: dodge), jump |
| E | What to do with the Pokémon beside you: follow me, pet, card, battle (mouse, WASD or 1–4; E or Esc closes) |
| 1–8 | Travel to a habitat |
| B | Battle, with the Pokémon nearest you: choose against whom, where, in what weather, in real time or in turns, alone or with a friend |
| 1–4, Q E F or click | In a battle: attack. In turns: pick with the mouse or 1–9. Esc pauses |
| Arrows, K, L, U I O P | A friend on the same PC: move, jump, dodge, attack. Or a gamepad (stick, A, B, shoulder buttons) |
| C | The computer plays both sides |
| T | Day, evening, night |
| G | Sky drop: fall from high up; Space opens the paraglider |
| E at a lift station | Ride the ski lift; Space jumps off into the paraglider |
| E → Ride | On a flying Pokémon: Space takes off and climbs, Ctrl dives, X lands, W and S faster and slower, E gets off |
| Under the paraglider | A, D turn; W faster, S slower; Ctrl descend, X land |
| E in the middle of the lake | Dive to the Reef. There: Space up, Ctrl down, Shift faster; hold Space at the surface to come back up |
| F6 | The map editor: the Sanctuary, or arenas of your own (below) |
| M | Sound on or off |
| F11 | The whole screen, or a window |
| F3 | Frames a second, and what the graphics card and processor need |
| F8 | Speed check (below); Esc stops it |

**Gamepad**: left stick walks, right stick looks, A jumps (hold: glide), B or RT runs, X meets a Pokémon, Y sky drop, LT dives, LB lands, Select goes to
the next habitat, Start pauses. In a wheel the D-pad picks (Y the fifth) and B closes.

**Does everything work?** **Anthropómorphic → Check everything** (the menu at the top; in the game: Esc → Settings, at the bottom) lets the game play through
all it has by itself: every habitat by day and night, flying, the Reef, a battle in each arena, the menus, the editor. It takes five to eight
minutes; Esc stops it. It saves `Pictures\Anthropomorphic\check-everything.html`, one file with a picture of each part, how fast it ran and every
error. Keys and the name of your Windows folder are left out, so the page can be sent to whoever is fixing things.

If something is wrong: **Window → General → Console** shows it in red. **Anthropómorphic → Set up again** (the menu at the top) makes
the project's own pictures and materials anew.

## The map editor (F6)

Needs a game that was allowed to edit (step 3), so the owner's profile. Its own keys are fixed. Everything is done with the panel on the left and the mouse:

- **Fly**: W A S D, E up, Q down, Shift faster; hold the right mouse button to look round.
- **Select**: click a tree, rock or plant; drag it, R turns it (Shift+R the other way), [ and ] its size, Delete.
- **Nature**: choose a piece and click where it goes. A red ring: it can't stand there; click and it says why.
- **Ground**, **Path**, **Water**: hold the left button to shape the ground; click along a path, Enter finishes it; click where a pond or the lake goes.
- Ctrl+Z, Ctrl+Y, Ctrl+S, or the buttons. (In the Editor, Unity may keep those keys for itself: use the buttons.) Esc leaves and asks about what isn't saved.

It is the same map as in the three.js game: an edit saved in one shows in the other. Arenas you make are in the battle menu, under Where.

## The speed check (F8), and the game as a program

F8 flies the camera past the same seven places in this game and in the three.js one, for about a minute, with nothing written over the
picture. It times every frame and saves a page with the numbers and a picture of each place, so the two can be laid side by side:

- here: `Pictures\Anthropomorphic\speed-check-unity.html` (`…-unity-editor.html` when played in the Editor);
- in the three.js Sanctuary: F8 too; the page `speed-check-web.html` is downloaded.

Both use the day's light: in the web game that is the light theme. The Editor costs speed, so measure the built game: **Anthropómorphic → Build the game and play it** (the menu at the top). It is made in
`Builds/` inside the project. Use the same window size in both games.

## What is in this first piece

The real land with your map edits, paths, water, trees, grass and habitats, from `/api/v1/game/world/sanctuary`; the trainer; all your
Pokémon, 24 of them with their models (the nearest first) and the others as their cards; both kinds of battle, on the plaza, in three stadiums, on the beach and in the Reef; what the habitats are
furnished with (palms, boat, pier, ruins, campfire, glowing mushrooms, fireflies); wind, water, birds and footsteps; day, evening and night.
Flying: the ski lift, the paraglider, the sky drop, a Pokémon's back. Under the lake: the Reef, where your Water types swim.
The map editor, and battles in arenas you made. A title, a pause menu and settings. [Both games side by side](../docs/UNITY_PARITY.md).

## How it is built

| In `Assets/` | What it does |
|---|---|
| `Scripts/SanctuaryGame.cs` | Runs everything: loads, then 60 steps a second of the rules, drawn in between |
| `Scripts/Axes.cs` | The only place that turns the contract's right-handed metres into Unity's left-handed ones |
| `Scripts/Server` | The contract's answers, and asking for them with the key |
| `Scripts/Check`, `SanctuaryGame.Tour.cs` | The speed check, and checking everything |
| `Scripts/Settings` | What the player set, how it reaches the picture, and a little less sharpness while the PC can't keep up |
| `Scripts/Edit` | The map editor: tools, camera and marks. What may be where is the server's business |
| `Scripts/World`, `Reef`, `Creatures`, `Player`, `Battle`, `UI` | Draw what the rules say. No rules here |
| `Shaders` | Ground, water, grass, trees and lettering on URP's own lighting |
| `Nature` | Quaternius' plants, trees and rocks (CC0), with simpler shapes for far away. Made by `node scripts/unity-nature.mjs` |
| `Editor` | The set-up on the first opening: makes `Assets/Generated` (not in the repository) from `public/assets/realism` |

Only CC0 and our own files are in the project, and for the Reef some code after Abyssal Garden (MIT: `Assets/ThirdPartyNotices.md`). The Pokémon and trainers come from your own Pokédex while it runs.

A file added outside Unity needs an id: `node scripts/unity-metas.mjs` (the tests check).

## The rules

| In C# | The JavaScript it follows |
|---|---|
| `TurnBased.TurnBattle` | `public/js/battle/engine.js` |
| `RealTime.RealtimeBattle`, `ComputerPlayer` | `public/js/battle/realtime.js` |
| `Movement.MoverRules` (on foot, in the air, under water) | `public/js/sanctuary/player.js` |
| `BodyPlan`, `BodyInBattle`, `CreaturePose` | `public/js/creature/body.js` |
| `Zoo` | `public/js/sanctuary/zoo.js` |
| `SteadySharpness` | `public/js/battle/perf.js` |
| `Controls.KeyMap`, `Checkup` | (Unity's own: which keys do what; what is wrong with a picture) |
| `MapEditing.cs` (pointing, undo) and `Land.Apply` | `public/js/sanctuary/mapEdits.js`, `mapDesk.js` |
| `SpeedCheck.cs` | `public/js/sanctuary/speedCheck.js`, `public/js/game/frameStats.js` |
| `Skeletons.cs` | `public/js/creature/bones.js` |
| `Reef.cs` | `public/js/reef/reefLayout.js` |
| `HumanPose.cs` | `public/js/sanctuary/rig.js` |

Positions are as in [the contract](../contracts/README.md): metres, y up, right-handed, in `double`. The Unity scene turns them round when it draws.

JavaScript is the reference until the switch. **A rule changed there** (`npm run golden`) must change here too, or the check fails.

## Testing

Needs the [.NET 10 SDK](https://dotnet.microsoft.com/download), not Unity.

```bash
dotnet test unity/rules-tests/Tests
```

That replays `contracts/golden`. To try 2,000 made-up battles in both languages as well (GitHub does on every pull request):

```bash
node scripts/golden.mjs many many-battles 1000
```

```bash
GOLDEN_DIR="$PWD/many-battles" dotnet test unity/rules-tests/Tests
```

The real-time ones are compared for their first 15 seconds. Later, a difference in a number's last digit can have grown until it matters:
of 400 whole battles 49 went apart, all after 20 seconds or more. The JavaScript rules go apart from themselves as often (48) when only
their square root is worked out another way.
