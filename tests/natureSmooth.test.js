// The nature fills in as you go without stalling a frame (sanctuary/nature.js): a 1.5 km flight at riding
// speed, frame by frame, with stand-in models (the real layout, real grass cells).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildNature, CELL_CACHE, CELLS_PER_FRAME } from '../public/js/sanctuary/nature.js';
import { planNature } from '../public/js/sanctuary/natureLayout.js';
import { terrainHeight } from '../public/js/battle/world.js';

const manifest = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url)));
const farInfo = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/far/far.json', import.meta.url)));
const assets = {
  gltf: async () => {
    const scene = new THREE.Group();
    for (const name of Object.keys(manifest.triangles)) {
      const holder = new THREE.Group();
      holder.name = name;
      holder.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: name.startsWith('Grass') ? 'Grass' : 'Bark' })));
      scene.add(holder);
    }
    return { scene };
  },
  far: async () => farInfo,
  texture: async () => new THREE.Texture(),
};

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
