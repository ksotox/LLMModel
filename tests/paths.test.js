// The Sanctuary's dirt paths (sanctuary/paths.js) and gentle meadow hills (sanctuary/terrain.js meadowHills).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inLakeWater, LAKE, LIFT, meadowHills, PATH_WIDTH, pathDistance, pathMask, PATHS, terrainHeight } from '../public/js/sanctuary/terrain.js';
import { planNature } from '../public/js/sanctuary/natureLayout.js';
import { HABITATS } from '../public/js/sanctuary/zoo.js';

test('a path to every habitat, the ski lift, and two trails into the forest', () => {
  const ids = PATHS.lines.map((l) => l.id).sort();
  assert.deepEqual(ids, [...HABITATS.filter((h) => h.id !== 'meadow').map((h) => h.id), 'lift'].sort());
  for (const line of PATHS.lines) for (const [x, z] of line.points) assert.ok(pathDistance(x, z) < 1e-9, `${line.id} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  const woods = PATHS.lines.find((l) => l.id === 'woods').points.at(-1);
  const plain = PATHS.lines.find((l) => l.id === 'plain').points.at(-1);
  assert.ok(Math.hypot(...woods) > 90 && Math.hypot(...plain) > 90, 'out into the forest');
  const lift = PATHS.lines.find((l) => l.id === 'lift').points.at(-1);
  assert.ok(Math.hypot(lift[0] - LIFT.base.x, lift[1] - LIFT.base.z) < LIFT.pad + 2, 'to the lift\'s pad');
  assert.equal(pathMask(0, 120), 0);
  assert.equal(pathMask(...woods), 1);
});

test('paths stay on dry, walkable ground', () => {
  for (const line of PATHS.lines) {
    for (const [x, z] of line.points) {
      assert.ok(!inLakeWater(x, z), `${line.id}: in the lake at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      const slope = Math.hypot(terrainHeight(x + 1, z) - terrainHeight(x - 1, z), terrainHeight(x, z + 1) - terrainHeight(x, z - 1)) / 2;
      assert.ok(slope < 0.45, `${line.id}: ${slope.toFixed(2)} steep at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }
});

test('gentle hills: only rising, never steep, none in the plaza, the lake or the habitats\' middles', () => {
  let most = 0;
  for (let x = -150; x <= 150; x += 2) {
    for (let z = -150; z <= 150; z += 2) {
      const h = meadowHills(x, z);
      assert.ok(h >= 0);
      most = Math.max(most, h);
      const slope = Math.hypot(meadowHills(x + 0.5, z) - meadowHills(x - 0.5, z), meadowHills(x, z + 0.5) - meadowHills(x, z - 0.5));
      assert.ok(slope < 0.35, `${slope.toFixed(2)} at ${x}, ${z}`);
    }
  }
  assert.ok(most > 2, `up to ${most.toFixed(1)} m`);
  for (let a = 0; a < 6.28; a += 0.3) assert.equal(terrainHeight(Math.cos(a) * 15, Math.sin(a) * 15), 0, 'the plaza is flat');
  assert.equal(meadowHills(LAKE.x, LAKE.z), 0);
  for (const h of HABITATS) assert.equal(meadowHills(h.x, h.z), 0, h.id);
  // Hills only rise: no new hollows deep enough to swim in.
  for (let x = -140; x <= 140; x += 4) for (let z = -140; z <= 140; z += 4) if (meadowHills(x, z) > 0) assert.ok(terrainHeight(x, z) > LAKE.level - 0.15 || !inLakeWater(x, z));
});

test('nothing grows on a path: no tree, rock or plant; stepping stones lie along them', () => {
  const clear = (x, z, r) => Math.hypot(x, z) < 19 + r || pathDistance(x, z) < PATH_WIDTH + 1 + r;
  const plan = planNature({ heightAt: terrainHeight, clear, paths: PATHS.lines });
  for (const it of [...plan.trees, ...plan.plants, ...plan.rocks]) assert.ok(pathDistance(it.x, it.z) >= PATH_WIDTH, `${it.model} at ${it.x.toFixed(0)}, ${it.z.toFixed(0)}`);
  assert.ok(plan.stones.length > 60);
  for (const s of plan.stones) assert.ok(pathDistance(s.x, s.z) < 1, 'on a path');
});
