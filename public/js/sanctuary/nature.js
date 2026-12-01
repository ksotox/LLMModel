// The Sanctuary's stylized nature: Quaternius' Stylized Nature MegaKit (CC0; public/assets/sanctuary-nature)
// laid out by natureLayout.js. Trees near you are the full models; further out each is a card showing a
// baked view of it from the nearest angle (scripts/bake-sanctuary-nature.mjs), so a whole forest stays
// cheap. Bushes, ferns and flowers are drawn near you; grass clumps fill every cell round you as you go.
// Leaves and grass sway in the wind. Everything is instanced: one draw per model part.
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
  let treesAt = null; // where the near sets were last filled round
  let grassAt = null;
  let grassDirty = false; // new grass cells came in: write them on the next quiet frame
  let sinceGrass = 0; // frames since the grass was last written
  const solid = solidIndex([...plan.trees, ...plan.rocks]);
  let treeGrid = gridOf(plan.trees);
  const plantGrid = gridOf(plan.plants);
  const plantModels = [...new Set(plan.plants.map((it) => it.model))];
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
  const slots = new Map(); // `${model}:${part}`, `cast:…` or `far:${model}` → slot
  const slotFor = (key, geometry, material, opts) => {
    if (!slots.has(key)) slots.set(key, slot(group, geometry, material, opts));
    return slots.get(key);
  };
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
    for (const [model, list] of by) {
      const arr = new Float32Array(list.length * 16);
      list.forEach((it, k) => place(it, m).toArray(arr, k * 16));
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
    const lists = new Map(GRASS_MODELS.map((g) => [g, []]));
    let counts = new Map(GRASS_MODELS.map((g) => [g, 0]));
    for (const c of cellsRound(cx, cz, L.grass)) {
      const k = cellKey(c.i, c.j);
      if (!cells.has(k)) { grassDirty = true; continue; } // (comes in a frame or two later)
      const cell = touch(k);
      const lighter = c.d > L.grass * GRASS_NEAR; // further out, the lighter clumps (they look the same that small)
      for (const [model, arr] of cell) {
        const shown = lighter ? FAR_GRASS[model] ?? model : model;
        lists.get(shown).push(arr);
        counts.set(shown, counts.get(shown) + arr.length / 16);
      }
    }
    for (const model of GRASS_MODELS) {
      const n = counts.get(model);
      (parts[model] ?? []).forEach((part, k) => {
        const sl = slotFor(`${model}:${k}`, part.geometry, part.material);
        sl.room(n);
        if (!sl.mesh) return;
        const dst = sl.mesh.instanceMatrix.array;
        let at = 0;
        for (const arr of lists.get(model)) {
          if (part.identity) dst.set(arr, at * 16);
          else for (let i = 0; i < arr.length / 16; i++) m.fromArray(arr, i * 16).multiply(part.local).toArray(dst, (at + i) * 16);
          at += arr.length / 16;
        }
        sl.done(n);
      });
    }
    counts = null;
  };

  /** Near trees (models) and the trees close enough to cast shadows, and the plants, round (cx, cz). */
  const writeNear = (cx, cz) => {
    const L = levelNow();
    const near = new Map();
    const cast = new Map();
    const plants = new Map();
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
      }
    }
    const fillModels = (sets, all, prefix = '', opts = undefined) => {
      for (const model of all) {
        const list = sets.get(model) ?? [];
        (parts[model] ?? []).forEach((part, k) => {
          slotFor(`${prefix}${model}:${k}`, part.geometry, part.material, opts).fill(list.length, (i, mesh) => {
            mesh.setMatrixAt(i, place(list[i], m).multiply(part.local));
          });
        });
      }
    };
    const treeModels = Object.keys(far);
    fillModels(near, treeModels);
    fillModels(cast, treeModels, 'cast:', { cast: true });
    fillModels(plants, plantModels);
    nearRing.centre.value.set(cx, cz);
    nearRing.radius.value = L.near;
  };

  /** Every tree's far card, written once (and when trees are added): the near ones fold away on the GPU. */
  const writeFar = () => {
    const by = new Map();
    for (const t of plan.trees) { if (!by.has(t.model)) by.set(t.model, []); by.get(t.model).push(t); }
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
        parts[holder.name].push({ geometry: o.geometry, material: mat, local, identity: isIdentity(local) });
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
    // Rocks and stepping stones: all of them, always (cheap).
    for (const list of [plan.rocks, plan.stones]) {
      const by = new Map();
      for (const it of list) { if (!by.has(it.model)) by.set(it.model, []); by.get(it.model).push(it); }
      for (const [model, items] of by) {
        (parts[model] ?? []).forEach((part, k) => {
          slotFor(`${model}:${k}`, part.geometry, part.material, { shadows: list === plan.rocks }).fill(items.length, (i, mesh) => {
            mesh.setMatrixAt(i, place(items[i], m).multiply(part.local));
          });
        });
      }
    }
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
      plan.trees.push(...items);
      treeGrid = gridOf(plan.trees);
      if (far) writeFar();
      treesAt = null;
    },
    /** A trunk or a big rock within `pad` metres of (x, z)? (The trainer walks round them.) */
    solid: (x, z, pad = 0) => solid(x, z, pad),
    /** The grass clumps and plants (the lake's mirror leaves them out: a whole extra draw, unseen in the water). */
    smallMeshes(out = []) {
      out.length = 0;
      for (const [key, sl] of slots) {
        if (!sl.mesh) continue;
        const model = key.slice(0, key.indexOf(':'));
        if (GRASS_MODELS.includes(model) || plantModels.includes(model)) out.push(sl.mesh);
      }
      return out;
    },
    /** (Tests and tools) how many grass cells are worked out and kept. */
    get cachedCells() { return cells.size; },
    dispose() {
      disposed = true;
      group.removeFromParent();
      for (const sl of slots.values()) sl.mesh?.dispose();
      for (const o of owned) o.dispose?.();
    },
  };
}
