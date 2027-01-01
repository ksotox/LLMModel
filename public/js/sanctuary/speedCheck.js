// The speed check (F8): the same flight through the Sanctuary in this game and in the Unity one
// (unity/, Rules SpeedCheck), so their speed and their looks can be compared like for like. Six views
// stand still for a few seconds each, then the camera flies once round the plaza. Pure: where the camera
// is at a moment; the page flies it, times the frames and saves the report.

/** Camera and target: x, z, and metres above the ground (or the water) there. */
export const VIEWS = [
  { id: 'plaza', name: 'From the plaza to the lake', from: [0, 9, 1.9], to: [27, -21, 1] },
  { id: 'shore', name: 'The lake shore', from: [13, -6, 1.8], to: [31, -25, 0.5] },
  { id: 'woods', name: 'Into the woods', from: [-20, -3, 1.7], to: [-40, -10, 2.5] },
  { id: 'ruins', name: 'The old ruins', from: [-7, -12, 1.8], to: [-15, -25, 1] },
  { id: 'rocks', name: 'The warm rocks', from: [20, 14, 2], to: [33, 27, 0.6] },
  { id: 'above', name: 'Over the meadow', from: [-6, 52, 16], to: [4, -20, 0] },
];
export const SETTLE = 1.5; // seconds to let a new view finish loading and easing, not measured
export const LOOK = 4; // seconds each view is measured
export const FLIGHT = 24; // seconds once round the plaza
const ROUND = { radius: 15, up: 3, ahead: 0.7, far: 30, lookUp: 2 };

const EACH = SETTLE + LOOK;
export const LENGTH = VIEWS.length * EACH + SETTLE + FLIGHT;
/** What is measured, in order: the views, then the flight. */
export const PARTS = [...VIEWS.map((v) => ({ id: v.id, name: v.name })), { id: 'flight', name: 'Once round the plaza' }];

/** `t` seconds in: { part (its place in PARTS), measuring, from, to }, or null when it is over. */
export function checkAt(t) {
  if (!(t >= 0) || t >= LENGTH) return null;
  const part = Math.min(VIEWS.length, Math.floor(t / EACH));
  const into = t - part * EACH;
  if (part < VIEWS.length) return { part, measuring: into >= SETTLE, from: VIEWS[part].from, to: VIEWS[part].to };
  const a = (Math.max(0, into - SETTLE) / FLIGHT) * Math.PI * 2;
  return {
    part, measuring: into >= SETTLE,
    from: [Math.cos(a) * ROUND.radius, Math.sin(a) * ROUND.radius, ROUND.up],
    to: [Math.cos(a + ROUND.ahead) * ROUND.far, Math.sin(a + ROUND.ahead) * ROUND.far, ROUND.lookUp],
  };
}

const safe = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * One page with everything in it. `about`: { game, screen, card, level }; `parts`: [{ name, stats, picture }]
 * (`stats` from frameStats, `picture` a data: address or null).
 */
export function checkReport(about, parts) {
  const rows = parts.map((p) => `<tr><td>${safe(p.name)}</td><td>${p.stats.fps}</td><td>${p.stats.low1}</td><td>${p.stats.p99}</td><td>${p.stats.worst}</td></tr>`).join('\n');
  const pictures = parts.filter((p) => p.picture).map((p) => `<h2>${safe(p.name)}</h2>\n<img src="${p.picture}" alt="">`).join('\n');
  return `<!doctype html>
<meta charset="utf-8">
<title>Speed check: ${safe(about.game)}</title>
<style>body{font:16px system-ui;margin:2rem auto;max-width:1100px;padding:0 1rem}td,th{padding:.3rem 1rem;text-align:right}td:first-child,th:first-child{text-align:left}img{width:100%}</style>
<h1>Speed check: ${safe(about.game)}</h1>
<p>${safe(about.screen)} · ${safe(about.level)} · ${safe(about.card)}</p>
<table>
<tr><th>Where</th><th>Frames a second</th><th>1% low</th><th>99% within (ms)</th><th>Slowest (ms)</th></tr>
${rows}
</table>
${pictures}
`;
}
