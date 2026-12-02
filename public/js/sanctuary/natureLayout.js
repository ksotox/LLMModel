// Where the Sanctuary's stylized nature stands (sanctuary/nature.js draws it): a forest over most of the
// land in clumps, with meadows, clearings and corridors between; bushes, ferns, flowers and mushrooms
// under the trees, with groves of autumn orange and lilac among the green; rocks; stepping-stone paths from the plaza; and grass clumps everywhere, worked out
// cell by cell as you go. Pure and seeded (no three.js): every graphics level and every visit show the
// same world, and it is tested in Node.
//
//   planNature({ heightAt, clear }) → { trees, plants, rocks, stones }
//   grassCell(i, j, { heightAt, clear }) → the grass clumps of one GRASS_CELL-metre cell
//
// heightAt(x, z): the ground. clear(x, z, r): true where nothing may stand within r metres (the plaza, the
// habitats' middles, the lake and its shore (the only water: low ground elsewhere is dry meadow), the ski lift's line and pads; world.js passes the real ones).
// Every item: { model, x, y, z, scale, turn }. Model names are the pack's (public/assets/sanctuary-nature).

export const NATURE = {
  radius: 255, // how far out the forest goes (the flying area is 300)
  trees: 3200, // at most
  spacing: 4.4, // metres between trunks, at least
  snowline: 34, // no trees above this height
  grassCell: 16, // metres a side
  grassPerCell: 150, // clumps in a full cell
};
export const GRASS_CELL = NATURE.grassCell;
/** Steepest ground (rise over run) a tree or rock stands on: about 40°. */
export const MAX_SLOPE = 0.84;

const TREES = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_5'];
/**
 * Leaf colours for groves among the green (the pack is CC0, so scripts/build-sanctuary-nature.mjs recolours
 * its leaves): each leafy tree also comes as `CommonTree_N_Autumn` and `CommonTree_N_Lilac`. RGB is the leaf
 * texture's colour at the pack's leaf brightness.
 */
export const LEAF_COLOURS = { Autumn: [214, 104, 16], Lilac: [150, 112, 205] };
const PINES = ['Pine_1', 'Pine_2', 'Pine_3'];
const GRASS = ['Grass_Common_Short', 'Grass_Common_Short', 'Grass_Common_Tall', 'Grass_Wispy_Tall'];

/** Trunk radius (m) at scale 1, for walking round trees and rocks. */
export const TRUNK = { CommonTree_1: 0.32, CommonTree_2: 0.32, CommonTree_3: 0.3, CommonTree_5: 0.3, Pine_1: 0.3, Pine_2: 0.3, Pine_3: 0.28, TwistedTree_1: 0.75, DeadTree_1: 0.35, Rock_Medium_1: 1.3, Rock_Medium_2: 1.15 };
for (const t of TREES) for (const c of Object.keys(LEAF_COLOURS)) TRUNK[`${t}_${c}`] = TRUNK[t];

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where the woods are thick (0…1): smooth rolling clumps with meadows between. Pure. */
export function forestAt(x, z) {
  return (Math.sin(x * 0.045 + Math.sin(z * 0.031) * 2.1) + Math.sin(z * 0.052 + Math.cos(x * 0.027) * 1.7)) * 0.25 + 0.5
    + Math.sin(x * 0.13 + z * 0.11) * 0.06;
}

/** Groves of colour among the leafy trees: above 0.62 autumn orange, below -0.78 lilac. Pure. */
export function groveAt(x, z) {
  return Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.026 - 0.4) + Math.sin((x + z) * 0.05) * 0.25;
}
const grove = (model, x, z) => {
  if (!TREES.includes(model)) return model;
  const g = groveAt(x, z);
  return g > 0.62 ? `${model}_Autumn` : g < -0.78 ? `${model}_Lilac` : model;
};

/** The plan for the whole Sanctuary. Pure: the same inputs give the same plan. */
export function planNature({ heightAt, clear = () => false, seed = 4242, paths = null } = {}) {
  const r = rng(seed);
  const trees = [];
  const plants = [];
  const rocks = [];
  const stones = [];
  const pick = (list) => list[Math.floor(r() * list.length)];
  const at = (model, x, z, scale, sink = 0.05) => ({ model, x, y: heightAt(x, z) - sink, z, scale, turn: r() * Math.PI * 2 });
  // Too steep for a tree or a rock to sit on (about 40°): they'd look perched on the crags.
  const steep = (x, z) => Math.hypot(heightAt(x + 1, z) - heightAt(x - 1, z), heightAt(x, z + 1) - heightAt(x, z - 1)) / 2 > MAX_SLOPE;

  // ---- trees: on a grid of buckets, so the spacing check stays quick ----
  const grid = new Map();
  const key = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  const crowded = (x, z) => {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const [ox, oz] of grid.get(`${Math.floor(x / 8) + i},${Math.floor(z / 8) + j}`) ?? []) if (Math.hypot(ox - x, oz - z) < NATURE.spacing) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < NATURE.trees * 25 && trees.length < NATURE.trees; i++) {
    const a = r() * Math.PI * 2;
    const d = 18 + Math.sqrt(r()) * (NATURE.radius - 18);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const thick = forestAt(x, z);
    if (thick < 0.42) continue; // meadow
    const y = heightAt(x, z);
    if (y > NATURE.snowline) continue;
    if (clear(x, z, 2.5) || crowded(x, z) || steep(x, z)) continue;
    const k = key(x, z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push([x, z]);
    const c = r();
    // Pines up the slopes and in the thickest woods; leafy trees lower down; the odd twisted or dead one.
    const model = y > 14 || (thick > 0.62 && c < 0.6) ? pick(PINES)
      : c < 0.03 ? 'DeadTree_1' : c < 0.07 ? 'TwistedTree_1' : pick(TREES);
    const scale = model === 'TwistedTree_1' ? 0.75 + r() * 0.2 : model === 'DeadTree_1' ? 1.1 : 1.45 + r() * 0.6;
    trees.push(at(grove(model, x, z), x, z, scale, 0.2));
  }
  // ---- under and around the trees ----
  for (const t of trees) {
    const near = (spread) => [t.x + (r() - 0.5) * spread, t.z + (r() - 0.5) * spread];
    const place = (model, chance, spread, scale, sink = 0.05) => {
      if (r() >= chance) return;
      const [x, z] = near(spread);
      if (!clear(x, z, 0.8)) plants.push(at(model, x, z, scale, sink));
    };
    place(r() < 0.5 ? 'Bush_Common' : 'Bush_Common_Flowers', 0.32, 7, 0.7 + r() * 0.5);
    place('Fern_1', 0.3, 6, 0.18 + r() * 0.08);
    place('Plant_1_Big', 0.14, 6, 0.35 + r() * 0.15);
    place('Mushroom_Common', 0.12, 3, 0.9 + r() * 0.5, 0);
  }
  // ---- rocks, here and there (big ones rarely) ----
  for (let i = 0; i < 900 && rocks.length < 520; i++) {
    const a = r() * Math.PI * 2;
    const d = 22 + Math.sqrt(r()) * (NATURE.radius - 22);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const big = r() < 0.18;
    const scale = big ? 1 + r() * 1.2 : 0.4 + r() * 0.6;
    if (clear(x, z, 1.5 * scale) || steep(x, z) || heightAt(x, z) > NATURE.snowline) continue; // none up on the snowy peaks
    rocks.push(at(r() < 0.5 ? 'Rock_Medium_1' : 'Rock_Medium_2', x, z, scale, 0.4 * scale));
  }
  // ---- stepping stones: here and there along the dirt paths (paths.js), or three short runs without them ----
  if (paths) {
    for (const line of paths) {
      for (let i = 1; i < line.points.length; i++) {
        const [x0, z0] = line.points[i - 1];
        const [x1, z1] = line.points[i];
        for (const t of [0.2, 0.7]) {
          if (r() > 0.45) continue;
          const x = x0 + (x1 - x0) * t + (r() - 0.5) * 0.8;
          const z = z0 + (z1 - z0) * t + (r() - 0.5) * 0.8;
          stones.push({ model: r() < 0.8 ? 'RockPath_Round_Wide' : 'Pebble_Round_1', x, y: heightAt(x, z) + 0.02, z, scale: 0.6 + r() * 0.2, turn: r() * Math.PI * 2 });
        }
      }
    }
  } else {
    const run = (x0, z0, x1, z1, wiggle) => {
      const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.2);
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const side = Math.sin(t * 9 + x0) * wiggle;
        const dx = (z1 - z0) / Math.hypot(x1 - x0, z1 - z0);
        const dz = -(x1 - x0) / Math.hypot(x1 - x0, z1 - z0);
        const x = x0 + (x1 - x0) * t + dx * side;
        const z = z0 + (z1 - z0) * t + dz * side;
        stones.push({ model: r() < 0.85 ? 'RockPath_Round_Wide' : 'Pebble_Round_1', x, y: heightAt(x, z) + 0.02, z, scale: 0.7 + r() * 0.15, turn: r() * Math.PI * 2 });
      }
    };
    run(-20, -2, -38, -9, 1.4);
    run(20, 1, 54, 4, 1.5);
    run(-6, 19, -24, 26, 1.2);
  }
  return { trees, plants, rocks, stones };
}

/**
 * The grass clumps, flowers and clover of one cell (i, j) of GRASS_CELL metres: the same every time.
 * `density` 0…1.5 (the ⚙ grass setting). Pure.
 */
export function grassCell(i, j, { heightAt, clear = () => false, density = 1 } = {}) {
  const r = rng((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995);
  const out = [];
  const n = Math.round(NATURE.grassPerCell * density);
  for (let k = 0; k < n; k++) {
    const x = (i + r()) * GRASS_CELL;
    const z = (j + r()) * GRASS_CELL;
    const c = r();
    const turn = r() * Math.PI * 2;
    const s = r();
    if (clear(x, z, 0.2)) continue;
    const y = heightAt(x, z);
    if (y > 30) continue;
    const model = c < 0.9 ? GRASS[Math.floor((c / 0.9) * GRASS.length)] : c < 0.95 ? 'Clover_1' : c < 0.975 ? 'Flower_3_Group' : 'Flower_4_Group';
    const scale = model.startsWith('Grass') ? 0.48 + s * 0.36 : model === 'Clover_1' ? 0.46 : 0.34 + s * 0.12; // wide enough to close the gaps
    out.push({ model, x, y: y - 0.02, z, scale, turn });
  }
  return out;
}

/** A quick "is a trunk or a big rock here?" for walking round them: solidAt(x, z, pad) → boolean. */
export function solidIndex(items) {
  const cells = new Map();
  for (const it of items) {
    const rad = (TRUNK[it.model] ?? 0) * it.scale;
    if (!rad) continue;
    const k = `${Math.floor(it.x / 8)},${Math.floor(it.z / 8)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push([it.x, it.z, rad]);
  }
  return (x, z, pad = 0) => {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const [ox, oz, rad] of cells.get(`${Math.floor(x / 8) + i},${Math.floor(z / 8) + j}`) ?? []) if (Math.hypot(ox - x, oz - z) < rad + pad) return true;
      }
    }
    return false;
  };
}
