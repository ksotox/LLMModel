// Holding the mouse for looking around (pointer lock).

/**
 * Hold the mouse on `el`. `raw`: the mouse's own movement, without the pointer acceleration Windows adds
 * for the desktop (the same hand movement then always turns the camera the same). Where the browser
 * can't, it is held the usual way.
 */
export async function lockMouse(el, { raw = true } = {}) {
  if (!el.requestPointerLock) return;
  try {
    await el.requestPointerLock(raw ? { unadjustedMovement: true } : undefined);
  } catch (err) {
    // (Any other refusal means not now: Esc was just pressed, or the page isn't in front.)
    if (raw && err?.name === 'NotSupportedError') await Promise.resolve(el.requestPointerLock()).catch(() => {});
  }
}
