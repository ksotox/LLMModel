// The photo scenery loads once (battle/hdScenery.js): switched on twice while loading, it used to patch the
// ground's shader twice ("'aLayers' : redefinition"), so the painted ground showed instead of the photo one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

test('switching the photo scenery on twice while it loads patches the ground once', async () => {
  const realFetch = globalThis.fetch;
  const realLoad = THREE.TextureLoader.prototype.loadAsync;
  let loads = 0;
  globalThis.fetch = async () => new Response(JSON.stringify({ assets: Object.fromEntries(['grass', 'soil', 'sand', 'rock', 'snow', 'bark', 'cliff', 'planks'].map((k) => [k, {}])) }));
  THREE.TextureLoader.prototype.loadAsync = async () => { loads++; return new THREE.Texture(); };
  try {
    const { hdScenery } = await import('../public/js/battle/hdScenery.js');
    const ground = new THREE.MeshStandardMaterial({ normalMap: new THREE.Texture() });
    const hd = hdScenery({ renderer: { capabilities: {} }, scene: new THREE.Scene(), ground, stoneMat: null, envSlot: null });
    hd.set(true);
    hd.set(false);
    hd.set(true); // (again before the first load is done)
    for (let i = 0; i < 50 && !ground.userData.hdOn; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(ground.userData.hdOn, true, 'the photo ground is on');
    const shader = { uniforms: {}, vertexShader: '#include <project_vertex>', fragmentShader: '#include <color_fragment>\n#include <normal_fragment_maps>' };
    ground.onBeforeCompile(shader, null);
    assert.equal(shader.vertexShader.match(/attribute vec4 aLayers/g)?.length, 1, 'declared once');
    assert.equal(loads, 24, 'each texture fetched once');
    hd.dispose?.();
  } finally {
    globalThis.fetch = realFetch;
    THREE.TextureLoader.prototype.loadAsync = realLoad;
  }
});
