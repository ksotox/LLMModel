# Architecture decision records

One page per decision that is expensive to change: what was decided, why, and what it costs. A record is never
rewritten; a later one replaces it.

| # | Decision | Status |
|---|---|---|
| [0001](0001-electron-for-the-windows-game.md) | The Windows game is the three.js game in Electron | Accepted |
| [0002](0002-one-server-per-collection.md) | One server per collection; every app connects to it | Accepted |
| [0003](0003-unity-only-after-a-benchmark.md) | Unity is prototyped (URP) and measured before any rewrite | Replaced by 0007 |
| [0004](0004-layers-and-reference-rules.md) | Rules, drawing, assets and saving are separate; the JavaScript rules are the reference | Accepted |
| [0005](0005-public-releases-that-update-themselves.md) | The game is published as GitHub releases and updates itself | Accepted |
| [0006](0006-a-versioned-contract-for-other-clients.md) | Other clients get a small, read-only, versioned API of their own | Accepted |
| [0007](0007-the-3d-game-moves-to-unity.md) | The Sanctuary and PokéBattles move to Unity 6.7 LTS, a part at a time | Accepted |
