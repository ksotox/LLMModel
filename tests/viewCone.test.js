// The camera's view along the ground (battle/viewCone.js): the grass behind it is skipped, never what's on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { viewCone } from '../public/js/battle/viewCone.js';

const camera = (pitchDeg, aspect = 16 / 9) => {
  const c = new THREE.PerspectiveCamera(55, aspect, 0.1, 4000);
  c.position.set(3, 2, -4);
  c.rotation.order = 'YXZ';
  c.rotation.set((pitchDeg * Math.PI) / 180, 0.7, 0);
  c.updateMatrixWorld();
  return c;
};

test('nothing on screen falls outside the view cone, at any pitch', () => {
  const p = new THREE.Vector3();
  for (const pitch of [-60, -40, -20, 0, 15, 30]) {
    const c = camera(pitch);
    const cone = viewCone(c, 0);
    let skipped = 0;
    // Points on and above the ground all round the camera: any that projects onto the screen must be kept.
    for (let a = 0; a < 360; a += 3) for (const r of [4, 8, 20, 60]) for (const y of [0, 1, 6]) {
      p.set(c.position.x + Math.sin((a * Math.PI) / 180) * r, y, c.position.z + Math.cos((a * Math.PI) / 180) * r);
      const dx = p.x - c.position.x;
      const dz = p.z - c.position.z;
      const kept = cone.cos < -1.5 || dx * cone.x + dz * cone.z >= cone.cos * Math.hypot(dx, dz);
      const ndc = p.clone().project(c);
      const onScreen = Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && ndc.z < 1 && p.clone().applyMatrix4(c.matrixWorldInverse).z < 0;
      if (onScreen) assert.ok(kept, `pitch ${pitch}: a point on screen at ${a}° ${r} m was skipped`);
      if (!kept) skipped++;
    }
    if (pitch > -45) assert.ok(skipped > 0, `pitch ${pitch}: something behind the camera is skipped`);
  }
});

test('looking straight down or steeply up: nothing is skipped', () => {
  assert.equal(viewCone(camera(-89)).cos, -2);
  assert.equal(viewCone(camera(80)).cos, -2);
  const level = viewCone(camera(0), 10);
  assert.ok(level.cos > 0 && level.cos < 0.8, 'a level view skips what is more than its half-width (plus 10°) off');
  assert.ok(Math.abs(Math.hypot(level.x, level.z) - 1) < 1e-9);
});
