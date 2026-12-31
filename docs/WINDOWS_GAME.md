# The Windows game

The Sanctuary, the Reef and PokéBattles in a window of their own, sharing your Pokédex. Plan: [ROADMAP](ROADMAP.md)
(G0–G5). Reasons: [`adr/`](adr/README.md). Today it starts from a command; the installer is G2.

## How it fits together

```text
apps/windows/main.js (Electron)
  ├─ lib/find.js     where your Pokédex is: installed · elsewhere (remoteUrl) · none yet
  ├─ lib/server.js   use the server that's running, or start it (functions shared with desktop/launcher.mjs)
  ├─ lib/window.js   the window's place, F11, where pages may go
  └─ shows /game.html from that server
        └─ js/game/shell.js   title · loading · pause, round the same pages the Pokédex has
```

| Your PC has | The game uses | Address |
|---|---|---|
| The Pokédex installed (`%LOCALAPPDATA%\Pokedex\config.json`) | its collection, and its own server code | its port (3000) |
| A Pokédex set to `remoteUrl` | that server | that address |
| No Pokédex | a new collection in `%LOCALAPPDATA%\PokedexSanctuary\data` | port 3417 |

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

## Security

The page is sandboxed, with no Node access and one function of its own (`gameWindow.quit`). Pages stay on the game's
server; other `https` links open in your browser; everything else is refused.

## Working on it

- In the project folder: `npm install`, then in `apps/windows`: `npm install`, `npm start`. `/game.html` also works in a browser.
- `npm test` in `apps/windows` drives the real window from first start to quit (CI runs it on Windows; Linux: `xvfb-run -a npm test`).
  Its parts are tested without Electron in `tests/windowsGame.test.js`, `runtimeLease.test.js` and `gameShell.test.js`.
- The log is `%LOCALAPPDATA%\PokedexSanctuary\game.log`. The name is in `public/js/game/name.js`.
