// The first start's speed test: behind the loading screen the game's own scene is drawn for a moment, as it
// will be played, and the graphics level is chosen from how long its frames take. Pure apart from the
// storage and the clock, which are passed in.

const DONE = 'pokedex.speedTest';
const LEVELS = ['high', 'standard', 'basic'];

/** The frame time (ms) in the middle: one hiccup doesn't count. Pure. */
export function middle(times) {
  if (!times.length) return Infinity;
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * The level to play at, after `times` (ms per frame) at `level`: the same while it keeps up 50 frames a
 * second (45 of 60 would feel uneven), else one lower; far too slow (under 20 a second), Basic at once. Pure.
 */
export function levelAfter(level, times) {
  const ms = middle(times);
  const i = Math.max(0, LEVELS.indexOf(level));
  if (ms <= 20) return LEVELS[i];
  if (ms > 50) return 'basic';
  return LEVELS[Math.min(LEVELS.length - 1, i + 1)];
}

/** Whether to test: never tested here, and no level was chosen by hand. */
export function shouldTest(storage, chosen) {
  try { return !chosen && !storage?.getItem(DONE); } catch { return false; }
}

/**
 * Run it: `nextFrame()` resolves with the time (ms) once the next frame is up. Draws at `level`, steps down
 * while it's too slow, and returns the level to keep.
 */
export async function speedTest({ level, setLevel, nextFrame, storage, stopped = () => false, settle = 20, frames = 90, ms = 1500 }) {
  let now = level;
  while (now !== 'basic') {
    for (let i = 0; i < settle && !stopped(); i++) await nextFrame(); // (a new level's first frames are getting ready)
    const times = [];
    const start = await nextFrame();
    let last = start;
    while (times.length < frames && last - start < ms && !stopped()) {
      const t = await nextFrame();
      times.push(t - last);
      last = t;
    }
    if (stopped()) return null; // (left meanwhile: test again next time)
    const next = levelAfter(now, times);
    if (next === now) break;
    now = next;
    setLevel(now);
  }
  try { storage?.setItem(DONE, now); } catch { /* storage unavailable */ }
  return now;
}
