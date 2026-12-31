// A skeleton for models that come without one (Snorlax, Ponyta, Magmar, Onix in the Pokémon 3D API; a
// trainer exported as a plain mesh), so they can walk, swing their arms, flap or slither like the rest.
// The bones are placed from the model's own shape and every vertex is tied to the bones nearest its
// part of the body, blending softly where parts meet. Bone names follow the game rigs ("LThigh",
// "RArm", "Spine1", "Tail1"…), so creature/animate.js and sanctuary/rig.js drive them as usual.
//
// Where the bones go and what they move is worked out in bones.js; this does the three.js part.

import * as THREE from 'three';
import { measure, rigLayout } from './bones.js';

/**
 * Give a model with no skeleton one (in place). `object` is modelLoader.loadModel's result.object;
 * `mode` its body plan's movement. Returns true when a skeleton was added.
 */
export function autoRig(object, mode) {
  let rigged = false;
  object.traverse((o) => { if (o.isBone || o.isSkinnedMesh) rigged = true; });
  const meshes = [];
  object.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  if (rigged || !meshes.length) return false;
  object.updateMatrixWorld(true);
  const toObject = new THREE.Matrix4().copy(object.matrixWorld).invert();
  const v = new THREE.Vector3();
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const sample = [];
  const local = meshes.map((mesh) => {
    const pos = mesh.geometry.attributes.position;
    const m = new THREE.Matrix4().multiplyMatrices(toObject, mesh.matrixWorld);
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      out.set([v.x, v.y, v.z], i * 3);
      box.minX = Math.min(box.minX, v.x); box.maxX = Math.max(box.maxX, v.x);
      box.minY = Math.min(box.minY, v.y); box.maxY = Math.max(box.maxY, v.y);
      box.minZ = Math.min(box.minZ, v.z); box.maxZ = Math.max(box.maxZ, v.z);
      if (i % 3 === 0) sample.push([v.x, v.y]);
    }
    return out;
  });
  const layout = rigLayout(box, mode, measure(sample, box));
  // The bones live under the model's root, so whole-body motion carries them along.
  const root = object.children[0] ?? object;
  const bones = layout.bones.map((b) => Object.assign(new THREE.Bone(), { name: b.name }));
  layout.bones.forEach((b, i) => {
    const parent = b.parent >= 0 ? bones[b.parent] : root;
    parent.add(bones[i]);
    parent.updateMatrixWorld(true);
    const world = object.localToWorld(new THREE.Vector3(...b.at));
    bones[i].position.copy(parent.worldToLocal(world));
    bones[i].updateMatrixWorld(true);
  });
  const skeleton = new THREE.Skeleton(bones);
  meshes.forEach((mesh, k) => {
    const geometry = mesh.geometry.clone();
    const count = geometry.attributes.position.count;
    const index = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    const p = local[k];
    for (let i = 0; i < count; i++) {
      layout.assign(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).forEach(([b, w], n) => { index[i * 4 + n] = b; weight[i * 4 + n] = w; });
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
    const skinned = new THREE.SkinnedMesh(geometry, mesh.material);
    Object.assign(skinned, { name: mesh.name, castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow, frustumCulled: mesh.frustumCulled, renderOrder: mesh.renderOrder });
    skinned.position.copy(mesh.position);
    skinned.quaternion.copy(mesh.quaternion);
    skinned.scale.copy(mesh.scale);
    mesh.parent.add(skinned);
    mesh.parent.remove(mesh);
    skinned.updateMatrixWorld(true);
    skinned.bind(skeleton, skinned.matrixWorld);
  });
  object.userData.autoRigged = true;
  return true;
}
