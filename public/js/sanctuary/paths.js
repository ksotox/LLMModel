// The Sanctuary's dirt paths: worn trails from the plaza to every habitat's sign, to the ski lift and out
// into the forest. One layout for everything that needs it: the ground is painted dirt along them, the
// grass and trees keep off them, the stepping stones lie on them, and the hills flatten under them.
// Pure (tested in Node).
//
//   buildPaths({ habitats, shore, liftBase, liftPad }) → { lines, distance(x, z), mask(x, z) }
//
// lines: [{ id, points: [[x, z], …] }] (a point every STEP metres); distance: metres to the nearest path's
// middle (exact within REACH, 99 beyond); mask: 1 on a path, fading to 0 at its edge (WIDTH out).

/** Half a path's width (m), and the spacing of its points. */
export const WIDTH = 1.35;
export const STEP = 2;
const PLAZA = 9; // the paths start at the plaza's edge
const CELL = 8;
/** The lake's sign stands this far back from the water. */
export const SIGN_BACK = 5.5;
/** distance() is exact up to this far from a path (and 99 beyond). */
export const REACH = 14;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A wavy line from a to b through `via` (gentle bends, none at the ends). */
function trail(points, seed) {
  const out = [];
  for (let k = 0; k < points.length - 1; k++) {
    const [x0, z0] = points[k];
    const [x1, z1] = points[k + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / STEP));
    const sx = -(z1 - z0) / len;
    const sz = (x1 - x0) / len;
    const sway = Math.min(2.2, len * 0.06);
    for (let i = k === 0 ? 0 : 1; i <= n; i++) {
      const t = i / n;
      const side = Math.sin(t * Math.PI) * (Math.sin(t * 5.3 + seed) * 0.7 + Math.sin(t * 2.1 + seed * 1.7) * 0.3) * sway;
      out.push([x0 + (x1 - x0) * t + sx * side, z0 + (z1 - z0) * t + sz * side]);
    }
  }
  return out;
}

const from = (x, z) => { const d = Math.hypot(x, z) || 1; return [(x / d) * PLAZA, (z / d) * PLAZA]; };

/** The path from the plaza to the lake's sign, for a lake at (x, z) with its shore that far out. */
export function shoreLine({ x, z, shore }) {
  const d = Math.hypot(x, z) || 1;
  const back = shore + SIGN_BACK + 1.6;
  const end = [x - (x / d) * back, z - (z / d) * back];
  return { id: 'shore', points: trail([from(...end), end], 0.4) };
}

export function buildPaths({ habitats, shore, liftBase, liftPad = 9 }) {
  const lines = [];
  // To each habitat's sign (the side facing the plaza; the shore's by the water), stopping just short of it.
  habitats.forEach((h, i) => {
    if (h.id === 'meadow') return;
    if (h.id === 'shore') { lines.push(shoreLine({ x: h.x, z: h.z, shore })); return; }
    const d = Math.hypot(h.x, h.z) || 1;
    const back = h.r * 0.8 + 1.6;
    const end = [h.x - (h.x / d) * back, h.z - (h.z / d) * back];
    const via = [];
    // On into the forest past the woods and the plain: trails to wander.
    if (h.id === 'woods') via.push([h.x - 12, h.z + 9], [-92, -30]);
    if (h.id === 'plain') via.push([h.x + 14, h.z + 10], [12, 96]);
    lines.push({ id: h.id, points: trail([from(...end), end, ...via], i * 1.9 + 0.4) });
  });
  // To the ski lift's base, stopping at its pad.
  const ld = Math.hypot(liftBase.x, liftBase.z) || 1;
  const pad = [liftBase.x - (liftBase.x / ld) * (liftPad + 1), liftBase.z - (liftBase.z / ld) * (liftPad + 1)];
  lines.push({ id: 'lift', points: trail([from(...pad), pad], 7.7) });
  return pathLookup(lines);
}

/** Lines ([{ id, points }]) with their lookups: { lines, segments, distance(x, z), mask(x, z) }. */
export function pathLookup(lines) {
  // Every segment in the cells it touches.
  const cells = new Map();
  const segs = [];
  for (const line of lines) {
    for (let i = 0; i < line.points.length - 1; i++) {
      const [ax, az] = line.points[i];
      const [bx, bz] = line.points[i + 1];
      const s = [ax, az, bx, bz];
      segs.push(s);
      const reach = REACH;
      for (let cx = Math.floor((Math.min(ax, bx) - reach) / CELL); cx <= Math.floor((Math.max(ax, bx) + reach) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(az, bz) - reach) / CELL); cz <= Math.floor((Math.max(az, bz) + reach) / CELL); cz++) {
          const k = `${cx},${cz}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(s);
        }
      }
    }
  }
  const far = 99;
  /** Metres to the nearest path's middle (99 when none is within REACH). */
  const distance = (x, z) => {
    const list = cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return far;
    let best = far;
    for (const [ax, az, bx, bz] of list) {
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best > REACH ? far : best;
  };
  /** 1 on a path, fading to 0 at its edge, with a slightly ragged border. */
  const mask = (x, z) => {
    const d = distance(x, z);
    if (d >= WIDTH * 1.25) return 0;
    const ragged = Math.sin(x * 1.7 + z * 0.9) * 0.12 + Math.sin(x * 0.6 - z * 2.3) * 0.1;
    return 1 - smooth(WIDTH * 0.6, WIDTH * (1.05 + ragged), d);
  };
  return { lines, segments: segs, distance, mask };
}
