// Moving the Sanctuary's ground while it is on screen (the owner's map edits, sanctuary/landEdits.js): the
// land mesh's points, normals, colours and photo layers, the grass that stands on it, and everything else
// that was set on the ground when the world was built. Only the part that changed is worked out again.
//
// The move is worked out at the mesh's own points and is flat across its triangles, like the ground you
// see: shift(x, z) is exactly how far the drawn ground moved, on phones (a coarser mesh) too, so walking,
// trees and paths can all add it to the generated height and never float or sink.
//
//   createLandShape(kit) → { shift(x, z), setLand(field, boxes), follow(mesh), followStrips(geo), refresh(boxes) }

/** The heights of a square grid mesh read as it is drawn: flat across each of its triangles. at(i, j): a point's. */
export function onMesh(x, z, segments, size, at) {
  const step = size / segments;
  const half = size / 2;
  const fx = Math.min(Math.max((x + half) / step, 0), segments - 1e-9);
  const fz = Math.min(Math.max((z + half) / step, 0), segments - 1e-9);
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  // (PlaneGeometry's squares split along the diagonal from (i, j + 1) to (i + 1, j).)
  if (u + v <= 1) {
    const h = at(i, j);
    return h + (at(i + 1, j) - h) * u + (at(i, j + 1) - h) * v;
  }
  const h = at(i + 1, j + 1);
  return h + (at(i, j + 1) - h) * (1 - u) + (at(i + 1, j) - h) * (1 - v);
}

/** The points (their numbers in the mesh) inside a box, `margin` points further out: { list, first, last }. */
export function pointsIn(box, segments, size, margin = 0) {
  const step = size / segments;
  const half = size / 2;
  const clamp = (v) => Math.min(segments, Math.max(0, v));
  const i0 = clamp(Math.floor((box.minX + half) / step) - margin);
  const i1 = clamp(Math.ceil((box.maxX + half) / step) + margin);
  const j0 = clamp(Math.floor((box.minZ + half) / step) - margin);
  const j1 = clamp(Math.ceil((box.maxZ + half) / step) + margin);
  const list = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) list.push(j * (segments + 1) + i);
  return { list, first: j0 * (segments + 1) + i0, last: j1 * (segments + 1) + i1 };
}

/** Normals of some points of the mesh, the same as computeVertexNormals gives them (its triangles weighted by area). */
export function gridNormals(pos, nor, segments, size, list) {
  const row = segments + 1;
  const step = size / segments;
  const y = pos.array;
  for (const p of list) {
    const i = p % row;
    const j = (p - i) / row;
    const h = y[p * 3 + 1];
    let nx = 0;
    let ny = 0;
    let nz = 0;
    // A triangle whose ground rises `a` along x and `b` along z has the normal (-a, step, -b).
    const add = (a, b) => { nx -= a; ny += step; nz -= b; };
    const at = (di, dj) => y[(p + di + dj * row) * 3 + 1];
    const left = i > 0;
    const right = i < segments;
    const up = j > 0;
    const down = j < segments;
    if (right && down) add(at(1, 0) - h, at(0, 1) - h);
    if (left && up) add(h - at(-1, 0), h - at(0, -1));
    if (left && down) { add(h - at(-1, 0), at(-1, 1) - at(-1, 0)); add(at(0, 1) - at(-1, 1), at(0, 1) - h); }
    if (right && up) { add(at(1, -1) - at(0, -1), h - at(0, -1)); add(at(1, 0) - h, at(1, 0) - at(1, -1)); }
    const len = Math.hypot(nx, ny, nz) || 1;
    nor.setXYZ(p, nx / len, ny / len, nz / len);
  }
}

const inBoxes = (boxes, x, z, pad = 0) => boxes.some((b) => x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad);

/**
 * `geo`: the land mesh's geometry (a PlaneGeometry laid flat, `size` m, `segments` a side), its heights
 * already set. shape(x, z, h, change): metres the ground at height h moves there in all, when the owner's
 * brushes moved it by `change` (sanctuary/waterEdits.js: with the water's hollows). repaint(points): colours,
 * layers and grass of those points again. gone(x, z): a tree standing here is hidden (it is on a drawn path).
 */
export function createLandShape({ geo, size, segments, shape, repaint, gone = () => false }) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const row = segments + 1;
  const base = new Float32Array(pos.count); // the generated heights
  for (let i = 0; i < pos.count; i++) base[i] = pos.getY(i);
  const moved = new Float32Array(pos.count);
  let any = false;
  const shift = (x, z) => (any ? onMesh(x, z, segments, size, (i, j) => moved[j * row + i]) : 0);
  const followers = [];
  const step = size / segments;

  const upload = (attr, first, last) => {
    attr.addUpdateRange(first * attr.itemSize, (last - first + 1) * attr.itemSize);
    attr.needsUpdate = true;
  };
  /** The ground's normals, colours and grass in these boxes again, and what stands on it. */
  const refresh = (boxes) => {
    for (const box of boxes) {
      const { list, first, last } = pointsIn(box, segments, size, 1);
      gridNormals(pos, nor, segments, size, list);
      repaint(list);
      for (const attr of Object.values(geo.attributes)) if (attr !== geo.attributes.uv) upload(attr, first, last);
    }
    for (const f of followers) f(boxes);
  };

  return {
    shift,
    refresh,
    /** Draw this land (landEdits.js landField) in the boxes where it changed. */
    setLand(field, boxes) {
      for (const box of boxes) {
        for (const p of pointsIn(box, segments, size).list) {
          const x = pos.getX(p);
          const z = pos.getZ(p);
          moved[p] = shape(x, z, base[p], field.at(x, z));
          if (moved[p]) any = true;
          pos.setY(p, base[p] + moved[p]);
        }
      }
      refresh(boxes);
    },
    /** Things standing on the ground (an InstancedMesh, or a group of objects): they move with it. */
    follow(object, { hide = false } = {}) {
      const place = (x, z, y0) => (hide && gone(x, z) ? y0 - 200 : y0 + shift(x, z));
      if (object.isInstancedMesh) {
        const a = object.instanceMatrix.array;
        const y0 = new Float32Array(object.count);
        for (let i = 0; i < y0.length; i++) y0[i] = a[i * 16 + 13];
        followers.push((boxes) => {
          let changed = false;
          for (let i = 0; i < y0.length; i++) {
            const x = a[i * 16 + 12];
            const z = a[i * 16 + 14];
            if (!inBoxes(boxes, x, z, step)) continue;
            a[i * 16 + 13] = place(x, z, y0[i]);
            changed = true;
          }
          if (!changed) return;
          object.instanceMatrix.needsUpdate = true;
          object.boundingSphere = null; // (worked out again when next culled)
        });
        return;
      }
      const y0 = object.children.map((c) => c.position.y);
      followers.push((boxes) => object.children.forEach((c, i) => {
        if (inBoxes(boxes, c.position.x, c.position.z, step)) c.position.y = place(c.position.x, c.position.z, y0[i]);
      }));
    },
    /** A strip draped on the generated ground (the dirt paths): it moves with the ground. Returns a function to stop. */
    followStrips(strips) {
      const p = strips.attributes.position;
      const y0 = Float32Array.from({ length: p.count }, (_, i) => p.getY(i));
      const move = (boxes) => {
        let changed = false;
        for (let i = 0; i < p.count; i++) {
          if (boxes && !inBoxes(boxes, p.getX(i), p.getZ(i), step)) continue;
          p.setY(i, y0[i] + shift(p.getX(i), p.getZ(i)));
          changed = true;
        }
        if (!changed) return;
        p.needsUpdate = true;
        strips.computeVertexNormals();
        strips.boundingSphere = null;
      };
      move(null);
      followers.push(move);
      return () => followers.splice(followers.indexOf(move), 1);
    },
  };
}
