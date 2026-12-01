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

/** A far tree: a card facing the camera showing the baked view nearest the camera's angle. */
function farMaterial(map, tree, atlas, dark) {
  // (Unlit, so darker than its baked colours: it then matches the sunlit model trees beside it.)
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.4, color: dark ? 0x5c6678 : 0x9ea98f, side: THREE.DoubleSide });
  const f = (v) => Number(v).toFixed(4);
  const [e0, e1, e2, e3] = atlas.elevations.map((d) => (d * Math.PI) / 180);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 iBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float iHeight = length(instanceMatrix[1].xyz);
        float iTurn = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
        vec3 iCentre = iBase + vec3(0.0, iHeight * ${f(tree.centre / tree.height)}, 0.0);
        vec3 toCam = normalize(cameraPosition - iCentre + vec3(0.0, 0.0, 1e-4));
        float az = atan(toCam.x, toCam.z) - iTurn;
        float col = mod(floor(az / 6.2831853 * ${f(atlas.cols)} + 0.5), ${f(atlas.cols)});
        float el = asin(clamp(toCam.y, -1.0, 1.0));
        float row = el < ${f((e0 + e1) / 2)} ? 0.0 : el < ${f((e1 + e2) / 2)} ? 1.0 : el < ${f((e2 + e3) / 2)} ? 2.0 : 3.0;
        vMapUv = vec2((col + uv.x) / ${f(atlas.cols)}, (${f(atlas.rows - 1)} - row + uv.y) / ${f(atlas.rows)});`)
      .replace('#include <project_vertex>', `
        vec3 iRight = normalize(vec3(toCam.z, 0.0, -toCam.x));
        vec3 iUp = cross(toCam, iRight);
        vec3 iWorld = iCentre + (iRight * position.x + iUp * position.y) * iHeight * ${f(tree.frame / tree.height)};
        vec4 mvPosition = viewMatrix * vec4(iWorld, 1.0);
        gl_Position = projectionMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = () => `nature-far-${f(tree.frame / tree.height)}-${f(tree.centre / tree.height)}`;
  return mat;
}

/** An instanced set that grows when it needs more room. */
function slot(group, geometry, material, { shadows = false } = {}) {
  const s = { mesh: null, cap: 0, geometry, material, shadows };
  s.fill = (n, write) => {
    if (n > s.cap) {
      if (s.mesh) { group.remove(s.mesh); s.mesh.dispose(); }
      s.cap = Math.ceil(n * 1.3) + 16;
      s.mesh = new THREE.InstancedMesh(geometry, material, s.cap);
      s.mesh.castShadow = s.shadows;
      s.mesh.receiveShadow = true;
      s.mesh.frustumCulled = false; // (each set spans the land round you: always on screen somewhere)
      group.add(s.mesh);
    }
    if (!s.mesh) return;
    for (let i = 0; i < n; i++) write(i, s.mesh);
    s.mesh.count = n;
    s.mesh.instanceMatrix.needsUpdate = true;
  };
  return s;
}

export function buildNature(plan, { renderer = null, heightAt, clear = () => false, dark = false } = {}) {
  const group = new THREE.Group();
  group.name = 'sanctuary-nature';
  const time = { value: 0 };
  const owned = [];
  let disposed = false;
  let level = 'high';
  let grassDensity = 1;
  let shadows = true;
  let lastAt = null;
  const solid = solidIndex([...plan.trees, ...plan.rocks]);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const place = (it, out) => out.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.turn), s.setScalar(it.scale));

  let parts = null; // model → [{ geometry, material, local: Matrix4 }]
  let far = null; // model → { geometry, material, height }
  const slots = new Map(); // `${model}:${part}` or `far:${model}` → slot
  const slotFor = (key, geometry, material, opts) => {
    if (!slots.has(key)) slots.set(key, slot(group, geometry, material, opts));
    return slots.get(key);
  };
  const grassCache = new Map();

  // Fill the sets: trees near (models) and far (cards), plants near, grass in the cells round (cx, cz).
  const refill = (cx, cz) => {
    if (!parts) return;
    const L = NATURE_LEVELS[level] ?? NATURE_LEVELS.standard;
    const near = new Map();
    const farList = new Map();
    for (const t of plan.trees) {
      const d = Math.hypot(t.x - cx, t.z - cz);
      const bucket = d < L.near ? near : farList;
      if (!bucket.has(t.model)) bucket.set(t.model, []);
      bucket.get(t.model).push(t);
    }
    const plants = new Map();
    for (const it of plan.plants) {
      if (Math.hypot(it.x - cx, it.z - cz) > L.plants) continue;
      if (!plants.has(it.model)) plants.set(it.model, []);
      plants.get(it.model).push(it);
    }
    const grass = new Map();
    const reach = Math.ceil(L.grass / GRASS_CELL);
    const ci = Math.floor(cx / GRASS_CELL);
    const cj = Math.floor(cz / GRASS_CELL);
    for (let i = ci - reach; i <= ci + reach; i++) {
      for (let j = cj - reach; j <= cj + reach; j++) {
        if (Math.hypot((i + 0.5) * GRASS_CELL - cx, (j + 0.5) * GRASS_CELL - cz) > L.grass + GRASS_CELL * 0.7) continue;
        const k = `${i},${j}`;
        if (!grassCache.has(k)) grassCache.set(k, grassCell(i, j, { heightAt, clear, density: grassDensity }));
        for (const it of grassCache.get(k)) {
          // Further out, the lighter clumps (they look the same that small): about a quarter fewer triangles.
          const model = Math.hypot(it.x - cx, it.z - cz) > L.grass * GRASS_NEAR ? FAR_GRASS[it.model] ?? it.model : it.model;
          if (!grass.has(model)) grass.set(model, []);
          grass.get(model).push(it);
        }
      }
    }
    if (grassCache.size > 600) grassCache.clear();
    const fillModels = (sets, all, opts) => {
      for (const model of all) {
        const list = sets.get(model) ?? [];
        (parts[model] ?? []).forEach((part, k) => {
          slotFor(`${model}:${k}`, part.geometry, part.material, opts).fill(list.length, (i, mesh) => {
            mesh.setMatrixAt(i, place(list[i], m).multiply(part.local));
          });
        });
      }
    };
    const treeModels = Object.keys(far);
    fillModels(near, treeModels, { shadows });
    for (const model of treeModels) {
      const list = farList.get(model) ?? [];
      const f = far[model];
      slotFor(`far:${model}`, f.geometry, f.material).fill(list.length, (i, mesh) => {
        const t = list[i];
        mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), s.setScalar(t.scale * f.height)));
      });
    }
    fillModels(plants, [...new Set(plan.plants.map((it) => it.model))]);
    fillModels(grass, ['Grass_Common_Short', 'Grass_Common_Tall', 'Grass_Wispy_Tall', 'Clover_1', 'Flower_3_Group', 'Flower_4_Group']);
  };

  const ready = (async () => {
    const [gltf, farInfo] = await Promise.all([
      new GLTFLoader().loadAsync(`${BASE}nature.glb`),
      fetch(`${BASE}far/far.json`).then((r) => { if (!r.ok) throw new Error(`${r.status} far.json`); return r.json(); }),
    ]);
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
        parts[holder.name].push({ geometry: o.geometry, material: mat, local: inverse.clone().multiply(o.matrixWorld) });
      });
    }
    // Far cards: one per tree model, its atlas baked from the same model.
    const card = new THREE.PlaneGeometry(1, 1);
    owned.push(card);
    far = {};
    const loader = new THREE.TextureLoader();
    await Promise.all(Object.entries(farInfo.trees).map(async ([model, tree]) => {
      const map = await loader.loadAsync(`${BASE}far/${tree.file}`);
      map.colorSpace = THREE.SRGBColorSpace;
      owned.push(map);
      const material = farMaterial(map, tree, farInfo.atlas, dark);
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
    lastAt = null;
    return true;
  })().catch((err) => {
    console.warn('Sanctuary nature unavailable (the procedural woods stay):', err?.message ?? err);
    return false;
  });

  return {
    group,
    ready,
    /** The graphics level ('high', 'standard'; Basic hides the group) and the ⚙ grass density. */
    setLevel(next, { grass = 1 } = {}) {
      if (grass !== grassDensity) grassCache.clear();
      level = next;
      grassDensity = grass;
      shadows = next === 'high';
      for (const [key, sl] of slots) if (!key.startsWith('far:') && /Tree|Pine/.test(key)) { sl.shadows = shadows; if (sl.mesh) sl.mesh.castShadow = shadows; }
      lastAt = null;
    },
    update(camera, seconds) {
      time.value = seconds;
      if (!parts || !group.visible) return;
      const { x, z } = camera.position;
      if (lastAt && Math.hypot(x - lastAt.x, z - lastAt.z) < REFRESH) return;
      lastAt = { x, z };
      refill(x, z);
    },
    /** More trees to draw (the habitats' own spots; they keep their own collision). */
    addTrees(items) {
      plan.trees.push(...items);
      lastAt = null;
    },
    /** A trunk or a big rock within `pad` metres of (x, z)? (The trainer walks round them.) */
    solid: (x, z, pad = 0) => solid(x, z, pad),
    dispose() {
      disposed = true;
      group.removeFromParent();
      for (const sl of slots.values()) sl.mesh?.dispose();
      for (const o of owned) o.dispose?.();
    },
  };
}
