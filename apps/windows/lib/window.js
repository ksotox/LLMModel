// The window's size and place, and where its page may go. Pure.

const SIZE = { width: 1280, height: 800 };
export const MIN = { width: 960, height: 600 };

/**
 * Where to open the window: as it was last time, if that's still on a screen (a monitor may be gone),
 * else centred by the system. `displays`: Electron's screen.getAllDisplays().
 */
export function placeWindow(saved, displays) {
  const n = (v) => (Number.isFinite(v) ? Math.round(v) : null);
  const width = Math.max(MIN.width, n(saved?.width) ?? SIZE.width);
  const height = Math.max(MIN.height, n(saved?.height) ?? SIZE.height);
  const x = n(saved?.x);
  const y = n(saved?.y);
  // Enough of its title bar must be reachable to drag it.
  const seen = x != null && y != null && displays.some(({ workArea: a }) => x + width > a.x + 120 && x < a.x + a.width - 120 && y >= a.y - 8 && y < a.y + a.height - 40);
  return {
    width, height, ...(seen ? { x, y } : {}),
    maximized: Boolean(saved?.maximized),
    fullScreen: saved?.fullScreen !== false, // (a game opens full screen, until you choose otherwise)
  };
}

/** What to do with an address a page wants to open: 'stay' (the game's own server), 'browser' or 'refuse'. */
export function whereTo(address, home) {
  let url;
  try { url = new URL(address); } catch { return 'refuse'; }
  if (url.origin === new URL(home).origin) return 'stay';
  return url.protocol === 'https:' ? 'browser' : 'refuse';
}

/** The keys the window itself listens to: 'fullscreen' for F11 and Alt+Enter, else null. */
export function windowKey({ type, key, alt, control, meta, isAutoRepeat }) {
  if (type !== 'keyDown' || isAutoRepeat || control || meta) return null;
  if (key === 'F11' && !alt) return 'fullscreen';
  if (key === 'Enter' && alt) return 'fullscreen';
  return null;
}
