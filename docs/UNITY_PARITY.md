# The two games side by side (G10)

What the three.js game does, and whether the Unity one does too. The three.js game stays until every line that matters to the owner is
ticked in the last column **by the owner, on the gaming PC**: none of it has been seen in Unity by anyone else.

**Built** means: the rules give the recorded results (`contracts/golden`), the code compiles against Unity 6.7's own interfaces, and where
it could be played without Unity, it was. It does not mean that it looks right.

| | In Unity | Seen by the owner |
|---|---|---|
| **The Sanctuary** | | |
| The land with your map edits, paths, lake, ponds, woods, habitats with their signs and furniture | Built | First look only |
| Day, evening, night (T), wind, water, birds, footsteps | Built (the web game has day and evening) | |
| Your Pokémon: 24 with models, the others as cards; wandering, following, petting, their card, battle | Built | First look only |
| Walking, running, jumping, gliding, swimming, stamina | Built | First look only |
| Travelling to a habitat (1–8) | Built | |
| Ski lift, paraglider, sky drop, riding a flying Pokémon, power dive | Built | |
| Your trainer: Ash, Iris, May or a model you added | Built | |
| **The Reef**: diving, your Water types, wreck, kelp, grotto, mantas, sounds | Built | |
| **PokéBattles** | | |
| In turns and in real time, against the computer (easy, normal, hard) or a friend | Built | |
| Plaza, three stadiums, beach, Reef; the weather and what it changes; arenas you made | Built | |
| **The map editor**: nature, ground, paths, ponds, the lake, undo, earlier saves, arenas | Built | |
| **Around it** | | |
| Title, pause, settings, your own keys, gamepad, whole screen or a window | Built | |
| The picture set for the PC the first time | Built: three steps, chosen in the first seconds of play | |
| Connecting to the Pokédex without copying a key | Built | |
| Installing it on your own PC, and removing it | Built: **Anthropómorphic → Install the game on this PC** | |
| The speed check (F8) | Built, in both games | |
| Lowering the sharpness by itself while the graphics card can't keep up | Built, in the built game only | |
| Checking everything by itself: a page with a picture of each part, its speed and its errors | Built, in the Unity game only | |

The quickest way to fill the last column: **Anthropómorphic → Check everything** in Unity, then look through the page it makes.

## Not in the Unity game

| What | Why |
|---|---|
| In the map editor: arrows and a ring to drag | Pieces are dragged along the ground (on a grid if you like) and turned with R |
| Deleting an arena | In the web app, where it is asked twice |
| Touch controls, the list for computers without 3D | The Unity game is for a PC with a graphics card. Phones keep the web app's Sanctuary |
| The plain trainer's three colours | The web game's stand-in figure; Unity has the trainer models |
| The server inside the game | The Windows game brings its own Pokédex for friends who have none. The Unity game needs one that is open |
| Updating by itself | It needs a place to download from: see below |

## Still to decide (the owner)

**How friends get the Unity game.** The three.js game is on GitHub Releases and updates itself. A built Unity game can go the same way, as a
part of the Windows game's installer (one program, with its server and its updates), or not at all until it has replaced the
three.js one. Building it needs the owner's Unity licence, so the owner's PC makes it. Nothing is published before that is decided.
