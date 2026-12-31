# 0001: The Windows game is the three.js game in Electron

**Status:** accepted, 2026-12-30.

**Context.** The Sanctuary, the Reef and PokéBattles are about 16,000 lines of three.js code that open in an Edge
window. The owner wants a game that installs, has its own folder and opens in its own window.

**Decision.** Package the existing game with Electron, in `apps/windows/` with its own `package.json`. The web app keeps
no build step and gains no dependency.

**Why.** Everything already built carries over and stays one codebase with the web version. Electron ships its own
Chromium, so every PC draws with the same engine; a shell over the system's WebView2 would vary with Windows updates.

**Costs.** A large download (Chromium comes with it), a graphics ceiling set by the browser engine, and Electron
updates to keep up with for security.
