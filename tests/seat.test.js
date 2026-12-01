// The rider sits on the Pokémon's back (sanctuary/seat.js), not on a wing, the head or thin air.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOT_A_SEAT, pickSeat, strongestBone } from '../public/js/sanctuary/seat.js';

test('the seat is the top of the back, past a wing and the head above it', () => {
  const h = 2;
  const hits = [
    { ray: 0, y: 1.9, z: -0.08, bone: 'LWing2' }, // a raised wing over the back
    { ray: 0, y: 1.3, z: -0.08, bone: 'Spine1' }, // the back under it
    { ray: 1, y: 1.8, z: 0.24, bone: 'Head' },
    { ray: 1, y: 1.25, z: 0.24, bone: 'Spine2' },
    { ray: 2, y: 0.1, z: 0.0, bone: 'Hips' }, // its belly seen from below? too low to sit on
  ];
  const i = pickSeat(hits, { height: h });
  assert.equal(hits[i].bone, 'Spine1', 'the back nearest the middle, under the wing');
});

test('an unskinned model counts (its hits have no bone); nothing to sit on gives −1', () => {
  assert.equal(pickSeat([{ ray: 0, y: 1, z: 0, bone: '' }], { height: 1.5 }), 0);
  assert.equal(pickSeat([{ ray: 0, y: 1, z: 0, bone: 'RWing1' }, { ray: 1, y: 1.2, z: 0, bone: 'Tail3' }], { height: 1.5 }), -1);
  for (const n of ['LWing1', 'RArm', 'LThigh', 'Tail2', 'Head', 'Neck1', 'R_Fin', 'pm0249_LFoot']) assert.ok(NOT_A_SEAT.test(n), n);
  for (const n of ['Hips', 'Spine1', 'Waist', 'Chest', 'Body']) assert.ok(!NOT_A_SEAT.test(n), n);
});

test('the bone under a hit is the one its vertices follow most', () => {
  const attr = (rows) => ({ getComponent: (v, j) => rows[v][j] });
  const skinIndex = attr([[3, 7, 0, 0], [3, 7, 0, 0], [7, 0, 0, 0]]);
  const skinWeight = attr([[0.8, 0.2, 0, 0], [0.6, 0.4, 0, 0], [1, 0, 0, 0]]);
  assert.equal(strongestBone(skinIndex, skinWeight, { a: 0, b: 1, c: 2 }, { x: 0.45, y: 0.45, z: 0.1 }), 3);
  assert.equal(strongestBone(skinIndex, skinWeight, { a: 0, b: 1, c: 2 }, { x: 0.05, y: 0.05, z: 0.9 }), 7);
});

test('pinned to a bone, the seat follows it as it bobs and pitches', async () => {
  const THREE = await import('three');
  const root = new THREE.Group();
  const spine = new THREE.Bone();
  spine.position.set(0, 1, 0);
  root.add(spine);
  root.updateMatrixWorld(true);
  const seatWorld = new THREE.Vector3(0, 1.3, -0.1);
  const local = spine.worldToLocal(seatWorld.clone());
  // A wing beat: the body lifts 0.12 and pitches nose-down.
  spine.position.y += 0.12;
  spine.rotation.x = 0.3;
  root.updateMatrixWorld(true);
  const now = local.clone().applyMatrix4(spine.matrixWorld);
  const expect = new THREE.Vector3(0, 0.3, -0.1).applyEuler(new THREE.Euler(0.3, 0, 0)).add(new THREE.Vector3(0, 1.12, 0));
  assert.ok(now.distanceTo(expect) < 0.01, `${now.toArray()} vs ${expect.toArray()}`);
});
