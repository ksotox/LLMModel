# The Unity game

The Sanctuary and PokéBattles, moving from three.js to Unity 6.7 LTS a part at a time. Why: [ADR 0007](../docs/adr/0007-the-3d-game-moves-to-unity.md);
what comes when: [the roadmap, G4–G10](../docs/ROADMAP.md).

| Folder | What it is |
|---|---|
| `Anthropomorphic/Packages/com.anthropomorphic.rules` | The game's rules in plain C#: no Unity code, so they can be tested without it |
| `rules-tests` | Builds the rules the way Unity does (C# 9, .NET Standard 2.1) and checks them |

There is no Unity project to open yet: that is the next step.

## The rules

| In C# | The JavaScript it follows |
|---|---|
| `TurnBased.TurnBattle` | `public/js/battle/engine.js` |
| `RealTime.RealtimeBattle`, `ComputerPlayer` | `public/js/battle/realtime.js` |
| `Movement.MoverRules` (on foot, in the air, under water) | `public/js/sanctuary/player.js` |
| `BodyPlan`, `BodyInBattle`, `CreaturePose` | `public/js/creature/body.js` |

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
