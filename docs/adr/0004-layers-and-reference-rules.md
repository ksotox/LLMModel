# 0004: Rules, drawing, assets and saving are separate; the JavaScript rules are the reference

**Status:** accepted, 2026-12-30.

**Context.** A second client can only play the same game if the rules and data don't depend on the web page.

**Decision.**
- **Rules** (battles, movement, creatures, the land, map layouts) are plain JavaScript: no three.js, page or network.
- **Drawing** reads their state. It never asks the server for data.
- **Data** goes through `public/js/game/gateway.js`, the only game file that knows the server's addresses. The server
  owns the database.
- **Static files** (textures, the nature pack) are loaded by the asset loaders.
- `tests/architecture.test.js` enforces this, following imports all the way down.
- The JavaScript rules are the reference. Another client proves itself against results recorded from them (G3).

**Why.** Two hand-kept rule sets drift apart. Recorded results show it at once.

**Costs.** A rule change must update the recordings on purpose, and later the C# port too.
