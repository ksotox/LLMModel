// The Sanctuary's ski lift: a chairlift from the plaza's east edge up to a summit (terrain.js LIFT). Two
// wooden stations, steel towers, a sagging haul rope and chairs going round it. The trainer rides a chair
// up or down; from a chair high above the ground, Space drops off into the paraglider.
// Where it runs: liftLine.js.

import { chairAt, LIFT_SPEED, liftLine, ROPE_HEIGHT, ropeAt, SEAT_DROP, seatAt, SIDE } from './liftLine.js';

/**
 * Build the lift into `scene`. `lift`: terrain.js LIFT; `heightAt(x, z)`: the land; `planks`, `bark`:
 * wood.js textures ({ color, normal }). Returns { line, group, solids, update(t), dispose() } (solids:
 * [{ x, z, r }] the stations' posts and the towers' feet, to walk round).
 */
export function buildSkiLift(THREE, lift, { heightAt, planks, dark = false } = {}) {
  const line = liftLine(lift.base, lift.top, heightAt);
  const group = new THREE.Group();
  group.name = 'ski-lift';
  const owned = [];
  const keep = (x) => { owned.push(x); return x; };
  const wood = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, map: planks?.color ?? null, normalMap: planks?.normal ?? null, roughness: 0.85 }));
  const roofMat = keep(new THREE.MeshStandardMaterial({ color: dark ? 0x6b2b26 : 0x9b3b2e, roughness: 0.7 }));
  const steel = keep(new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.7, roughness: 0.4 }));
  const ropeMat = keep(new THREE.MeshStandardMaterial({ color: 0x2b2b2b, metalness: 0.5, roughness: 0.5 }));
  const seatMat = keep(new THREE.MeshStandardMaterial({ color: 0x1f6feb, roughness: 0.6 }));
  const solids = [];

  // The stations: a plank deck, four posts, a pitched roof and the bullwheel the rope turns round.
  const station = (s, flip) => {
    const g = new THREE.Group();
    const head = ropeAt(line, s);
    const y = heightAt(head.x, head.z);
    g.position.set(head.x, y, head.z);
    g.rotation.y = head.heading + (flip ? Math.PI : 0);
    const deck = new THREE.Mesh(keep(new THREE.BoxGeometry(7, 0.3, 9)), wood);
    deck.position.y = 0.05;
    deck.receiveShadow = deck.castShadow = true;
    g.add(deck);
    const postGeo = keep(new THREE.CylinderGeometry(0.16, 0.2, ROPE_HEIGHT + 1.6, 8));
    for (const [px, pz] of [[-3.1, -4], [3.1, -4], [-3.1, 2.2], [3.1, 2.2]]) {
      const post = new THREE.Mesh(postGeo, wood);
      post.position.set(px, (ROPE_HEIGHT + 1.6) / 2, pz);
      post.castShadow = true;
      g.add(post);
      const w = new THREE.Vector3(px, 0, pz).applyEuler(g.rotation).add(g.position);
      solids.push({ x: w.x, z: w.z, r: 0.35 });
    }
    const roof = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.01, 6.2, 2, 4, 1)), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 1.2);
    roof.position.set(0, ROPE_HEIGHT + 2.5, -0.9);
    roof.castShadow = true;
    g.add(roof);
    const wheel = new THREE.Mesh(keep(new THREE.TorusGeometry(SIDE, 0.12, 8, 32)), steel);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(0, ROPE_HEIGHT, flip ? 1.4 : -1.4);
    g.add(wheel);
    group.add(g);
    return { group: g, wheel };
  };
  const bottom = station(0, false);
  const summit = station(line.length, true);

  // The towers: a steel mast, a crossarm and a pair of sheaves on each side.
  const mastGeo = keep(new THREE.CylinderGeometry(0.28, 0.42, 1, 10));
  const armGeo = keep(new THREE.BoxGeometry(SIDE * 2 + 1, 0.3, 0.4));
  const sheaveGeo = keep(new THREE.CylinderGeometry(0.32, 0.32, 0.18, 14));
  for (const h of line.heads.slice(1, -1)) {
    const mast = new THREE.Mesh(mastGeo, steel);
    const height = h.y - h.ground + 0.4;
    mast.scale.y = height;
    mast.position.set(h.x, h.ground + height / 2 - 0.2, h.z);
    mast.castShadow = true;
    group.add(mast);
    const arm = new THREE.Mesh(armGeo, steel);
    arm.position.set(h.x, h.y + 0.25, h.z);
    arm.rotation.y = ropeAt(line, h.s).heading + Math.PI / 2;
    group.add(arm);
    for (const side of [-1, 1]) {
      const sh = new THREE.Mesh(sheaveGeo, steel);
      const a = arm.rotation.y;
      sh.position.set(h.x + Math.sin(a) * SIDE * side, h.y + 0.05, h.z + Math.cos(a) * SIDE * side);
      sh.rotation.set(0, a, Math.PI / 2);
      group.add(sh);
    }
    solids.push({ x: h.x, z: h.z, r: 0.6 });
  }

  // The haul rope: up on one side, down on the other.
  for (const up of [true, false]) {
    const pts = [];
    for (let s = 0; s <= line.length + 0.01; s += 2) {
      const p = seatAt(line, s, up);
      pts.push(new THREE.Vector3(p.x, p.y + SEAT_DROP, p.z));
    }
    const rope = new THREE.Mesh(keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.04, 5)), ropeMat);
    group.add(rope);
  }

  // The chairs: a hanger bar from the rope, a seat, a back and a safety bar (one shape, instanced).
  const chairGeo = (() => {
    const parts = [];
    const box = (w, hh, d, x, y, z) => { const b = new THREE.BoxGeometry(w, hh, d); b.translate(x, y, z); parts.push(b); };
    box(0.08, SEAT_DROP - 0.1, 0.08, 0, SEAT_DROP / 2 + 0.05, -0.35); // hanger
    box(1.1, 0.08, 0.55, 0, 0, 0); // seat
    box(1.1, 0.7, 0.08, 0, 0.36, -0.3); // back
    box(1.1, 0.05, 0.05, 0, 0.55, 0.35); // safety bar
    const merged = new THREE.BufferGeometry();
    // (merge by hand: positions, normals and an index)
    let count = 0;
    for (const p of parts) count += p.attributes.position.count;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const idx = [];
    let o = 0;
    for (const p of parts) {
      pos.set(p.attributes.position.array, o * 3);
      nor.set(p.attributes.normal.array, o * 3);
      for (const i of p.index.array) idx.push(i + o);
      o += p.attributes.position.count;
      p.dispose();
    }
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    merged.setIndex(idx);
    return keep(merged);
  })();
  const loop = line.length * 2;
  const count = Math.max(8, Math.round(loop / 16));
  const chairs = new THREE.InstancedMesh(chairGeo, seatMat, count);
  chairs.castShadow = true;
  chairs.frustumCulled = false;
  group.add(chairs);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();

  /** A chair of the trainer's own (the one being ridden), drawn separately so it goes with them. */
  const ridden = new THREE.Mesh(chairGeo, seatMat);
  ridden.castShadow = true;
  ridden.visible = false;
  group.add(ridden);

  return {
    line,
    group,
    solids,
    bottom: bottom.group,
    summit: summit.group,
    /** Move the chairs round to time `t` (seconds); `rider`: { s, up } of the ridden chair, or null. */
    update(t, rider = null) {
      for (let i = 0; i < count; i++) {
        const c = chairAt(line, i / count + (t * LIFT_SPEED) / loop);
        q.setFromAxisAngle(up, c.heading);
        m.compose(p.set(c.x, c.y, c.z), q, one);
        chairs.setMatrixAt(i, m);
      }
      chairs.instanceMatrix.needsUpdate = true;
      bottom.wheel.rotation.z = summit.wheel.rotation.z = (t * LIFT_SPEED) / SIDE;
      ridden.visible = Boolean(rider);
      if (rider) {
        const c = seatAt(line, rider.s, rider.up);
        ridden.position.set(c.x, c.y, c.z);
        ridden.rotation.y = c.heading;
      }
    },
    dispose() {
      group.parent?.remove(group);
      for (const x of owned) x.dispose?.();
    },
  };
}
