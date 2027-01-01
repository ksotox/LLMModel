# 0006: Other clients get a small, read-only, versioned API of their own

**Status:** accepted, 2026-12-31.

**Context.** A Unity client needs the collection, the battle data and the Sanctuary's world. The web app's own `/api` changes
whenever a page does, uses a browser cookie, and leaves the world to be worked out in JavaScript.

**Decision.**
- `/api/v1/game`, beside the existing routes, which don't change. Read-only. Its answers are written field by field, so a new
  column in the database never leaks into it.
- `contracts/openapi.yaml` is the promise. Tests check real answers against it, and fail on a field it doesn't name.
- The server works out the finished world with the game's own modules (`sanctuary/worldPlan.js`), in a worker thread, once per saved map.
- Keys, one per program: random, stored as a SHA-256, for one profile, only for this API, ended with one click.
- Results of the JavaScript rules are recorded in `contracts/golden`. Only `npm run golden` writes them.

**Why.** Otherwise the C# side would copy the land, path and planting formulas, and the two worlds would drift apart. The rules have to
be ported, so they are proven against recordings instead.

**Costs.** A new thing in the world has to be added in two places: the drawing and the contract. The walkthrough compares both.
A change that breaks 1.x needs a `/api/v2/game`.
