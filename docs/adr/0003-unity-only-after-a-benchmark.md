# 0003: Unity is prototyped (URP) and measured before any rewrite

**Status:** replaced by [0007](0007-the-3d-game-moves-to-unity.md), 2026-12-31. Accepted 2026-12-30.

**Context.** The long-term goal is a high-end 3D Sanctuary and battles. A native engine may look and run better, but
means rewriting the game.

**Decision.** Build one small Unity prototype (a 128 m piece of the Sanctuary and one recorded battle) with the Universal
Render Pipeline, and compare it with the three.js game on the owner's PC. The rule for going on is fixed before
measuring (roadmap G5). Until then no feature moves.

**Why URP.** Unity puts its new work there and recommends it for new projects; HDRP is in maintenance.

**Costs.** The prototype may be thrown away. What it needs from the server (documented API, recorded rule results) is
useful either way.
