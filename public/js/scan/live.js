// The live scanner's sums (pure, tested in Node): how big a frame the card finder works on, what part
// of the camera picture a zoom keeps, and whether the cards in view have held still.

/** The detection frame for a video of `w` × `h`: the longer side at most `edge` (it keeps its shape). */
export function detectionSize(w, h, edge = 1024) {
  const k = Math.min(1, edge / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** The middle part of a `w` × `h` picture a digital zoom of `zoom` keeps: { x, y, width, height }. */
export function zoomRect(w, h, zoom = 1) {
  const z = Math.max(1, zoom);
  const width = w / z;
  const height = h / z;
  return { x: (w - width) / 2, y: (h - height) / 2, width, height };
}

const centre = (q) => ({ x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 });
const width = (q) => (Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) + Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)) / 2;

/**
 * Have the cards held still since the last frame? Each card now is matched to the nearest card then (so
 * the finder listing them in another order, or one more or fewer at the edge, doesn't count as moving);
 * a card has held still when it moved less than `share` of its own width. True when every card in view
 * now was there before and held still.
 */
export function heldStill(before, now, { share = 0.06 } = {}) {
  if (!now.length || !before.length) return false;
  const was = before.map(centre);
  return now.every((q) => {
    const c = centre(q);
    const tol = Math.max(6, width(q) * share);
    return was.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < tol);
  });
}

/** Quads found in a small detection frame, back in the camera picture's pixels (`k`: picture ÷ frame; `at`: the zoom's offset). */
export function toPicture(quads, k, at = { x: 0, y: 0 }) {
  return quads.map((q) => q.map((p) => ({ x: at.x + p.x * k, y: at.y + p.y * k })));
}
