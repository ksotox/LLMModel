// Changing the graphics level while you play looks the same as starting on it. The big surfaces used to stay
// on Basic's cheap materials for good once they had them, so the photo ground (which had loaded) never
// showed; and Basic kept the sky light it is meant to go without.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { hdScenery } from '../public/js/battle/hdScenery.js';
import { swapSurfaces } from '../public/js/battle/world.js';

test('the big surfaces get their full materials back after Basic, every time', () => {
  const full = new THREE.MeshStandardMaterial({ alphaTest: 0.4 });
  full.onBeforeCompile = () => {};
  const water = new THREE.ShaderMaterial();
  const root = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.BufferGeometry(), full);
  const lake = new THREE.Mesh(new THREE.BufferGeometry(), water);
  root.add(ground, lake);
  swapSurfaces([root], true);
  const cheap = ground.material;
  assert.equal(cheap.type, 'MeshLambertMaterial', 'Basic: the cheap one');
  assert.equal(cheap.alphaTest, 0.4, 'which keeps leaf cut-outs');
  assert.equal(cheap.onBeforeCompile, full.onBeforeCompile, 'and the shader changes (swaying)');
  for (let i = 0; i < 2; i++) {
    swapSurfaces([root], false);
    assert.equal(ground.material, full, 'Standard: its own again');
    swapSurfaces([root], false); // (Standard to High)
    assert.equal(ground.material, full);
    swapSurfaces([root], true);
    assert.equal(ground.material, cheap, 'Basic again: the same cheap one');
  }
  assert.equal(lake.material, water, 'other materials are left alone');
});

test('the photo scenery\'s sky light: on High and Standard, never on Basic', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 404 }); // (no photo set: the painted sky lights it)
  try {
    const scene = new THREE.Scene();
    const procEnv = new THREE.Texture();
    const hd = hdScenery({ renderer: {}, scene, ground: null, stoneMat: null, procEnv });
    const settle = () => new Promise((r) => setTimeout(r, 20));
    hd.set(true);
    hd.set(false); // (back to Basic before it has loaded)
    await settle();
    assert.equal(scene.environment, null, 'Basic, though the load ended after the switch');
    hd.set(true);
    assert.equal(scene.environment, procEnv);
    hd.set(false);
    assert.equal(scene.environment, null);
    hd.dispose();
  } finally {
    globalThis.fetch = realFetch;
  }
});
