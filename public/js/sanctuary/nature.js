// The Sanctuary's stylized nature: Quaternius' Stylized Nature MegaKit (CC0; public/assets/sanctuary-nature)
// laid out by natureLayout.js. Trees near you are the full models; further out each is a card showing a
// baked view of it from the nearest angle (scripts/bake-sanctuary-nature.mjs), so a whole forest stays
// cheap. Bushes, ferns and flowers are drawn near you; grass clumps fill every cell round you as you go.
// Leaves and grass sway in the wind. Everything is instanced: one draw per model part, and the sets with
// many triangles one draw per BLOCK of land, so the blocks out of view (and outside the sun's shadow box)
// aren't drawn at all.
//
// buildNature(plan, opts) → { group, ready (Promise<boolean>: false when the files are missing; the world
// keeps its own woods), setLevel(level, { grass }), update(camera, seconds), solid(x, z, pad), dispose() }.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GRASS_CELL, grassCell, solidIndex } from './natureLayout.js';

const BASE = '/assets/sanctuary-nature/';
/** Distances (m) by graphics level: trees as models within `near`, plants within `plants`, grass within `grass`. */
export const NATURE_LEVELS = {
  high: { near: 90, plants: 120, grass: 60 },
  standard: { near: 55, plants: 75, grass: 45 },
};
const REFRESH = 6; // metres the camera moves before the near sets are refilled
/** Beyond this share of the grass distance, each heavy clump is drawn as a lighter one of the pack's. */
export const GRASS_NEAR = 0.4;
export const FAR_GRASS = { Grass_Wispy_Tall: 'Grass_Common_Tall', Grass_Common_Tall: 'Grass_Common_Short', Flower_4_Group: 'Flower_3_Group' };

// How much each material bends in the wind (by the pack's material names).
const SWAY = [[/^Leaves_|^Leaf_/, 0.0035], [/^Grass/, 1.1], [/^Flowers/, 0.5], [/^Leaves$/, 0.35]];

function addSway(material, amount, time) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = time;
    shader.vertexShader = `uniform float uWindTime;\n${shader.vertexShader}`.replace('#include <project_vertex>', `
      vec4 wPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
      vec3 wBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float wH = max(0.0, wPos.y - wBase.y);
      float wS = sin(uWindTime * 1.7 + wBase.x * 0.31 + wBase.z * 0.23) + 0.4 * sin(uWindTime * 3.1 + wBase.z * 0.5);
      wPos.xz += vec2(1.0, 0.6) * wS * ${amount.toFixed(4)} * wH * wH;
      vec4 mvPosition = viewMatrix * wPos;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => `sway-${amount}`;
}

/**
 * A far tree: a card facing the camera showing the baked view nearest the camera's angle. All far cards
 * share one shader program (the per-tree sizes are uniforms), and every tree has its card all the time:
 * the cards inside the near ring (`near`: { centre, radius }, shared) fold away on the GPU, where the
 * full models stand, so moving about never rewrites them.
 */
function farMaterial(map, tree, atlas, dark, near) {
  // (Unlit, so darker than its baked colours: it then matches the sunlit model trees beside it.)
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.4, color: dark ? 0x5c6678 : 0x9ea98f, side: THREE.DoubleSide });
  const f = (v) => Number(v).toFixed(4);
  const [e0, e1, e2, e3] = atlas.elevations.map((d) => (d * Math.PI) / 180);
  const sizes = { value: new THREE.Vector2(tree.centre / tree.height, tree.frame / tree.height) };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uCardSize: sizes, uNearCentre: near.centre, uNear: near.radius });
    shader.vertexShader = `uniform vec2 uCardSize; uniform vec2 uNearCentre; uniform float uNear;\n${shader.vertexShader}`
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 iBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float iHeight = length(instanceMatrix[1].xyz);
        float iTurn = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
        vec3 iCentre = iBase + vec3(0.0, iHeight * uCardSize.x, 0.0);
        vec3 toCam = normalize(cameraPosition - iCentre + vec3(0.0, 0.0, 1e-4));
        float az = atan(toCam.x, toCam.z) - iTurn;
        float col = mod(floor(az / 6.2831853 * ${f(atlas.cols)} + 0.5), ${f(atlas.cols)});
        float el = asin(clamp(toCam.y, -1.0, 1.0));
        float row = el < ${f((e0 + e1) / 2)} ? 0.0 : el < ${f((e1 + e2) / 2)} ? 1.0 : el < ${f((e2 + e3) / 2)} ? 2.0 : 3.0;
        vMapUv = vec2((col + uv.x) / ${f(atlas.cols)}, (${f(atlas.rows - 1)} - row + uv.y) / ${f(atlas.rows)});`)
      .replace('#include <project_vertex>', `
        if (distance(iBase.xz, uNearCentre) < uNear) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; } // (a model stands here)
        vec3 iRight = normalize(vec3(toCam.z, 0.0, -toCam.x));
        vec3 iUp = cross(toCam, iRight);
        vec3 iWorld = iCentre + (iRight * position.x + iUp * position.y) * iHeight * uCardSize.y;
        vec4 mvPosition = viewMatrix * vec4(iWorld, 1.0);
        gl_Position = projectionMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = () => 'nature-far-2';
  return mat;
}

/**
 * An instanced set that grows when it needs more room. `cast`: only casts shadows (layer 1, which the
 * sun's shadow camera sees and the view doesn't).
 */
function slot(group, geometry, material, { shadows = false, cast = false } = {}) {
  const s = { mesh: null, cap: 0, geometry, material, shadows };
  s.room = (n) => {
    if (n <= s.cap) return;
    if (s.mesh) { group.remove(s.mesh); s.mesh.dispose(); }
    s.cap = Math.ceil(n * 1.3) + 16;
    s.mesh = new THREE.InstancedMesh(geometry, material, s.cap);
    s.mesh.castShadow = cast || s.shadows;
    s.mesh.receiveShadow = !cast;
    if (cast) s.mesh.layers.set(1);
    s.mesh.frustumCulled = false; // (each set spans the land round you: always on screen somewhere)
    group.add(s.mesh);
  };
  s.fill = (n, write) => {
    s.room(n);
    if (!s.mesh) return;
    for (let i = 0; i < n; i++) write(i, s.mesh);
    s.done(n);
  };
  s.done = (n) => {
    s.mesh.count = n;
    s.mesh.instanceMatrix.clearUpdateRanges();
    if (n) s.mesh.instanceMatrix.addUpdateRange(0, n * 16); // (upload only what's used)
    s.mesh.instanceMatrix.needsUpdate = true;
  };
  return s;
}

/** Metres a side of the blocks the heavy sets are split into (a multiple of the grass cells). */
export const BLOCK = 64;
/** A set is split into blocks once it has more triangles than this (each block it spans is one more draw). */
export const SPLIT_TRIANGLES = 24000;
const SWAY_PAD = 2; // metres the wind may push leaves and grass beyond their model's own bounds
export const blockOf = (x, z) => `${Math.floor(x / BLOCK)},${Math.floor(z / BLOCK)}`;

/**
 * Items ({ x, y, z, scale }) by BLOCK: [{ key, list, minX, minY, minZ, maxX, maxY, maxZ, scale }], with
 * each block's extent (the items' own spots) and largest scale. Pure.
 */
export function byBlock(items) {
  const blocks = new Map();
  for (const it of items) {
    const key = blockOf(it.x, it.z);
    let b = blocks.get(key);
    if (!b) blocks.set(key, (b = { key, list: [], minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity, scale: 0 }));
    b.list.push(it);
    grow(b, it.x, it.y, it.z);
    b.scale = Math.max(b.scale, it.scale);
  }
  return [...blocks.values()];
}

function grow(b, x, y, z) {
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
  if (z < b.minZ) b.minZ = z;
  if (z > b.maxZ) b.maxZ = z;
}

/**
 * A model part's instances over the land: one InstancedMesh while it has few triangles, else one per
 * block, each with bounds round its own instances, so three.js culls them (in the view, the lake's mirror
 * and the sun's shadow map) like any other object. set(blocks): [{ key, n, write(dst, at), minX… maxZ,
 * reach }] where write puts the block's n matrices into the Float32Array `dst` from instance `at`, and
 * `reach` is how far (m) the part reaches from an instance's own spot.
 */
function blockedSet(group, geometry, material, opts) {
  const tris = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
  const pieces = new Map(); // block key ('all' when not split) → slot
  const fill = (key, blocks, bounded) => {
    if (!pieces.has(key)) pieces.set(key, slot(group, geometry, material, opts));
    const sl = pieces.get(key);
    let n = 0;
    for (const b of blocks) n += b.n;
    sl.room(n);
    if (!sl.mesh) return;
    let at = 0;
    for (const b of blocks) { b.write(sl.mesh.instanceMatrix.array, at); at += b.n; }
    sl.done(n);
    sl.mesh.visible = n > 0;
    sl.mesh.frustumCulled = bounded;
    if (bounded) {
      const [b] = blocks;
      const sphere = (sl.mesh.boundingSphere ??= new THREE.Sphere());
      sphere.center.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      sphere.radius = Math.hypot(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ) / 2 + b.reach + SWAY_PAD;
    }
  };
  return {
    set(blocks) {
      let total = 0;
      for (const b of blocks) total += b.n;
      const used = new Set();
      if (total * tris > SPLIT_TRIANGLES) {
        for (const b of blocks) if (b.n) { fill(b.key, [b], true); used.add(b.key); }
      } else if (total) { fill('all', blocks, false); used.add('all'); }
      for (const [key, sl] of pieces) if (!used.has(key) && sl.mesh?.visible) { sl.done(0); sl.mesh.visible = false; }
    },
    /** Its meshes that are drawn, added to `out`. */
    shown(out) { for (const sl of pieces.values()) if (sl.mesh?.visible) out.push(sl.mesh); },
    dispose() { for (const sl of pieces.values()) sl.mesh?.dispose(); },
  };
}

const isIdentity = (m) => m.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9);
const GRID = 32; // metres a side of the trees' and plants' lookup cells
const gridOf = (items) => {
  const g = new Map();
  for (const it of items) {
    const k = `${Math.floor(it.x / GRID)},${Math.floor(it.z / GRID)}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(it);
  }
  return g;
};
const GRASS_MODELS = ['Grass_Common_Short', 'Grass_Common_Tall', 'Grass_Wispy_Tall', 'Clover_1', 'Flower_3_Group', 'Flower_4_Group'];
/** Grass cells computed per frame at most (each about 1 ms): new ground fills in over a few frames. */
export const CELLS_PER_FRAME = 2;
/** Grass cells kept (the whole map is about 1,100): the oldest go first, a few at a time. */
export const CELL_CACHE = 1400;
/** Trees within this of you cast shadows (the sun's sharp shadows only reach about 16 m round you). */
const CAST = 30;

const loadAssets = {
  gltf: () => new GLTFLoader().loadAsync(`${BASE}nature.glb`),
  far: () => fetch(`${BASE}far/far.json`).then((r) => { if (!r.ok) throw new Error(`${r.status} far.json`); return r.json(); }),
  texture: (file) => new THREE.TextureLoader().loadAsync(`${BASE}far/${file}`),
};

export function buildNature(plan, { renderer = null, heightAt, clear = () => false, dark = false, assets = loadAssets } = {}) {
  const group = new THREE.Group();
  group.name = 'sanctuary-nature';
  const time = { value: 0 };
  const owned = [];
  let disposed = false;
  let level = 'high';
  let grassDensity = 1;
  let shadows = true;
  const ghosts = new Map(); // material → its see-through copy (modelGroup)
  let treesAt = null; // where the near sets were last filled round
  let grassAt = null;
  let grassDirty = false; // new grass cells came in: write them on the next quiet frame
  let sinceGrass = 0; // frames since the grass was last written
  let extraTrees = []; // drawn only: the habitats' trees (they keep their own collision)
  let solid;
  let treeGrid;
  let plantGrid;
  let stoneGrid;
  // Every model ever in the plan (never shrinks: a model edited away still has its sets emptied).
  const plantModels = new Set();
  const stoneModels = new Set();
  const rockModels = new Set();
  const small = new Set(GRASS_MODELS); // (left out of the lake's mirror)
  /** The lookups worked out from the plan (again after an edit of the map). */
  const index = () => {
    solid = solidIndex([...plan.trees, ...plan.rocks]);
    treeGrid = gridOf([...plan.trees, ...extraTrees]);
    plantGrid = gridOf(plan.plants);
    stoneGrid = gridOf(plan.stones);
    for (const it of plan.plants) { plantModels.add(it.model); small.add(it.model); }
    for (const it of plan.stones) { stoneModels.add(it.model); small.add(it.model); }
    for (const it of plan.rocks) rockModels.add(it.model);
  };
  index();
  // The near ring the far cards fold away in (shared by every far card's shader).
  const nearRing = { centre: { value: new THREE.Vector2(1e9, 1e9) }, radius: { value: 0 } };

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const place = (it, out) => out.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.turn), s.setScalar(it.scale));

  let parts = null; // model → [{ geometry, material, local: Matrix4, identity }]
  let far = null; // model → { geometry, material, height }
  const slots = new Map(); // `far:${model}` → slot (the far cards)
  const slotFor = (key, geometry, material, opts) => {
    if (!slots.has(key)) slots.set(key, slot(group, geometry, material, opts));
    return slots.get(key);
  };
  const sets = new Map(); // `${model}:${part}` or `cast:…` → blockedSet
  const setFor = (key, part, opts) => {
    if (!sets.has(key)) sets.set(key, blockedSet(group, part.geometry, part.material, opts));
    return sets.get(key);
  };
  /** A part's blocks of items (byBlock), ready for blockedSet.set(). */
  const itemBlocks = (blocks, part) => blocks.map((b) => ({
    ...b,
    n: b.list.length,
    reach: part.reach * b.scale,
    write: (dst, at) => { for (let i = 0; i < b.list.length; i++) place(b.list[i], m).multiply(part.local).toArray(dst, (at + i) * 16); },
  }));
  const levelNow = () => NATURE_LEVELS[level] ?? NATURE_LEVELS.standard;

  // Grass, cell by cell: each cell's clumps worked out once, kept as ready matrices per model.
  const cells = new Map(); // `${i},${j}` → Map(model → Float32Array)
  const cellKey = (i, j) => `${i},${j}`;
  const makeCell = (i, j) => {
    const by = new Map();
    for (const it of grassCell(i, j, { heightAt, clear, density: grassDensity })) {
      if (!by.has(it.model)) by.set(it.model, []);
      by.get(it.model).push(it);
    }
    const out = new Map();
    out.meta = { minY: Infinity, maxY: -Infinity, scale: 0 }; // (the cell's bounds, for its block's)
    for (const [model, list] of by) {
      const arr = new Float32Array(list.length * 16);
      list.forEach((it, k) => {
        place(it, m).toArray(arr, k * 16);
        out.meta.minY = Math.min(out.meta.minY, it.y);
        out.meta.maxY = Math.max(out.meta.maxY, it.y);
        out.meta.scale = Math.max(out.meta.scale, it.scale);
      });
      out.set(model, arr);
    }
    return out;
  };
  const touch = (k) => { const c = cells.get(k); cells.delete(k); cells.set(k, c); return c; }; // (most recent last)
  /** The cells round (cx, cz) within `radius`, nearest first. */
  const cellsRound = (cx, cz, radius) => {
    const out = [];
    const reach = Math.ceil(radius / GRASS_CELL);
    const ci = Math.floor(cx / GRASS_CELL);
    const cj = Math.floor(cz / GRASS_CELL);
    for (let i = ci - reach; i <= ci + reach; i++) {
      for (let j = cj - reach; j <= cj + reach; j++) {
        const d = Math.hypot((i + 0.5) * GRASS_CELL - cx, (j + 0.5) * GRASS_CELL - cz);
        if (d <= radius + GRASS_CELL * 0.7) out.push({ i, j, d });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  };
  /** Work out up to `budget` missing cells round (cx, cz) within `radius` (by default the ring just beyond what's drawn). */
  const prefetch = (cx, cz, budget, radius = levelNow().grass + GRASS_CELL * 1.5) => {
    let made = 0;
    let shown = false;
    for (const c of cellsRound(cx, cz, radius)) {
      if (made >= budget) break;
      const k = cellKey(c.i, c.j);
      if (cells.has(k)) continue;
      cells.set(k, makeCell(c.i, c.j));
      made++;
      if (c.d <= levelNow().grass + GRASS_CELL * 0.7) shown = true;
    }
    // Over the limit: the oldest few go (never all at once).
    for (let n = 0; cells.size > CELL_CACHE && n < 8; n++) cells.delete(cells.keys().next().value);
    return { made, shown };
  };

  const writeGrass = (cx, cz) => {
    const L = levelNow();
    const lists = new Map(GRASS_MODELS.map((g) => [g, new Map()])); // model → block key → its cells' clumps
    for (const c of cellsRound(cx, cz, L.grass)) {
      const k = cellKey(c.i, c.j);
      if (!cells.has(k)) { grassDirty = true; continue; } // (comes in a frame or two later)
      const cell = touch(k);
      const lighter = c.d > L.grass * GRASS_NEAR; // further out, the lighter clumps (they look the same that small)
      const key = blockOf((c.i + 0.5) * GRASS_CELL, (c.j + 0.5) * GRASS_CELL);
      for (const [model, arr] of cell) {
        const blocks = lists.get(lighter ? FAR_GRASS[model] ?? model : model);
        let b = blocks.get(key);
        if (!b) blocks.set(key, (b = { key, arrays: [], n: 0, minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity, scale: 0 }));
        b.arrays.push(arr);
        b.n += arr.length / 16;
        grow(b, c.i * GRASS_CELL, cell.meta.minY, c.j * GRASS_CELL);
        grow(b, (c.i + 1) * GRASS_CELL, cell.meta.maxY, (c.j + 1) * GRASS_CELL);
        b.scale = Math.max(b.scale, cell.meta.scale);
      }
    }
    for (const model of GRASS_MODELS) {
      const blocks = [...lists.get(model).values()];
      (parts[model] ?? []).forEach((part, k) => {
        setFor(`${model}:${k}`, part).set(blocks.map((b) => ({
          ...b,
          reach: part.reach * b.scale,
          write: (dst, at) => {
            for (const arr of b.arrays) {
              if (part.identity) dst.set(arr, at * 16);
              else for (let i = 0; i < arr.length / 16; i++) m.fromArray(arr, i * 16).multiply(part.local).toArray(dst, (at + i) * 16);
              at += arr.length / 16;
            }
          },
        })));
      });
    }
  };

  /** Near trees (models) and the trees close enough to cast shadows, and the plants, round (cx, cz). */
  const writeNear = (cx, cz) => {
    const L = levelNow();
    const near = new Map();
    const cast = new Map();
    const plants = new Map();
    const stones = new Map();
    const reach = Math.ceil(Math.max(L.near, L.plants) / GRID) + 1;
    const gi = Math.floor(cx / GRID);
    const gj = Math.floor(cz / GRID);
    for (let i = gi - reach; i <= gi + reach; i++) {
      for (let j = gj - reach; j <= gj + reach; j++) {
        for (const t of treeGrid.get(`${i},${j}`) ?? []) {
          const d = Math.hypot(t.x - cx, t.z - cz);
          if (d >= L.near) continue;
          if (!near.has(t.model)) near.set(t.model, []);
          near.get(t.model).push(t);
          if (shadows && d < CAST) { if (!cast.has(t.model)) cast.set(t.model, []); cast.get(t.model).push(t); }
        }
        for (const it of plantGrid.get(`${i},${j}`) ?? []) {
          if (Math.hypot(it.x - cx, it.z - cz) > L.plants) continue;
          if (!plants.has(it.model)) plants.set(it.model, []);
          plants.get(it.model).push(it);
        }
        // Stepping stones too (all of them over the whole land were a fifth of every frame's triangles).
        for (const it of stoneGrid.get(`${i},${j}`) ?? []) {
          if (Math.hypot(it.x - cx, it.z - cz) > L.plants) continue;
          if (!stones.has(it.model)) stones.set(it.model, []);
          stones.get(it.model).push(it);
        }
      }
    }
    const fillModels = (found, all, prefix = '', opts = undefined) => {
      for (const model of all) {
        const blocks = byBlock(found.get(model) ?? []);
        (parts[model] ?? []).forEach((part, k) => setFor(`${prefix}${model}:${k}`, part, opts).set(itemBlocks(blocks, part)));
      }
    };
    const treeModels = Object.keys(far);
    fillModels(near, treeModels);
    fillModels(cast, treeModels, 'cast:', { cast: true });
    fillModels(plants, plantModels);
    fillModels(stones, stoneModels);
    nearRing.centre.value.set(cx, cz);
    nearRing.radius.value = L.near;
  };

  /** Rocks: all of them, always (in blocks: only those in view, or in the sun's shadow box, are drawn). */
  const writeRocks = () => {
    const rocks = new Map([...rockModels].map((model) => [model, []]));
    for (const it of plan.rocks) rocks.get(it.model).push(it);
    for (const [model, items] of rocks) {
      const blocks = byBlock(items);
      (parts[model] ?? []).forEach((part, k) => setFor(`${model}:${k}`, part, { shadows: true }).set(itemBlocks(blocks, part)));
    }
  };

  /** Every tree's far card, written once (and when trees are added): the near ones fold away on the GPU. */
  const writeFar = () => {
    const by = new Map();
    for (const t of [...plan.trees, ...extraTrees]) { if (!by.has(t.model)) by.set(t.model, []); by.get(t.model).push(t); }
    for (const model of Object.keys(far)) {
      const list = by.get(model) ?? [];
      const f = far[model];
      slotFor(`far:${model}`, f.geometry, f.material).fill(list.length, (i, mesh) => {
        const t = list[i];
        mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), s.setScalar(t.scale * f.height)));
      });
    }
  };

  const ready = (async () => {
    const [gltf, farInfo] = await Promise.all([assets.gltf(), assets.far()]);
    if (disposed) return false;
    gltf.scene.updateMatrixWorld(true);
    const swayed = new Set();
    parts = {};
    const inverse = new THREE.Matrix4();
    for (const holder of gltf.scene.children) {
      inverse.copy(holder.matrixWorld).invert();
      parts[holder.name] = [];
      holder.traverse((o) => {
        if (!o.isMesh) return;
        const mat = o.material;
        if (!swayed.has(mat)) {
          swayed.add(mat);
          owned.push(mat);
          if (mat.map) mat.map.anisotropy = Math.min(8, renderer?.capabilities.getMaxAnisotropy?.() ?? 4);
          if (mat.alphaTest) mat.alphaTest = 0.45;
          // Painted, matte surfaces: no sheen from the sky's reflection (it bleached the leaves white).
          mat.roughness = 1;
          mat.metalness = 0;
          mat.envMapIntensity = 0.35;
          mat.specularIntensity = 0;
          mat.side = THREE.DoubleSide;
          const sway = SWAY.find(([re]) => re.test(mat.name));
          if (sway) addSway(mat, sway[1], time);
        }
        owned.push(o.geometry);
        const local = inverse.clone().multiply(o.matrixWorld);
        // How far the part reaches from an instance's spot (at scale 1): for its block's bounds.
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const { center, radius } = o.geometry.boundingSphere;
        const reach = new THREE.Vector3().setFromMatrixPosition(local).length() + local.getMaxScaleOnAxis() * (center.length() + radius);
        parts[holder.name].push({ geometry: o.geometry, material: mat, local, identity: isIdentity(local), reach });
      });
    }
    // Far cards: one per tree model, its atlas baked from the same model.
    const card = new THREE.PlaneGeometry(1, 1);
    owned.push(card);
    far = {};
    await Promise.all(Object.entries(farInfo.trees).map(async ([model, tree]) => {
      const map = await assets.texture(tree.file);
      map.colorSpace = THREE.SRGBColorSpace;
      owned.push(map);
      const material = farMaterial(map, tree, farInfo.atlas, dark, nearRing);
      owned.push(material);
      far[model] = { geometry: card, material, height: tree.height };
    }));
    if (disposed) return false;
    writeRocks();
    writeFar();
    treesAt = null;
    grassAt = null;
    return true;
  })().catch((err) => {
    console.warn('Sanctuary nature unavailable (the procedural woods stay):', err?.message ?? err);
    return false;
  });

  /**
   * After a jump (travel, a sky drop, the first time it's shown): the trees and plants at once, and the
   * grass right round you (about 9 cells); the rest comes in over the next frames as usual.
   */
  const fillAll = (x, z) => {
    prefetch(x, z, 12, GRASS_CELL * 1.5);
    writeNear(x, z);
    writeGrass(x, z);
    treesAt = { x, z };
    grassAt = { x, z };
  };

  return {
    group,
    ready,
    /** The graphics level ('high', 'standard'; Basic hides the group) and the ⚙ grass density. */
    setLevel(next, { grass = 1 } = {}) {
      if (grass !== grassDensity) cells.clear(); // (a settings change: worked out again)
      level = next;
      grassDensity = grass;
      shadows = next === 'high';
      treesAt = null;
      grassAt = null;
    },
    /**
     * Each frame. `focus` ({ x, z }: the player; the camera if not given): the sets follow it. A step at
     * a time: the near trees and plants when it has moved REFRESH metres, the grass as each new cell is
     * reached, and at most CELLS_PER_FRAME new grass cells worked out a frame. A jump (travel, a sky
     * drop) fills everything at once.
     */
    update(camera, seconds, focus = null) {
      time.value = seconds;
      if (!parts || !group.visible) return;
      const { x, z } = focus ?? camera.position;
      if (!treesAt || Math.hypot(x - treesAt.x, z - treesAt.z) > 60) { fillAll(x, z); return; }
      if (Math.hypot(x - treesAt.x, z - treesAt.z) >= REFRESH) {
        treesAt = { x, z };
        writeNear(x, z);
        return; // (one thing a frame)
      }
      const { shown } = prefetch(x, z, CELLS_PER_FRAME);
      if (shown) grassDirty = true;
      const newCell = Math.floor(x / GRASS_CELL) !== Math.floor(grassAt.x / GRASS_CELL) || Math.floor(z / GRASS_CELL) !== Math.floor(grassAt.z / GRASS_CELL);
      sinceGrass++;
      if (newCell || (grassDirty && (!shown || sinceGrass >= 12))) { // (while new ground comes in, a few times a second)
        grassAt = { x, z };
        grassDirty = false;
        sinceGrass = 0;
        writeGrass(x, z);
      }
    },
    /** More trees to draw (the habitats' own spots; they keep their own collision). */
    addTrees(items) {
      extraTrees = [...extraTrees, ...items];
      index();
      if (far) writeFar();
      treesAt = null;
    },
    /**
     * Draw this plan instead ({ trees, plants, rocks, stones }: the map with the owner's edits,
     * sanctuary/mapEdits.js): the lookups, collisions, rocks and far cards again, and the near sets on the
     * next frame. A few milliseconds for the whole map.
     */
    replacePlan(next) {
      plan = { trees: next.trees ?? [], plants: next.plants ?? [], rocks: next.rocks ?? [], stones: next.stones ?? [] };
      index();
      if (parts) writeRocks();
      if (far) writeFar();
      treesAt = null;
    },
    /**
     * The ground (or a path) changed in these boxes ({ minX, maxX, minZ, maxZ }): the grass there is worked
     * out again, at once near you (so it never blinks out), else when you next come near.
     */
    refreshGrass(boxes) {
      let now = 80;
      for (const key of [...cells.keys()].reverse()) { // (most recently drawn first)
        const [i, j] = key.split(',').map(Number);
        const x = i * GRASS_CELL;
        const z = j * GRASS_CELL;
        if (!boxes.some((b) => x + GRASS_CELL >= b.minX && x <= b.maxX && z + GRASS_CELL >= b.minZ && z <= b.maxZ)) continue;
        if (now-- > 0) cells.set(key, makeCell(i, j)); else cells.delete(key);
        grassDirty = true;
      }
    },
    /** The plan drawn now (without the habitats' trees). */
    get plan() { return plan; },
    /**
     * One model as a small group (instanced, like the sets, so the wind shader fits), for the map editor's
     * preview and palette pictures. `ghost`: see-through copies of the materials (tint them via `materials`),
     * one per material for as long as the nature lives: thrown away with each preview, their shaders were
     * built again at every pick, and the game stood still for it. null until the pack has loaded.
     */
    modelGroup(name, { ghost = false } = {}) {
      if (!parts?.[name]) return null;
      const group = new THREE.Group();
      const materials = [];
      for (const part of parts[name]) {
        let material = part.material;
        if (ghost) {
          material = ghosts.get(part.material);
          if (!material) {
            material = part.material.clone();
            // (One pass: three.js draws both sides of a see-through material apart, with two shaders.)
            Object.assign(material, { transparent: true, opacity: 0.62, depthWrite: false, forceSinglePass: true });
            ghosts.set(part.material, material);
          }
          material.emissive?.setHex(0x000000); // (the last preview may have left its tint)
          if (!materials.includes(material)) materials.push(material);
        }
        const mesh = new THREE.InstancedMesh(part.geometry, material, 1);
        mesh.setMatrixAt(0, part.local);
        mesh.frustumCulled = false;
        mesh.castShadow = !ghost;
        group.add(mesh);
      }
      return { group, materials, dispose() { group.removeFromParent(); for (const m of group.children) m.dispose(); } };
    },
    /** A trunk or a big rock within `pad` metres of (x, z)? (The trainer walks round them.) */
    solid: (x, z, pad = 0) => solid(x, z, pad),
    /** The grass clumps and plants (the lake's mirror leaves them out: a whole extra draw, unseen in the water). */
    smallMeshes(out = []) {
      out.length = 0;
      for (const [key, set] of sets) {
        const model = key.slice(0, key.indexOf(':'));
        if (small.has(model)) set.shown(out);
      }
      return out;
    },
    /**
     * One instance of every model part (each material once), to compile all their shaders before any is
     * needed: the plants and grass far from where you start would otherwise stall the frame they first
     * appear in. Add it to the scene for the compile, then remove it and dispose its meshes.
     */
    warmGroup() {
      const g = new THREE.Group();
      const seen = new Set();
      for (const list of Object.values(parts ?? {})) {
        for (const part of list) {
          if (seen.has(part.material)) continue;
          seen.add(part.material);
          const mesh = new THREE.InstancedMesh(part.geometry, part.material, 1);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          g.add(mesh);
        }
      }
      return g;
    },
    /** (Tests and tools) how many grass cells are worked out and kept. */
    get cachedCells() { return cells.size; },
    dispose() {
      disposed = true;
      group.removeFromParent();
      for (const sl of slots.values()) sl.mesh?.dispose();
      for (const set of sets.values()) set.dispose();
      for (const o of owned) o.dispose?.();
      for (const m of ghosts.values()) m.dispose();
    },
  };
}
