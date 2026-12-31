// The shape of the Sanctuary's land, as numbers only: the height of the ground anywhere, the lake, the ski
// lift's two stations, the dirt paths and the meadow's hills. Everything that stands, walks or grows on the
// map asks here, and battle/world.js draws it. Pure (no three.js, no DOM): the tests run it in Node, and a
// client that isn't a web page can be given the same land.
//
// Metres, y up, the plaza at the origin, north towards -z.

import { onMesh } from './landShape.js';
import { buildPaths, WIDTH as PATH_WIDTH } from './paths.js';
import { HABITATS } from './zoo.js';

// Value noise / fBm / ridged noise (deterministic), for terrain, mountains and textures.
function hash2(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}
function vnoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) { sum += amp * vnoise(x * f, y * f); f *= 2.03; amp *= 0.5; }
  return sum;
}
export function ridged(x, y, octaves = 6) {
  let sum = 0;
  let amp = 0.55;
  let f = 1;
  for (let i = 0; i < octaves; i++) { const n = 1 - Math.abs(vnoise(x * f, y * f) * 2 - 1); sum += amp * n * n; f *= 2.1; amp *= 0.5; }
  return sum;
}

export const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A small lake out in the meadow, front right of the battle camera. */
export const LAKE = { x: 27, z: -21, r: 10, level: -0.6 };
export const lakeDistance = (x, z) => Math.hypot(x - LAKE.x, z - LAKE.z);
export const inLake = (x, z, pad = 0) => lakeDistance(x, z) < LAKE.r * 1.3 + pad;
/** Deep enough to swim in the lake (only the lake: dry hollows elsewhere on the map are land). Pure. */
export const inLakeWater = (x, z) => lakeDistance(x, z) < LAKE.r * 1.6 && terrainHeight(x, z) < LAKE.level - 0.15;
/** The Sanctuary's lake shore: sand out to this far from the lake's middle. */
export const SHORE_SAND = LAKE.r * 1.75;

/** The land before the lift's pads are flattened into it (terrainHeight below); `dry`: without the lake's hollow. */
function rawHeight(x, z, flat = 16, dry = false) {
  const d = Math.hypot(x, z);
  let h = (fbm(x * 0.035, z * 0.035, 4) - 0.48) * 1.8 * smooth(flat, flat + 14, d);
  h += smooth(flat + 14, 110, d) * (fbm(x * 0.011 + 7.3, z * 0.011 - 2.1, 5) - 0.4) * 16;
  if (d > 140) {
    // Mountains rising with distance: ridges bent by a slow warp (so they wander like real ranges, not
    // a grid), with crags and gullies on top.
    const wx = x + (fbm(x * 0.008, z * 0.008, 3) - 0.5) * 90;
    const wz = z + (fbm(x * 0.008 + 11, z * 0.008 - 7, 3) - 0.5) * 90;
    const range = ridged(wx * 0.0055 + 3.1, wz * 0.0055 + 9.4, 6);
    h += smooth(150, 270, d) * (range * 85 + ridged(wx * 0.03, wz * 0.03, 3) * 9 * range);
  }
  const lake = dry ? 0 : 1 - smooth(LAKE.r * 0.5, LAKE.r * 1.3, lakeDistance(x, z));
  return h * (1 - lake) - 2.4 * lake;
}

/** Metres that fill the lake's hollow in at (x, z) (the owner moved the lake away). Pure. */
export const lakeFill = (x, z) => (lakeDistance(x, z) < LAKE.r * 1.3 ? rawHeight(x, z, 16, true) - rawHeight(x, z) : 0);

/**
 * The Sanctuary's ski lift: from the plaza's east edge (between the warm rocks and the lake shore) up to
 * the highest summit found to the east, 190–240 m out. Each station stands on a flat pad of the land
 * (`pad` metres across its flat middle). { base, top: { x, y, z }, pad }.
 */
export const LIFT = (() => {
  const base = { x: 62, z: 4 };
  let top = null;
  for (let r = 190; r <= 240; r += 5) {
    for (let a = -0.3; a <= 0.301; a += 0.05) {
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = rawHeight(x, z);
      if (!top || y > top.y) top = { x, y, z };
    }
  }
  return { base: { ...base, y: rawHeight(base.x, base.z) }, top, pad: 9 };
})();

/** Distance from (x, z) to the lift's line (between its two stations, in plan). Pure. */
export function liftLineDistance(x, z) {
  const { base, top } = LIFT;
  const dx = top.x - base.x;
  const dz = top.z - base.z;
  const k = Math.max(0, Math.min(1, ((x - base.x) * dx + (z - base.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - base.x - dx * k, z - base.z - dz * k);
}

// The Sanctuary's dirt paths (sanctuary/paths.js): from the plaza to every habitat's sign, the ski lift
// and into the forest. (The shore is found on the land before the hills: they stay away from the lake.)
const shoreBeforeHills = (() => {
  let sum = 0;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    let d = LAKE.r * 0.5;
    while (d < LAKE.r * 1.6 && rawHeight(LAKE.x + Math.cos(a) * d, LAKE.z + Math.sin(a) * d) < LAKE.level) d += 0.1;
    sum += d;
  }
  return sum / 32;
})();
export const PATHS = buildPaths({ habitats: HABITATS, shore: shoreBeforeHills, liftBase: LIFT.base, liftPad: LIFT.pad });
/** Metres to the nearest dirt path's middle; and 1 on a path, fading to 0 at its edge. Pure. */
export const pathDistance = PATHS.distance;
export const pathMask = PATHS.mask;
export { PATH_WIDTH };

/**
 * Gentle hills in the meadow round the plaza (28–142 m out): they only rise (2.5 m or so, never steeper
 * than about 17°) and lie down near the lake, the ski lift, the habitats' middles and the paths. Pure.
 */
export function meadowHills(x, z) {
  const d = Math.hypot(x, z);
  if (d < 28 || d > 142) return 0;
  let keep = smooth(28, 52, d) * (1 - smooth(116, 142, d))
    * smooth(SHORE_SAND, SHORE_SAND + 22, lakeDistance(x, z)) * smooth(10, 34, liftLineDistance(x, z));
  if (keep <= 0) return 0;
  for (const h of HABITATS) if (h.id !== 'meadow') keep *= smooth(h.r * 0.6, h.r * 1.7, Math.hypot(x - h.x, z - h.z));
  if (keep <= 0) return 0;
  keep *= 0.35 + 0.65 * smooth(PATH_WIDTH, PATH_WIDTH + 12, PATHS.distance(x, z)); // (lower where a path crosses)
  return Math.max(0, fbm(x * 0.011 + 21.7, z * 0.011 - 5.3, 3) - 0.38) * 11 * keep;
}

/**
 * The land, one surface from the arena to the peaks: flat around the arena, a softly uneven meadow with
 * gentle hills, rolling ground, then ridged mountains far out; with a hollow for the lake, and flat pads
 * for the ski lift's two stations.
 */
export function terrainHeight(x, z, flat = 16) {
  let h = rawHeight(x, z, flat);
  for (const s of [LIFT.base, LIFT.top]) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < LIFT.pad * 2.4) h += (s.y - h) * (1 - smooth(LIFT.pad, LIFT.pad * 2.4, d));
  }
  return h + meadowHills(x, z);
}

/** How far from the lake's middle the water meets the land (on average round the lake). */
export function shoreRadius() {
  let sum = 0;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    let d = LAKE.r * 0.5;
    while (d < LAKE.r * 1.6 && terrainHeight(LAKE.x + Math.cos(a) * d, LAKE.z + Math.sin(a) * d) < LAKE.level) d += 0.1;
    sum += d;
  }
  return sum / 32;
}

/** The land's size, metres a side. */
export const TERRAIN_SIZE = 800;

/**
 * The ground as its mesh draws it: terrainHeight at the mesh's points, flat across each of its triangles
 * (the plane's own two per square). Things set on this sit on the ground you see, not above or below it
 * where the mesh cuts across a crag. Pure.
 */
export function meshHeight(x, z, segments = 340) {
  const step = TERRAIN_SIZE / segments;
  const half = TERRAIN_SIZE / 2;
  return onMesh(x, z, segments, TERRAIN_SIZE, (i, j) => terrainHeight(i * step - half, j * step - half) - 0.03);
}

/**
 * How much of the owner's change to the ground shows at (x, z), 0–1 (sanctuary/landEdits.js): none on the
 * plaza, the habitats, the lake and its shore, or under the ski lift (what stands there was built on the
 * ground as it is), fading in round them, and none past the map's edge. `lake`: whether the lake is where
 * the game puts it (moved away, its old place is ground like any other). Pure.
 */
export function landKeep(x, z, lake = true) {
  const d = Math.hypot(x, z);
  let keep = smooth(12, 20, d) * (1 - smooth(288, 298, d));
  if (keep <= 0) return 0;
  keep *= (lake ? smooth(SHORE_SAND + 0.5, SHORE_SAND + 9, lakeDistance(x, z)) : 1) * smooth(6, 15, liftLineDistance(x, z));
  if (keep <= 0) return 0;
  for (const s of [LIFT.base, LIFT.top]) keep *= smooth(LIFT.pad + 3, LIFT.pad + 14, Math.hypot(x - s.x, z - s.z));
  for (const h of HABITATS) if (h.id !== 'meadow' && h.id !== 'shore') keep *= smooth(h.r * 1.08 + 1, h.r * 1.08 + 9, Math.hypot(x - h.x, z - h.z));
  return keep;
}

/** What keeps its ground, so no water may reach it (waterEdits.js waterProblem): circles, and the lift's line. */
export const WATER_KEEP_OUT = [
  { name: 'the plaza', x: 0, z: 0, r: 12 },
  ...HABITATS.filter((h) => h.id !== 'meadow' && h.id !== 'shore').map((h) => ({ name: `the ${h.name.toLowerCase()}`, x: h.x, z: h.z, r: h.r * 1.08 + 1 })),
  ...[LIFT.base, LIFT.top].map((s) => ({ name: 'the ski lift', x: s.x, z: s.z, r: LIFT.pad + 3 })),
];
