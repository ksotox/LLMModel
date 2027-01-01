// Where the ski lift runs (skiLift.js draws it): liftLine() places the towers so the rope clears the
// ground; ropeAt(), seatAt() and chairAt() say where a point of the rope, a seat, or a chair going round
// is at any moment. Pure (tested in Node; recorded for the Unity game).

/** The seat's drop below the rope, and the rope's height above a station's deck (the seat at knee height). */
export const SEAT_DROP = 2.4;
export const ROPE_HEIGHT = SEAT_DROP + 0.55;
/** The two sides of the loop: up on one side of the towers, down on the other (metres from the middle). */
export const SIDE = 1.5;
/** The chairs' speed along the rope (m/s). */
export const LIFT_SPEED = 5;

/**
 * Where the rope runs from `base` to `top` ({ x, y, z } stations): its heads (the stations' bullwheels
 * and the towers' tops), placed so that the rope, sagging between them, keeps `clearance` metres of air
 * under the chairs everywhere but near the stations (high enough to jump off into the paraglider). `heightAt(x, z)`: the land. Returns { heads: [{ x, y, z, s }], length }
 * (s: distance along the line in plan). Pure.
 */
export function liftLine(base, top, heightAt, { clearance = 8, spacing = 30 } = {}) {
  const length = Math.hypot(top.x - base.x, top.z - base.z);
  const spans = Math.max(2, Math.ceil(length / spacing));
  const at = (s) => ({ x: base.x + ((top.x - base.x) * s) / length, z: base.z + ((top.z - base.z) * s) / length });
  const heads = [];
  for (let i = 0; i <= spans; i++) {
    const s = (length * i) / spans;
    const p = at(s);
    const ground = i === 0 ? base.y : i === spans ? top.y : heightAt(p.x, p.z);
    heads.push({ ...p, s, ground, y: ground + (i === 0 || i === spans ? ROPE_HEIGHT : clearance + SEAT_DROP + 2) });
  }
  // Raise the towers until the rope clears the land by `clearance` under the chairs (a few rounds: a
  // raised tower lifts the spans on both of its sides).
  for (let round = 0; round < 12; round++) {
    let raised = false;
    for (let i = 0; i < spans; i++) {
      const a = heads[i];
      const b = heads[i + 1];
      let need = 0;
      for (let k = 1; k < 16; k++) {
        const u = k / 16;
        const s = a.s + (b.s - a.s) * u;
        const p = at(s);
        const rope = a.y + (b.y - a.y) * u - sagAt(b.s - a.s, u);
        // (Near a station the chairs come down to the deck: the clearance needed grows with distance.)
        const room = Math.min(clearance, 0.5 + Math.min(s, length - s) * 0.4);
        need = Math.max(need, heightAt(p.x, p.z) + room + SEAT_DROP - rope);
      }
      if (need > 0.01) {
        // Lift whichever end is a tower (stations stay put).
        if (i > 0) { a.y += need; raised = true; }
        if (i + 1 < spans) { b.y += need; raised = true; }
      }
    }
    if (!raised) break;
  }
  return { heads, length };
}

/** How far the rope sags below the straight line, `u` (0…1) of the way along a span `span` long. */
function sagAt(span, u) {
  return span * 0.025 * 4 * u * (1 - u);
}

/** The rope's middle at distance `s` along the line (in plan): { x, y, z, heading }. Pure. */
export function ropeAt(line, s) {
  const { heads } = line;
  const t = Math.max(0, Math.min(line.length, s));
  let i = 0;
  while (i < heads.length - 2 && heads[i + 1].s < t) i++;
  const a = heads[i];
  const b = heads[i + 1];
  const u = (t - a.s) / (b.s - a.s || 1);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u - sagAt(b.s - a.s, u),
    z: a.z + (b.z - a.z) * u,
    heading: Math.atan2(b.x - a.x, b.z - a.z), // up the line
  };
}

/**
 * Where a seat is on the rope: `s` along the line, going up (`up` true) or down. Seats going up hang on
 * one side of the towers, seats coming down on the other. { x, y, z, heading } (heading: the way the
 * seat faces, which is the way it travels). Pure.
 */
export function seatAt(line, s, up = true) {
  const r = ropeAt(line, s);
  const side = up ? SIDE : -SIDE;
  // (cos h, −sin h): across the line, level.
  return {
    x: r.x + Math.cos(r.heading) * side,
    y: r.y - SEAT_DROP,
    z: r.z - Math.sin(r.heading) * side,
    heading: up ? r.heading : r.heading + Math.PI,
  };
}

/** A chair going round the loop: `u` 0…1 (up the first half, down the second). Pure. */
export function chairAt(line, u) {
  const k = ((u % 1) + 1) % 1;
  return k < 0.5 ? seatAt(line, k * 2 * line.length, true) : seatAt(line, (1 - (k - 0.5) * 2) * line.length, false);
}
