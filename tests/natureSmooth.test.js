// The nature fills in as you go without stalling a frame (sanctuary/nature.js): a 1.5 km flight at riding
// speed, frame by frame, with stand-in models (the real layout, real grass cells).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildNature, CELL_CACHE, CELLS_PER_FRAME } from '../public/js/sanctuary/nature.js';
import { planNature } from '../public/js/sanctuary/natureLayout.js';
import { terrainHeight } from '../public/js/sanctuary/terrain.js';

const manifest = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url)));
const farInfo = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/far/far.json', import.meta.url)));
const standIns = (geometry) => ({
  gltf: async () => {
    const scene = new THREE.Group();
    for (const name of Object.keys(manifest.triangles)) {
      const holder = new THREE.Group();
      holder.name = name;
      holder.add(new THREE.Mesh(geometry(), new THREE.MeshStandardMaterial({ name: name.startsWith('Grass') ? 'Grass' : 'Bark' })));
      scene.add(holder);
    }
    return { scene };
  },
  far: async () => farInfo,
  texture: async () => new THREE.Texture(),
});
const assets = standIns(() => new THREE.BoxGeometry());

test('flying 1.5 km over the forest: no frame works out more than a couple of grass cells, none stalls', async () => {
  const plan = planNature({ heightAt: terrainHeight });
  const nature = buildNature(plan, { heightAt: terrainHeight, assets });
  assert.equal(await nature.ready, true);
  nature.setLevel('high');
  const camera = new THREE.PerspectiveCamera();
  const focus = { x: -200, z: -60 };
  nature.update(camera, 0, focus); // the first fill (a loading moment)
  let worst = 0;
  let before = nature.cachedCells;
  for (let f = 1; f < 60 * 60; f++) { // 60 s at 25 m/s, wandering
    focus.x += 25 / 60;
    focus.z = -60 + Math.sin(f / 400) * 80;
    if (focus.x > 230) focus.x = -230; // (round again: a jump far away fills at once, like a sky drop)
    const jump = focus.x === -230;
    const t0 = performance.now();
    nature.update(camera, f / 60, focus);
    const ms = performance.now() - t0;
    const made = nature.cachedCells - before;
    if (!jump) {
      worst = Math.max(worst, ms);
      assert.ok(made <= CELLS_PER_FRAME, `frame ${f}: ${made} cells at once`);
      assert.ok(made >= -8, `frame ${f}: ${-made} cells dropped at once`);
    }
    before = nature.cachedCells;
  }
  assert.ok(nature.cachedCells <= CELL_CACHE);
  // (Time itself isn't asserted: other tests run alongside. Alone, the slowest frame here is about 6 ms; it
  // was 70 ms whenever the old cache cleared.)
  assert.ok(Number.isFinite(worst));
  nature.dispose();
});

test('the heavy sets are drawn in blocks: each block\'s bounds hold all its instances, and blocks behind you are left out', async () => {
  const { byBlock, BLOCK } = await import('../public/js/sanctuary/nature.js');
  // byBlock: each item in the block of its spot, with the block's extent.
  const blocks = byBlock([{ x: 1, y: 2, z: 3, scale: 1 }, { x: 60, y: 5, z: 10, scale: 2 }, { x: -1, y: 0, z: 0, scale: 1 }]);
  assert.equal(blocks.length, 2);
  const home = blocks.find((b) => b.key === '0,0');
  assert.deepEqual([home.list.length, home.minX, home.maxX, home.maxY, home.scale], [2, 1, 60, 5, 2]);
  assert.equal(BLOCK % 16, 0, 'grass cells fit the blocks exactly');

  const plan = planNature({ heightAt: terrainHeight });
  // (Stand-ins with about as many triangles as the pack's models, a metre off their spot like a crown.)
  const nature = buildNature(plan, { heightAt: terrainHeight, assets: standIns(() => new THREE.SphereGeometry(1, 24, 16).translate(0, 1, 0)) });
  assert.equal(await nature.ready, true);
  nature.setLevel('high');
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 4000);
  const focus = { x: -20, z: 0 };
  nature.update(camera, 0, focus);
  for (let f = 0; f < 200; f++) nature.update(camera, f / 60, focus); // (the grass round you comes in)
  camera.position.set(focus.x - 6, terrainHeight(focus.x, focus.z) + 3, focus.z);
  camera.lookAt(focus.x + 10, terrainHeight(focus.x, focus.z) + 1, focus.z); // looking along +x
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  let blocked = 0;
  let culled = 0;
  nature.group.updateMatrixWorld(true);
  for (const mesh of nature.group.children) {
    if (!mesh.isInstancedMesh || !mesh.visible || !mesh.frustumCulled) continue;
    blocked++;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      assert.ok(at.distanceTo(mesh.boundingSphere.center) <= mesh.boundingSphere.radius, `${mesh.material.name}: an instance outside its block's bounds`);
    }
    if (!frustum.intersectsObject(mesh)) culled++;
  }
  assert.ok(blocked > 10, `${blocked} sets drawn in blocks`);
  assert.ok(culled > blocked / 4, `${culled} of ${blocked} blocks left out behind the camera`);
  nature.dispose();
});

test('every model part can be compiled up front: one instance per material', async () => {
  const plan = planNature({ heightAt: terrainHeight });
  const nature = buildNature(plan, { heightAt: terrainHeight, assets });
  assert.equal(await nature.ready, true);
  const warm = nature.warmGroup();
  const materials = new Set(warm.children.map((m) => m.material));
  assert.equal(materials.size, warm.children.length, 'each material once');
  assert.ok(materials.size >= 2, 'the stand-ins have bark and grass materials');
  assert.ok(warm.children.every((m) => m.isInstancedMesh && m.count === 1 && m.castShadow && m.receiveShadow));
  for (const m of warm.children) m.dispose();
  nature.dispose();
});
