# 0007: The Sanctuary and PokéBattles move to Unity

**Status:** accepted by the owner, 2026-12-31. Replaces [0003](0003-unity-only-after-a-benchmark.md).

**Context.** 0003 made Unity a test: one small prototype, then a benchmark to decide. The owner has now decided to move. The
long-term goal is a high-end 3D world, and the first measurements suggest the processor holds the three.js Sanctuary back.

**Decision.**
- The 3D game is rebuilt in **Unity 6.7 LTS** with the Universal Render Pipeline, one part at a time (roadmap G4–G10): the Sanctuary first,
  then PokéBattles, flying and the Reef, the editors.
- The Pokédex (collection, scanner, prices, server) stays as it is. Unity reads it through `/api/v1/game` ([0006](0006-a-versioned-contract-for-other-clients.md)).
- The benchmark stays, as a **quality check** (G5): 1% low ≥ 60 fps at 1440p, and clearly better looking. Missed: that is fixed
  before more moves.
- The three.js game stays, and keeps working, until the Unity one does everything it does.
- Not the Unity 7 beta: a comparison made on a beta would say little. Moving later is looked at when it is released.

**Why now.** The rules are already proven to be the same (below), so what is left is mostly drawing.

**The rules.** `unity/Anthropomorphic/Packages/com.anthropomorphic.rules` is plain C# with no Unity code. It is tested without Unity against the
recordings ([0004](0004-layers-and-reference-rules.md)) and against 2,000 made-up battles on every pull request. JavaScript stays the
reference until the switch.

**Costs.** About 17,000 lines of 3D code are replaced; the drawing can't be carried over, only its layout and rules. Until the switch,
a rule change is made twice. How it looks can only be judged on a PC with a graphics card.
