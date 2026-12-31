// Where everything in the Sanctuary's habitats stands, and what you can walk into: planHabitats() places
// each habitat's props, solidAt() is their collision, addTraversalLedge() the ledge you can climb onto.
// Pure (no three.js, no DOM), tested in Node; habitats.js draws it.

import { SIGN_BACK } from './paths.js';
import { HABITATS } from './zoo.js';

export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What each habitat is made of: [kind, how many, how far out (share of its radius, from–to), size]. */
const RECIPES = {
  woods: [['tree', 14, 0.35, 1.0, 1], ['fern', 10, 0.2, 0.9, 1], ['log', 3, 0.3, 0.8, 1]],
  rocks: [['redRock', 10, 0.45, 1.0, 1], ['slab', 4, 0.3, 0.8, 1], ['firePit', 1, 0.15, 0.2, 1]],
  plain: [['tuft', 34, 0.1, 1.0, 1], ['post', 4, 0.5, 0.9, 1]],
  ruins: [['ruin', 5, 0.45, 0.95, 1], ['stoneRing', 1, 0, 0, 1]],
  ridge: [['crag', 12, 0.35, 1.0, 1], ['cliff', 1, 0.95, 1.0, 1]],
  dusk: [['pine', 10, 0.6, 1.05, 1], ['mushroom', 14, 0.15, 0.85, 1], ['fireflies', 1, 0, 0, 1]],
  shore: [['palm', 3, 0, 0, 1], ['boat', 1, 0, 0, 1], ['pier', 1, 0, 0, 1]],
};

/** How wide (for walking into it) each kind of prop is; 0: you can walk through it. */
const SOLID = { tree: 0.45, log: 0.5, redRock: 0.9, slab: 0.8, firePit: 0.9, post: 0.25, ruin: 1.3, crag: 1.0, cliff: 3.2, pine: 0.45, palm: 0.35, boat: 1.4 };

/**
 * Where every prop goes: [{ kind, habitat, x, z, size, turn, solid }], kept out of the water, off
 * the plaza and apart from each other. `lake`: { x, z, shore } (the water's edge from its middle).
 * The same every time.
 */
export function planHabitats({ inWater, lake, plaza = 9, seed = 23, onPath = () => false }) {
  const r = rngFrom(seed);
  const out = [];
  const clear = (x, z, room) => !inWater(x, z) && Math.hypot(x, z) > plaza && !onPath(x, z, room) && out.every((o) => Math.hypot(o.x - x, o.z - z) > room + (o.solid || 0.3));
  for (const habitat of HABITATS) {
    const recipe = RECIPES[habitat.id];
    if (!recipe) continue;
    for (const [kind, count, from, to, size] of recipe) {
      if (habitat.id === 'shore') {
        // Round the lake: palms on the sand, the boat pulled up on it, the pier out over the water.
        // (`shore`: where round it, from the side facing the plaza, and how far from the water's edge.)
        const spots = kind === 'palm' ? [-0.5, 0.75, 1.6] : kind === 'boat' ? [0.25] : [-1.2];
        for (const round of spots.slice(0, count)) {
          const back = kind === 'pier' ? -1.2 : kind === 'palm' ? 3.2 + r() * 1.5 : 1.6;
          out.push(onShore({ kind, habitat: habitat.id, size: size * (0.85 + r() * 0.3), solid: kind === 'pier' ? 0 : SOLID[kind] ?? 0, shore: { round, back } }, lake));
        }
        continue;
      }
      if (from === 0 && to === 0) { // the habitat's middle
        out.push({ kind, habitat: habitat.id, x: habitat.x, z: habitat.z, size, turn: r() * Math.PI * 2, solid: SOLID[kind] ?? 0 });
        continue;
      }
      for (let i = 0, tries = 0; i < count && tries < count * 40; tries++) {
        const a = r() * Math.PI * 2;
        const d = habitat.r * (from + r() * (to - from));
        const x = habitat.x + Math.cos(a) * d;
        const z = habitat.z + Math.sin(a) * d;
        const solid = SOLID[kind] ?? 0;
        if (!clear(x, z, Math.max(solid, 0.4))) continue;
        out.push({ kind, habitat: habitat.id, x, z, size: size * (0.75 + r() * 0.5), turn: r() * Math.PI * 2, solid });
        i++;
      }
    }
  }
  // A sign at each habitat, on the side facing the plaza.
  for (const habitat of HABITATS) {
    if (habitat.id === 'meadow') continue;
    if (habitat.id === 'shore') {
      out.push(onShore({ kind: 'sign', habitat: habitat.id, name: habitat.name, size: 1, solid: 0.2, shore: { round: 0, back: SIGN_BACK } }, lake));
      continue;
    }
    const d = Math.hypot(habitat.x, habitat.z) || 1;
    const back = habitat.r * 0.8;
    out.push({ kind: 'sign', habitat: habitat.id, name: habitat.name, x: habitat.x - (habitat.x / d) * back, z: habitat.z - (habitat.z / d) * back, size: 1, turn: Math.atan2(-habitat.x, -habitat.z), solid: 0.2 });
  }
  return out;
}

/** Set a prop of the lake's shore (its `shore` says where) at this lake: x, z and turn. Returns the prop. */
function onShore(prop, lake) {
  const a = Math.atan2(-lake.z, -lake.x) + prop.shore.round;
  const d = lake.shore + prop.shore.back;
  return Object.assign(prop, {
    x: lake.x + Math.cos(a) * d, z: lake.z + Math.sin(a) * d,
    turn: prop.kind === 'sign' ? Math.atan2(-lake.x, -lake.z) : a,
  });
}

/** The lake moved or changed size (the owner's map): its palms, boat, pier and sign go with it. */
export function moveShore(plan, lake) {
  for (const p of plan) if (p.shore) onShore(p, lake);
}

/** Is (x, z) inside a solid prop? (For the trainer, who walks round them.) */
export function solidAt(plan, x, z, pad = 0.35) {
  for (const p of plan) if (p.solid && Math.hypot(p.x - x, p.z - z) < p.solid + pad) return true;
  return false;
}

/** Give one basalt slab the same dimensions in the scene and in the trainer's collider. */
export function addTraversalLedge(plan, heightAt) {
  const prop = plan.find((p) => p.kind === 'slab');
  if (!prop) return null;
  const { x, z, turn, size } = prop;
  const floor = heightAt(x, z);
  const width = 1.6 * size;
  const depth = 1.0 * size;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  prop.ledge = {
    x, z, width, depth, bottom: floor - 0.25, top: floor + 0.85,
    contains(px, pz, pad = 0) {
      const dx = px - x;
      const dz = pz - z;
      return Math.abs(dx * cos - dz * sin) <= width / 2 + pad
        && Math.abs(dx * sin + dz * cos) <= depth / 2 + pad;
    },
  };
  return prop.ledge;
}
