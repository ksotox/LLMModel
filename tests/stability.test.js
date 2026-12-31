// Things that must not come back: shader maths that can give NaN (which High's bloom spread into big black
// blocks in the Reef), swimming in dry hollows, and models lit through zero-length normals.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (p) => fs.readFileSync(new URL(`../public/js/${p}`, import.meta.url), 'utf8');
const SHADERS = ['reef/reef.js', 'battle/postfx.js', 'battle/modelLoader.js', 'battle/world.js', 'battle/stadiums.js', 'battle/hdScenery.js'];

test('no pow() of something that can dip below zero (NaN on the GPU)', () => {
  for (const f of SHADERS) {
    const src = read(f);
    assert.ok(!/pow\(\s*1\.0\s*-/.test(src), `${f}: pow(1.0 - …) needs a clamp or max round it`);
    assert.ok(!/pow\(\s*vH\b/.test(src), `${f}: the light shafts' height must be clamped`);
  }
});

test('High\'s passes keep NaN and Inf out of the bloom and the final picture', async () => {
  const { BRIGHT_FRAGMENT, COMBINE_FRAGMENT } = await import('../public/js/battle/postfx.js');
  assert.match(BRIGHT_FRAGMENT, /isnan\(c\)/);
  assert.match(BRIGHT_FRAGMENT, /clamp\(c, 0\.0, 64\.0\)/);
  assert.match(COMBINE_FRAGMENT, /isnan\(c\)/);
  assert.match(COMBINE_FRAGMENT, /isnan\(glow\)/);
});

test('only the lake is water: a dry hollow elsewhere is land', async () => {
  const { inLakeWater, LAKE, terrainHeight } = await import('../public/js/sanctuary/terrain.js');
  assert.ok(terrainHeight(-58, -140) < LAKE.level - 0.15, 'the hollow is below the lake\'s level…');
  assert.equal(inLakeWater(-58, -140), false, '…but it is dry land');
  assert.equal(inLakeWater(LAKE.x, LAKE.z), true);
});

test('zero-length normals are filled in; good ones are left alone', async () => {
  const THREE = await import('three');
  const { smoothNormals } = await import('../public/js/battle/modelLoader.js');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 0, 0, 0, 1], 3));
  assert.equal(smoothNormals(new THREE.Mesh(geo, new THREE.MeshStandardMaterial())), true);
  const n = geo.attributes.normal;
  assert.ok(Math.hypot(n.getX(1), n.getY(1), n.getZ(1)) > 0.99, 'the zero one is now a unit normal');
  assert.deepEqual([n.getX(0), n.getY(0), n.getZ(0)], [0, 0, 1], 'the good ones are as they were');
  assert.equal(smoothNormals(new THREE.Mesh(geo, new THREE.MeshStandardMaterial())), false, 'nothing more to fix');
});
