// What the game is doing right now, shared by its 3D pages (Sanctuary, Reef, a battle) and the game's own
// screens (shell.js): is something being played, has it drawn yet, and is it paused. A page that is paused
// draws nothing and moves nothing. In the Pokédex web app nobody pauses, so nothing changes there. Pure.

let game = null; // { canPause, openSettings, ready, level, frames }
let paused = false;
let testing = false;
const watchers = new Set();

function setPaused(on) {
  if (paused === on) return;
  paused = on;
  for (const fn of [...watchers]) fn(on);
}

/**
 * A 3D page starts. `canPause()`: false while it has a dialog of its own open (Esc closes that first).
 * `openSettings()`: its ⚙ menu, if it has one. `ready()`: its scenery and what's nearest have loaded.
 * `level`: { get(), set(q) }, its graphics level. Returns { drawn() (call after each frame), end() }.
 */
export function startPlaying({ canPause = () => true, openSettings = null, ready = () => true, level = null } = {}) {
  const mine = { canPause, openSettings, ready, level, frames: 0 };
  game = mine;
  testing = false;
  setPaused(false);
  return {
    drawn() { mine.frames++; },
    end() {
      if (game !== mine) return; // (another page has started since)
      game = null;
      setPaused(false);
    },
  };
}

export const isPlaying = () => game !== null;
/** Frames the page being played has drawn (0: still getting ready). */
export const framesDrawn = () => game?.frames ?? 0;
/** Everything you'd see first has loaded (the loading screen waits for it). */
export const isReady = () => game?.ready() ?? true;
export const graphicsLevel = () => game?.level ?? null;
/** The speed test is measuring (speedTest.js): the page keeps its resolution and effects as they are. */
export const isTesting = () => testing;
export const setTesting = (on) => { testing = on; };
export const settingsOpener = () => game?.openSettings ?? null;

export const isPaused = () => paused;
/** Pause what is being played. False when nothing is, or a dialog of its own is open. */
export function pauseGame() {
  if (!game || paused || !game.canPause()) return false;
  setPaused(true);
  return true;
}
export const resumeGame = () => setPaused(false);
/** Call `fn(paused)` on each change. Returns a function that stops it. */
export function onPause(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}
