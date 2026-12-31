// The owner's ground and paths (public/js/sanctuary/landEdits.js) and the live ground mesh (landShape.js):
// walking, the drawn mesh and the nature must all agree on the ground after it is edited (roadmap E3).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import * as THREE from 'three';
import {
  addPath, brush, BRUSHES, changedChunks, chunkBox, deletePath, drawnLine, LAND, landField, lineBoxes, lineLength, packLand, steepest,
} from '../public/js/sanctuary/landEdits.js';
import { createLandShape, gridNormals, onMesh, pointsIn } from '../public/js/sanctuary/landShape.js';
import { applyEdits, changeCount, createHistory, emptyMap } from '../public/js/sanctuary/mapEdits.js';
import { planNature } from '../public/js/sanctuary/natureLayout.js';
import { pathLookup, WIDTH } from '../public/js/sanctuary/paths.js';
import { MOVE } from '../public/js/sanctuary/player.js';
import { HABITATS } from '../public/js/sanctuary/zoo.js';
import { LAKE, landKeep, LIFT, meshHeight, terrainHeight, TERRAIN_SIZE } from '../public/js/sanctuary/terrain.js';

const { roles } = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url)));
const raise = (field, x, z, extra = {}) => brush(field, { kind: 'raise', x, z, radius: 12, amount: 6, baseAt: terrainHeight, ...extra });

describe('the ground brushes', () => {
  test('raise and lower: strongest in the middle, nothing at the edge, smooth between points', () => {
    const f = landField();
    raise(f, 100, 60);
    assert.ok(Math.abs(f.at(100, 60) - 6) < 1e-6);
    assert.equal(f.at(100 + 13, 60), 0);
    assert.ok(f.at(106, 60) > 0 && f.at(106, 60) < 6);
    assert.ok(Math.abs(f.at(101, 60) - (f.at(100, 60) + f.at(102, 60)) / 2) < 1e-6);
    raise(f, 100, 60, { kind: 'lower' });
    assert.ok(Math.abs(f.at(100, 60)) < 1e-6, 'lowering takes it back');
  });

  test('never past the limits, nor off the grid', () => {
    const f = landField();
    for (let i = 0; i < 20; i++) { raise(f, 100, 60); raise(f, -100, 60, { kind: 'lower' }); }
    assert.equal(f.at(100, 60), LAND.up);
    assert.equal(f.at(-100, 60), -LAND.down);
    assert.equal(raise(f, 1000, 0).size, 0);
  });

  test('flatten levels the ground itself; smooth evens it out; original brings it back', () => {
    const height = (f, x, z) => terrainHeight(x, z) + f.at(x, z);
    const spread = (f) => {
      const hs = [];
      for (let x = 116; x <= 124; x += 2) for (let z = 76; z <= 84; z += 2) hs.push(height(f, x, z));
      return Math.max(...hs) - Math.min(...hs);
    };
    const f = landField();
    const before = spread(f);
    for (let i = 0; i < 60; i++) raise(f, 120, 80, { kind: 'flatten', radius: 20, amount: 0.4, target: 5 });
    assert.ok(Math.abs(height(f, 120, 80) - 5) < 0.01);
    assert.ok(spread(f) < 0.05 && before > 0.05, `level: ${spread(f)} (was ${before})`);
    const g = landField();
    raise(g, 120, 80, { radius: 5, amount: 8 }); // a sharp bump
    const top = height(g, 120, 80);
    for (let i = 0; i < 10; i++) raise(g, 120, 80, { kind: 'smooth', radius: 12, amount: 0.5 });
    assert.ok(height(g, 120, 80) < top - 2);
    for (let i = 0; i < 80; i++) raise(g, 120, 80, { kind: 'original', radius: 30, amount: 0.5 });
    assert.deepEqual(packLand(g), {}, 'nothing left to store');
    assert.equal(BRUSHES.length, 5);
  });

  test('stored as whole centimetres, only where touched, sharing what did not change', () => {
    const f = landField();
    const keys = raise(f, 100, 60);
    const land = packLand(f);
    assert.deepEqual(Object.keys(land).sort(), [...keys].sort());
    for (const c of Object.values(land)) assert.ok(c.length === LAND.chunk ** 2 && c.every(Number.isInteger));
    assert.deepEqual(packLand(landField(land)), land, 'the same after a save and a load');
    const g = landField(land);
    raise(g, -150, -150);
    const next = packLand(g, land);
    for (const k of Object.keys(land)) assert.equal(next[k], land[k], 'shared, not copied');
    const changed = changedChunks(land, next);
    assert.ok(changed.length && changed.every((k) => !land[k]));
    assert.deepEqual(changedChunks(land, JSON.parse(JSON.stringify(land))), []);
    assert.deepEqual(changedChunks({ '1,1': null }, {}), ['1,1']);
    // A chunk's box holds everything it changes.
    const b = chunkBox('0,0');
    const h = landField({ '0,0': Array(LAND.chunk ** 2).fill(100) });
    for (let x = -10; x < 45; x += 0.5) for (let z = -10; z < 45; z += 0.5) if (h.at(x, z)) assert.ok(x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
  });
});

describe('the ground where things were built is fixed', () => {
  test('no change on the plaza, the habitats, the lake or the lift; free out in the meadow', () => {
    const clear = (x, z, r) => { for (let a = 0; a < 6.3; a += 0.3) assert.equal(landKeep(x + Math.cos(a) * r, z + Math.sin(a) * r), 0, `${x}, ${z}`); };
    clear(0, 0, 11);
    for (const h of HABITATS) clear(h.x, h.z, h.id === 'meadow' ? 10 : h.r);
    clear(LAKE.x, LAKE.z, LAKE.r * 1.75);
    for (const s of [LIFT.base, LIFT.top]) clear(s.x, s.z, LIFT.pad);
    for (let t = 0; t <= 1; t += 0.05) clear(LIFT.base.x + (LIFT.top.x - LIFT.base.x) * t, LIFT.base.z + (LIFT.top.z - LIFT.base.z) * t, 5);
    let free = 0;
    let all = 0;
    for (let x = -280; x <= 280; x += 10) for (let z = -280; z <= 280; z += 10) if (Math.hypot(x, z) < 285) { all++; if (landKeep(x, z) > 0.99) free++; }
    assert.ok(free / all > 0.8, `${Math.round((free / all) * 100)}% free`);
  });
});

/** The land mesh as world.js builds it, coarser or finer. */
function mesh(segments) {
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)) - 0.03);
  geo.computeVertexNormals();
  return geo;
}

describe('the ground on screen', () => {
  for (const [segments, on] of [[180, 'phones'], [340, 'computers']]) {
    test(`walking, trees and paths stand on the ground as drawn (${on})`, () => {
      const geo = mesh(segments);
      const painted = new Set();
      const shape = createLandShape({ geo, size: TERRAIN_SIZE, segments, shape: (x, z, h, change) => (change ? change * landKeep(x, z) : 0), repaint: (list) => list.forEach((p) => painted.add(p)) });
      assert.equal(shape.shift(100, 60), 0);
      const f = landField();
      raise(f, 100, 60, { radius: 20, amount: 9 });
      raise(f, 40, 40, { kind: 'lower', radius: 14, amount: 5 }); // (beside a habitat: fades out)
      const tree = new THREE.Group();
      tree.position.set(101, 3, 62);
      const group = new THREE.Group().add(tree);
      shape.follow(group);
      const land = packLand(f);
      shape.setLand(landField(land), Object.keys(land).map(chunkBox));
      const pos = geo.attributes.position;
      const drawn = (x, z) => onMesh(x, z, segments, TERRAIN_SIZE, (i, j) => pos.getY(j * (segments + 1) + i));
      for (let k = 0; k < 400; k++) {
        const x = 20 + ((k * 7.3) % 110);
        const z = 20 + ((k * 3.1) % 70);
        assert.ok(Math.abs(meshHeight(x, z, segments) + shape.shift(x, z) - drawn(x, z)) < 1e-3, `at ${x}, ${z}`);
      }
      assert.ok(shape.shift(100, 60) > 7);
      assert.ok(Math.abs(tree.position.y - 3 - shape.shift(101, 62)) < 1e-6, 'a tree on it rides along');
      for (const h of HABITATS) assert.equal(shape.shift(h.x, h.z), 0, h.id);
      // The normals worked out for the changed part are the whole mesh's own.
      const nor = geo.attributes.normal.array.slice();
      geo.computeVertexNormals();
      let worst = 0;
      for (let i = 0; i < nor.length; i++) worst = Math.max(worst, Math.abs(nor[i] - geo.attributes.normal.array[i]));
      assert.ok(worst < 1e-3, `normals differ by ${worst}`);
      assert.ok(painted.size > 50 && painted.size < pos.count / 4, 'only the changed part is painted again');
      // Back to nothing: exactly the generated ground.
      shape.setLand(landField(), Object.keys(land).map(chunkBox));
      for (const [x, z] of [[100, 60], [40, 40], [110, 70]]) assert.equal(shape.shift(x, z), 0);
      assert.ok(Math.abs(tree.position.y - 3) < 1e-6);
    });
  }

  test('normals at the mesh’s own edges too', () => {
    const geo = mesh(40);
    const nor = geo.attributes.normal.array.slice();
    gridNormals(geo.attributes.position, geo.attributes.normal, 40, TERRAIN_SIZE, pointsIn({ minX: -400, maxX: 400, minZ: -400, maxZ: 400 }, 40, TERRAIN_SIZE).list);
    nor.forEach((v, i) => assert.ok(Math.abs(v - geo.attributes.normal.array[i]) < 1e-4));
  });
});

describe('drawn paths', () => {
  const clicks = [[60, 70], [80, 75], [84, 78], [120, 60], [118, 100]];
  test('a smooth trail through every clicked point, without loops', () => {
    const line = drawnLine(clicks);
    for (const [x, z] of clicks) assert.ok(line.some(([a, b]) => Math.hypot(a - x, b - z) < 1e-9), `through ${x}, ${z}`);
    for (let i = 1; i < line.length; i++) assert.ok(Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) < 5);
    const straight = clicks.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - clicks[i - 1][0], p[1] - clicks[i - 1][1]) : 0), 0);
    assert.ok(lineLength(line) < straight * 1.2, `${lineLength(line)} m for ${straight} m`);
    assert.equal(drawnLine([[1, 1]]).length, 1);
    assert.equal(drawnLine([[1, 1], [1, 1], [9, 1]]).length, 5, 'a double click is one point');
    for (const [x, z] of line) assert.ok(lineBoxes(line).some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ));
  });

  test('a path over a cliff is too steep to walk; the same one on level ground is not', () => {
    const line = drawnLine([[0, 0], [20, 0]]);
    assert.ok(steepest(line, (x) => (x > 10 ? 6 : 0)) > MOVE.maxClimb);
    assert.ok(Math.abs(steepest(line, (x) => x * 0.5) - 0.5) < 1e-9);
    assert.equal(steepest(line, () => 3), 0);
  });

  test('generated trees and rocks make way for it, the owner’s own stay; pieces ride on moved ground', () => {
    const base = planNature({ heightAt: terrainHeight });
    const tree = base.trees.find((t) => Math.hypot(t.x, t.z) > 60 && Math.hypot(t.x, t.z) < 200);
    const { doc } = addPath({ ...emptyMap(), added: [{ id: 'a1', model: 'Pine_1', x: tree.x + 1, z: tree.z, scale: 1, turn: 0 }] }, [[tree.x - 20, tree.z], [tree.x + 20, tree.z]]);
    const own = pathLookup(doc.paths.map((p) => ({ id: p.id, points: drawnLine(p.points) })));
    const lifted = (x, z) => (Math.hypot(x - tree.x, z - tree.z) < 30 ? 4 : 0);
    const { plan } = applyEdits(base, doc, { groundAt: (x, z) => terrainHeight(x, z) + lifted(x, z), roles, shift: lifted, pathDistance: own.distance });
    for (const it of [...plan.trees, ...plan.plants, ...plan.rocks]) assert.ok(it.id === 'a1' || own.distance(it.x, it.z) >= WIDTH);
    const mine = plan.trees.find((t) => t.id === 'a1');
    assert.ok(Math.abs(mine.y - (terrainHeight(mine.x, mine.z) + 4 - 0.2)) < 1e-9);
    const near = base.trees.find((t) => lifted(t.x, t.z) && own.distance(t.x, t.z) > 6);
    assert.ok(Math.abs(plan.trees.find((t) => t.x === near.x && t.z === near.z).y - near.y - 4) < 1e-9);
    const far = base.trees.find((t) => !lifted(t.x, t.z));
    assert.ok(plan.trees.includes(far), 'the rest are the same pieces');
  });

  test('drawing, deleting and shaping count as changes, and undo brings the ground back', () => {
    const f = landField();
    raise(f, 100, 60);
    const h = createHistory(emptyMap());
    h.do({ ...h.current, land: packLand(f) });
    const { doc, id } = addPath(h.current, [[60.123, 70], [80, 75]]);
    assert.deepEqual(doc.paths[0], { id: 'p1', points: [[60.12, 70], [80, 75]] });
    h.do(doc);
    assert.equal(changeCount(h.current), 2);
    assert.equal(addPath(doc, [[1, 1], [2, 2]]).id, 'p2');
    assert.deepEqual(deletePath(doc, id).paths, []);
    h.undo();
    h.undo();
    assert.deepEqual(h.current.land, {});
    assert.equal(changeCount(h.current), 0);
  });
});
