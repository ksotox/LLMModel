# Contracts: what another game client can build on

The Pokédex server and the JavaScript game rules, described so a client that isn't this web page ([the Unity one](../unity/README.md))
can use them without reading the code. Why: [`docs/adr/0006`](../docs/adr/0006-a-versioned-contract-for-other-clients.md).

| File | What it is | Checked by |
|---|---|---|
| [`openapi.yaml`](openapi.yaml) | `/api/v1/game`: every address and the exact shape of every answer (OpenAPI 3.1) | `tests/gameApi.test.js`: real answers must fit, with nothing the contract doesn't name |
| [`golden/*.json`](golden) | What the JavaScript rules do: random numbers, whole battles, movement, creature sizes | `tests/golden.test.js`: the rules still do the same |

## Connecting

1. Get a key, in one of two ways. Either way the server keeps only its SHA-256.
   - **The game asks** (since 1.4.0, no copying): `POST /api/v1/game/connect` with `{ "name": "My game" }` gives a `code`, a `secret` and how
     long they last. Show the code and open `/#/connect/<code>` in the player's browser. Ask `POST /api/v1/game/connect/answer` with
     `{ "secret" }` every two seconds until it is `ready` (with the `key`, given once), `refused` or `gone`.
   - **By hand:** in the Pokédex, **Profile → Connected programs → Make a key**. It is shown once.
2. Send it with every request:

   ```bash
   curl -H "Authorization: Bearer pdx_…" http://127.0.0.1:3000/api/v1/game/roster
   ```

A key reads one profile's Pokémon, the Sanctuary's map, the arenas, the trainers and the asset list. It changes nothing unless its owner ticked
**May edit the map and arenas** when making it (the owner's profile only), and never sees prices, notes, storage places or photos. **Disconnect** ends it at once; so does changing the password.
Files under `/assets/` need no key.

## Versions

- `GET /api/v1/game` says the contract's version (`contract`). Check that it starts with `1.`.
- Within 1.x, answers only gain fields: **ignore fields you don't know**. Anything else becomes `/api/v2/game`.
- `/world/sanctuary` and its heights carry an `ETag`: send it back as `If-None-Match`, and unchanged worlds answer 304.

## Units and axes

- Metres, seconds, kilograms, radians. **y is up**, and the axes are **right-handed** (as in three.js and glTF).
- The Sanctuary's plaza is the origin. North is −z, east is +x.
- `turn` and `facing` turn about y: 0 looks along +z, and a quarter turn (π/2) looks along +x: `forward = (sin a, 0, cos a)`.
- Colours in textures are sRGB, except normal and roughness maps.

### To Unity

Unity is left-handed, y up. This is the one conversion to use, everywhere:

| Here | In Unity |
|---|---|
| position or direction `(x, y, z)` | `(−x, y, z)` |
| `turn`, `facing` (radians) | `Quaternion.Euler(0, −degrees, 0)` |
| rotation `(x, y, z, w)` | `(x, −y, −z, w)` |
| triangle `a, b, c` | `a, c, b` |

Mirroring x keeps "forward" along +z. **To check in G4:** a glTF importer does its own conversion, and importers differ in
which axis they mirror. Place one nature model with a known `turn` beside this table's result before trusting either.

## The Sanctuary's world

`/world/sanctuary` has the owner's map edits already applied: moved water, raised land, added and removed pieces.

- **Ground:** `points` × `points` float32 heights (little-endian) from `ground.heights.url`, x fastest, then z.
  Each square is two flat triangles split from (i, j+1) to (i+1, j). Follow that split and feet touch the drawn ground.
  (The JavaScript game draws it 3 cm under the height its trainer walks on, so that paths and shadows lie on top.)
- **Nature:** `model` is a node's name in the `nature-models` asset. Put it at x, y, z, scale it, turn it.
- **Props** (the pier, the fire pit, signs) are drawn in code here: `kind`, place, turn and size say what goes where.
- **Solid things** have a `radius`. **Grass** isn't listed: grow your own where there is no water, path or plaza.
- Creatures aren't placed: pick each one's home from `roster[].habitat` and `habitats`.

## Editing the map (since 1.3.0)

The rules of editing stay on the server, so a client can't get them wrong:

1. `GET /maps`: whether this key may edit, what can be placed, and the sizes allowed.
2. `GET /maps/sanctuary`: the map. Keep it, and send it back as it came; you needn't look inside.
3. `POST /maps/sanctuary/edit` with `{ map, edit }`: either a `problem` in plain words, or the new `map` and the `changes` to the world
   you show. Nothing is saved. `{ map, to }` goes to another map you kept: that is undo. `check: true` only asks whether it can be.
4. `PUT /maps/sanctuary` saves. 409: someone else saved first.

A brush stroke can be sent in parts while it goes on: give the first answer's `target` back with each later part.
Arenas work the same way under `/maps/arenas`.

## The recordings

They are the proof that another client's rules play the same game ([0004](../docs/adr/0004-layers-and-reference-rules.md)).
Numbers may differ by 1 in a million; everything else must be equal. The creatures are made up.

| File | To replay it |
|---|---|
| `rng.json` | `createRng(seed)`, then compare the first eight values |
| `turn-battles.json` | Start the battle with the seed and weather, play each `turns[].action`, compare its `events`; at the end `hp` and `winner` |
| `realtime-battles.json` | 60 steps a second. `inputs` play side 0 (an entry holds until the next); null means the computer plays both, side 0 choosing first. Compare `events` and a snapshot every 30 steps |
| `movement.json` | 60 steps a second. Hold each `inputs` entry for its seconds; `ground` and `sea` are built as in `testGround()` in [`scripts/golden.mjs`](../scripts/golden.mjs). Compare a state every 15 steps |
| `creatures.json` | A species in, its drawn heights, way of moving and battle body out |
| `poses.json` | A way of moving and a moment in, the angles of its limbs out |
| `trainer.json` | What the trainer is doing and how their limbs are then; their bones by name |
| `flying.json` | The ski lift over two hills: its towers, seats and chairs; and where a rider sits on a Pokémon |
| `reef.json` | The Reef: its seabed, where everything stands, a school of fish, Pokémon drifting about |
| `zoo.json` | Cards in, where each Pokémon lives; then 60 steps a second of wandering and following, a state every 120 steps. The land is `zoo()`'s in the same script |
| `skeletons.json` | A model's bounds in, the bones it gets and what moves each point; and bones sorted by their names |

Missing values: an obstacle's `h` of null is a wall nothing jumps over.

A rule changed on purpose? Record again, and say so in the pull request, because every other client must follow:

```bash
npm run golden
```

## What may be reused

`/assets` lists every file with its licence. `fanContent: true` shows someone else's character: fine for playing at home, but
**don't commit it to a Unity project** or show it in public material. Models from `/models/` are always that.
