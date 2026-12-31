# The Windows game: Anthropómorphic

The Sanctuary, the Reef and PokéBattles in a window of their own, sharing your Pokédex. Plan: [ROADMAP](ROADMAP.md)
(G0–G5). Reasons: [`adr/`](adr/README.md). Players install it from the [newest release](https://github.com/ksotox/LLMModel/releases/latest).

## How it fits together

```text
apps/windows/main.js (Electron)
  ├─ lib/find.js     where your Pokédex is: installed · elsewhere (remoteUrl) · none yet
  ├─ lib/server.js   use the server that's running, or start it (functions shared with desktop/launcher.mjs)
  ├─ lib/window.js   the window's place, F11, where pages may go
  ├─ lib/updates.js  new versions, installed when the game closes
  └─ shows /game.html from that server
        └─ js/game/shell.js   title · loading · pause, round the same pages the Pokédex has
```

| Your PC has | The game uses | Address |
|---|---|---|
| The Pokédex installed (`%LOCALAPPDATA%\Pokedex\config.json`) | its collection, and its own server code | its port (3000) |
| A Pokédex set to `remoteUrl` | that server | that address |
| No Pokédex | a new collection in `%LOCALAPPDATA%\Anthropomorphic\data` | port 3417 |

A server the game starts answers this PC only (`127.0.0.1`), so phones can't reach it until the Pokédex starts it itself.

## Two apps, one server

- **Lease** (`server/runtimeLease.js`, `/api/desktop/lease`, this PC only): each open app renews one every 10 s. Whoever
  started the server stops it only when no other app is open. "Restart to update" is refused while the game is open.
- **Start lock** (`starting.lock` beside the launcher): one app at a time starts or updates the server, so the game
  never opens the collection while an update is moving it.
- **Crashes:** a lease ends by itself after 35 s; a lock whose app is gone is taken over; a server whose app is gone
  stops once nobody uses it; a game whose server goes away starts it again at the same address.

## Pausing

`game/session.js` holds what is being played. The pages call `startPlaying()`, `drawn()` and `end()`; while paused they
draw and move nothing. Esc, losing the mouse to Esc, and switching to another window pause. A turn-based battle's messages
run on, since nothing in it depends on time.

## Smooth from the first step

- **Loading screen:** stays until the world is drawn, its scenery is in, its shaders are built and the four nearest Pokémon have
  loaded (15 s at most, since models may come from the internet).
- **First-run speed test** (`game/speedTest.js`): draws the real Sanctuary behind the loading screen with the resolution held still,
  and steps down a level while the middle frame takes over 20 ms. Never overrides a level chosen by hand.
- **Fast graphics card:** requested on PCs with two. **Raw mouse** (`game/mouse.js`): no Windows pointer acceleration; ⚙ Mouse turns it off.
- **The graphics driver restarts:** the page starts over where it was; twice in 5 minutes, one level lower.

## The installer and releases

- `npm run dist` (on Windows): `build/stage.mjs` gathers only the files the game needs into `out/app`, laid out like this project, and
  electron-builder (`builder.config.mjs`) makes `out/Anthropomorphic-Setup-<version>.exe`. Per user, no administrator needed, not signed.
- `npm run test:installer`: installs it quietly, plays the installed game through, lets it update
  itself to a made-up version 99, uninstalls it and checks the collection stayed.
- **To release:** raise `version` in `apps/windows/package.json` (and edit `RELEASE_NOTES.md`). Merged to `main`, `release-game.yml` builds,
  tests and publishes it, and installed games update themselves. Other changes reach players with the next version.
- **To try a pull request's game:** its CI run keeps the installer as `Anthropomorphic-Setup` for 14 days.
- **The icon:** `build/icon.mjs` draws it (`npm run icon`).

## Security

The page is sandboxed, with no Node access and one function of its own (`gameWindow.quit`). Pages stay on the game's
server; other `https` links open in your browser; everything else is refused.

## Other clients

A second client, such as the planned Unity prototype, uses `/api/v1/game` with a key from Profile → Connected programs:
[`contracts/README.md`](../contracts/README.md).

## Working on it

- In the project folder: `npm install`, then in `apps/windows`: `npm install`, `npm start`. `/game.html` also works in a browser.
- `npm test` in `apps/windows` drives the real window from first start to quit (CI runs it on Windows; Linux: `xvfb-run -a npm test`).
  Its parts are tested without Electron in `tests/windowsGame.test.js`, `runtimeLease.test.js` and `gameShell.test.js`.
- The log is `%LOCALAPPDATA%\Anthropomorphic\game.log`. The name is in `public/js/game/name.js`.
