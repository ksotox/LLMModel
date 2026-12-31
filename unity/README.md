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
3. In the Pokédex: **Profile → Connected programs**, add "Unity", copy the key.
4. In Unity: **▶ Play**, paste the key, choose **Play**.

| Key | Does |
|---|---|
| W A S D, mouse | Walk, look round (click takes the mouse, Esc gives it back) |
| Shift, Space | Run (in a battle: dodge), jump |
| B | Battle with a Pokémon near you |
| 1–4 or click | Attack |
| C | The computer plays both sides |
| F3 | Frames a second, and what the graphics card and processor need |

If something is wrong: **Window → General → Console** shows it in red. **Anthropómorphic → Set up again** (the menu at the top) makes
the project's own pictures and materials anew.

## What is in this first piece

The real land with your map edits, paths, water, trees, grass and habitats, from `/api/v1/game/world/sanctuary`; the trainer; 8 of your
Pokémon with their models; one real-time battle. Not yet: the boat, real ruins and palms (simple stand-ins), sounds, menus, other
weather, the editor, flying, the Reef.

## How it is built

| In `Assets/` | What it does |
|---|---|
| `Scripts/SanctuaryGame.cs` | Runs everything: loads, then 60 steps a second of the rules, drawn in between |
| `Scripts/Axes.cs` | The only place that turns the contract's right-handed metres into Unity's left-handed ones |
| `Scripts/Server` | The contract's answers, and asking for them with the key |
| `Scripts/World`, `Creatures`, `Player`, `Battle`, `UI` | Draw what the rules say. No rules here |
| `Shaders` | Ground, water, grass, trees and lettering on URP's own lighting |
| `Nature` | Quaternius' plants, trees and rocks (CC0), with simpler shapes for far away. Made by `node scripts/unity-nature.mjs` |
| `Editor` | The set-up on the first opening: makes `Assets/Generated` (not in the repository) from `public/assets/realism` |

Only CC0 and our own files are in the project. The Pokémon and trainers come from your own Pokédex while it runs.

A file added outside Unity needs an id: `node scripts/unity-metas.mjs` (the tests check).

## The rules

| In C# | The JavaScript it follows |
|---|---|
| `TurnBased.TurnBattle` | `public/js/battle/engine.js` |
| `RealTime.RealtimeBattle`, `ComputerPlayer` | `public/js/battle/realtime.js` |
| `Movement.MoverRules` (on foot, in the air, under water) | `public/js/sanctuary/player.js` |
| `BodyPlan`, `BodyInBattle`, `CreaturePose` | `public/js/creature/body.js` |
| `Zoo` | `public/js/sanctuary/zoo.js` |
| `Skeletons.cs` | `public/js/creature/autoRig.js`, `animate.js` (bones by name) |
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
