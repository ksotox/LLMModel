// The graphics level (High · Standard · Basic), kept on this device. Apart from world.js so the game's
// title screen can show and change it without loading the 3D world.

const QUALITY_KEY = 'pokedex.battleGraphics';

/** The saved choice, or null. */
export function chosenQuality() {
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    if (['high', 'standard', 'basic'].includes(saved)) return saved;
  } catch { /* storage unavailable */ }
  return null;
}

/**
 * "high", "standard" or "basic": the saved choice; otherwise basic without a graphics card (software
 * rendering: virtual machines, remote desktops, missing drivers), standard on phones and small
 * machines, high elsewhere.
 */
export function preferredQuality(renderer) {
  const saved = chosenQuality();
  if (saved) return saved;
  let name = '';
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch { /* unknown */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'basic';
  if (matchMedia('(max-width: 720px)').matches || (navigator.hardwareConcurrency ?? 8) <= 4) return 'standard';
  return 'high';
}

export function saveQuality(q) {
  try { localStorage.setItem(QUALITY_KEY, q); } catch { /* storage unavailable */ }
}
