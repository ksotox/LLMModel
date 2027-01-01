// The owner's changes to the Sanctuary's ground (✎ Edit map → Ground and Paths, roadmap E3). Pure (no
// three.js): tested in Node, and server/maps.js checks a saved map with the same limits.
//
// The land itself is a formula (terrain.js terrainHeight). What is stored is how far the owner moved
// it, on a grid of points LAND.step metres apart, kept in square chunks and only where it was touched:
//
//   land:  { 'cx,cz': [LAND.chunk² whole centimetres, row by row (z, then x)] }
//   paths: [{ id: 'p1', points: [[x, z], …] }]   (the points clicked; drawnLine() makes the trail)
//
// Between the points the change is blended (bilinear). The plaza, the habitats, the lake and the ski lift
// keep their ground: terrain.js landKeep fades the change out round them when it is read, so nothing built
// there is ever buried, whatever a file says.

import { STEP } from './paths.js';

export const LAND = {
  step: 2, chunk: 16, // metres between points, points a side
  up: 40, down: 12, // how far the ground may be moved (m)
  chunks: 400, // (the whole map is about 330)
  reach: 10, // chunk numbers run from -reach to reach - 1
  brushMin: 3, brushMax: 30, // a brush's radius (m)
  paths: 40, points: 60,
};
/** One chunk's side in metres. */
export const CHUNK_SIZE = LAND.step * LAND.chunk;
export const CHUNK_KEY = /^-?\d{1,2},-?\d{1,2}$/;

const clampMove = (v) => Math.min(LAND.up, Math.max(-LAND.down, v));
const mod = (a, n) => ((a % n) + n) % n;

/** The ground a chunk's points reach: { minX, maxX, minZ, maxZ } (blending goes one point further out). */
export function chunkBox(key) {
  const [cx, cz] = key.split(',').map(Number);
  return {
    minX: cx * CHUNK_SIZE - LAND.step, maxX: (cx + 1) * CHUNK_SIZE,
    minZ: cz * CHUNK_SIZE - LAND.step, maxZ: (cz + 1) * CHUNK_SIZE,
  };
}

/** Stored land as a field to read and to brush on: at(x, z) → metres moved there (0 where untouched). */
export function landField(land = {}) {
  const chunks = new Map();
  for (const [key, cm] of Object.entries(land ?? {})) chunks.set(key, Float32Array.from(cm, (v) => v / 100));
  const n = LAND.chunk;
  const get = (i, j) => {
    const c = chunks.get(`${Math.floor(i / n)},${Math.floor(j / n)}`);
    return c ? c[mod(j, n) * n + mod(i, n)] : 0;
  };
  return {
    chunks,
    get,
    /** Set point (i, j); returns its chunk's key, or null when it is off the map. */
    set(i, j, v) {
      const cx = Math.floor(i / n);
      const cz = Math.floor(j / n);
      if (cx < -LAND.reach || cx >= LAND.reach || cz < -LAND.reach || cz >= LAND.reach) return null;
      const key = `${cx},${cz}`;
      let c = chunks.get(key);
      if (!c) chunks.set(key, (c = new Float32Array(n * n)));
      c[mod(j, n) * n + mod(i, n)] = clampMove(v);
      return key;
    },
    at(x, z) {
      if (!chunks.size) return 0;
      const fx = x / LAND.step;
      const fz = z / LAND.step;
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      const u = fx - i;
      const v = fz - j;
      return (get(i, j) * (1 - u) + get(i + 1, j) * u) * (1 - v) + (get(i, j + 1) * (1 - u) + get(i + 1, j + 1) * u) * v;
    },
  };
}

const sameList = (a, b) => a === b || Boolean(a && b && a.length === b.length && a.every((v, i) => v === b[i]));

/** A field as stored land: untouched chunks dropped, and those the same as in `before` shared with it (undo keeps many copies). */
export function packLand(field, before = {}) {
  const out = {};
  for (const [key, c] of field.chunks) {
    const cm = Array.from(c, (v) => Math.round(v * 100) || 0); // (|| 0: no -0)
    if (cm.every((v) => v === 0)) continue;
    out[key] = sameList(before?.[key], cm) ? before[key] : cm;
  }
  return out;
}

/** The chunks that differ between two stored lands. */
export function changedChunks(a = {}, b = {}) {
  return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter((k) => !sameList(a?.[k], b?.[k]));
}

/** The brushes, in the panel's order. */
export const BRUSHES = ['raise', 'lower', 'flatten', 'smooth', 'original'];

/**
 * One dab of a brush on `field`, strongest in its middle and nothing at its edge. `amount`: metres for
 * raise and lower, else the share of the way there (0–1). `target`: the height flatten levels to.
 * baseAt(x, z): the land before any change (flatten and smooth work on the ground's height, not on the
 * change). Returns the keys of the chunks touched.
 */
export function brush(field, { kind, x, z, radius, amount, target = 0, baseAt }) {
  const s = LAND.step;
  const points = [];
  for (let i = Math.ceil((x - radius) / s); i * s <= x + radius; i++) {
    for (let j = Math.ceil((z - radius) / s); j * s <= z + radius; j++) {
      const d = Math.hypot(i * s - x, j * s - z) / radius;
      if (d < 1) points.push([i, j, (1 - d * d) ** 2]);
    }
  }
  const height = (i, j) => baseAt(i * s, j * s) + field.get(i, j);
  const wide = Math.max(1, Math.round(radius / 8)); // (a big brush evens out bigger bumps)
  const next = points.map(([i, j, fall]) => {
    const now = field.get(i, j);
    const share = Math.min(1, amount * fall);
    if (kind === 'raise') return now + amount * fall;
    if (kind === 'lower') return now - amount * fall;
    if (kind === 'flatten') return now + (target - height(i, j)) * share;
    if (kind === 'original') return Math.abs(now) < 0.02 ? 0 : now * (1 - share);
    let sum = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) sum += height(i + a * wide, j + b * wide);
    return now + (sum / 9 - height(i, j)) * share;
  });
  const touched = new Set();
  points.forEach(([i, j], k) => {
    if (next[k] === field.get(i, j)) return;
    const key = field.set(i, j, next[k]);
    if (key) touched.add(key);
  });
  return touched;
}

/** What a brush held for `dt` seconds does (brush()'s amount). `speed`: m/s for raise and lower. */
export const dabAmount = (kind, speed, dt) => (kind === 'raise' || kind === 'lower' ? speed * dt : Math.min(1, speed * dt * 0.8));
/** Said where landKeep lets no change show. */
export const FIXED_GROUND = 'The ground is fixed here: the plaza, habitats, water and ski lift are there';

/** Why a path through these points can't be, or null. kit: { radius, wetAt(x, z), groundAt(x, z), maxClimb }. */
export function lineProblem(points, { radius, wetAt, groundAt, maxClimb }) {
  const [x, z] = points.at(-1);
  if (Math.hypot(x, z) > radius) return 'Outside the map';
  if (points.length > LAND.points) return `A path has at most ${LAND.points} points: finish it and start another`;
  const line = drawnLine(points);
  if (line.some(([a, b]) => wetAt(a, b))) return 'A path can’t cross water';
  if (steepest(line, groundAt) > maxClimb) return 'Too steep to walk: lower or smooth the ground first, or go round';
  return null;
}

/** The trail through the clicked points: a smooth curve (Catmull-Rom), a point about every STEP metres. */
export function drawnLine(points) {
  const p = points.filter((q, i) => i === 0 || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 0.05);
  if (p.length < 2) return p.map((q) => [...q]);
  const out = [];
  for (let k = 0; k < p.length - 1; k++) {
    const a = p[k];
    const b = p[k + 1];
    // (Past the ends, the line runs straight on.)
    const before = p[k - 1] ?? [2 * a[0] - b[0], 2 * a[1] - b[1]];
    const after = p[k + 2] ?? [2 * b[0] - a[0], 2 * b[1] - a[1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Tangents no longer than this stretch, so a short stretch beside a long one doesn't loop back.
    const tangent = (m, n) => {
      const tx = (n[0] - m[0]) / 2;
      const tz = (n[1] - m[1]) / 2;
      const k2 = Math.min(1, len / (Math.hypot(tx, tz) || 1));
      return [tx * k2, tz * k2];
    };
    const ta = tangent(before, b);
    const tb = tangent(a, after);
    const n = Math.max(1, Math.round(len / STEP));
    for (let i = k === 0 ? 0 : 1; i <= n; i++) {
      const t = i / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (c) => (2 * t3 - 3 * t2 + 1) * a[c] + (t3 - 2 * t2 + t) * ta[c] + (3 * t2 - 2 * t3) * b[c] + (t3 - t2) * tb[c];
      out.push([at(0), at(1)]);
    }
  }
  return out;
}

/** The steepest metre along a line (rise per metre walked), on the ground heightAt(x, z). */
export function steepest(line, heightAt) {
  let most = 0;
  let last = null;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const h = heightAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      if (last != null && len > 0) most = Math.max(most, Math.abs(h - last) / (len / n));
      last = h;
    }
  }
  return most;
}

/** A line's length in metres. */
export const lineLength = (line) => line.reduce((t, [x, z], i) => (i ? t + Math.hypot(x - line[i - 1][0], z - line[i - 1][1]) : 0), 0);

/** The ground round a line, in boxes of a few points each, `pad` metres wider. */
export function lineBoxes(line, pad = 4) {
  const out = [];
  for (let i = 0; i < line.length - 1 || i === 0; i += 6) {
    const part = line.slice(i, i + 7);
    if (!part.length) break;
    const xs = part.map((p) => p[0]);
    const zs = part.map((p) => p[1]);
    out.push({ minX: Math.min(...xs) - pad, maxX: Math.max(...xs) + pad, minZ: Math.min(...zs) - pad, maxZ: Math.max(...zs) + pad });
  }
  return out;
}

const cm = (v) => Math.round(v * 100) / 100;

/** A new document with one more path; returns { doc, id }. */
export function addPath(doc, points) {
  const paths = doc.paths ?? [];
  const id = `p${paths.reduce((n, p) => Math.max(n, Number(String(p.id).slice(1)) || 0), 0) + 1}`;
  return { doc: { ...doc, paths: [...paths, { id, points: points.map(([x, z]) => [cm(x), cm(z)]) }] }, id };
}

/** A new document without that path. */
export const deletePath = (doc, id) => ({ ...doc, paths: (doc.paths ?? []).filter((p) => p.id !== id) });
