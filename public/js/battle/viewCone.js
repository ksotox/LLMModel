// Which way the camera looks across the ground, so the grass blades behind it can be skipped in the
// vertex shader (before the wind noise and the ground lookups). The view's footprint on the ground is
// the wedge between the four corner rays of the picture, seen from above; anything outside it (plus a
// margin) can't be on screen. Looking steeply down or up, things behind the camera's spot show too:
// then nothing is skipped.

import * as THREE from 'three';

const corner = new THREE.Vector3();
const origin = new THREE.Vector3();

/**
 * The camera's view along the ground: { x, z, cos }, `x, z` its forward direction (unit) and `cos` the
 * cosine of the widest angle off it at which anything on screen lies, plus `marginDeg`; cos is -2 (skip
 * nothing) when the view looks too steeply down or up for a wedge. The camera's matrices must be up to
 * date. Pure (it writes `out`).
 */
export function viewCone(camera, marginDeg = 10, out = { x: 0, z: -1, cos: -2 }) {
  out.cos = -2;
  const e = camera.matrixWorld.elements;
  const len = Math.hypot(e[8], e[10]);
  if (len < 0.2) return out; // (straight down or up)
  const fx = -e[8] / len;
  const fz = -e[10] / len;
  out.x = fx;
  out.z = fz;
  origin.setFromMatrixPosition(camera.matrixWorld);
  let widest = 0;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    corner.set(sx, sy, 0.5).unproject(camera).sub(origin);
    const along = corner.x * fx + corner.z * fz;
    const across = Math.abs(corner.x * fz - corner.z * fx);
    if (along <= 0.05 * Math.hypot(along, across)) return out; // (a corner looks back over the camera)
    widest = Math.max(widest, Math.atan2(across, along));
  }
  const angle = widest + (marginDeg * Math.PI) / 180;
  if (angle < Math.PI * 0.9) out.cos = Math.cos(angle);
  return out;
}
