// The Sanctuary's stylized nature (public/js/sanctuary/natureLayout.js): where the forest, plants, rocks,
// paths and grass clumps stand, and the trunks you walk round.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { forestAt, grassCell, GRASS_CELL, LEAF_COLOURS, MAX_SLOPE, NATURE, planNature, solidIndex, TRUNK } from '../public/js/sanctuary/natureLayout.js';
import { LAKE, LIFT, liftLineDistance, PATH_WIDTH, pathDistance, PATHS, terrainHeight } from '../public/js/sanctuary/terrain.js';
import { HABITATS } from '../public/js/sanctuary/zoo.js';

// The world's reservations, as world.js passes them.
const clear = (x, z, r) => Math.hypot(x, z) < 6.2 + 13 + r
  || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.75 + r
  || liftLineDistance(x, z) < 8.5 + r
  || [LIFT.base, LIFT.top].some((p) => Math.hypot(x - p.x, z - p.z) < 9 + r)
  || HABITATS.some((h) => h.id !== 'meadow' && Math.hypot(x - h.x, z - h.z) < h.r * (h.id === 'woods' ? 0.55 : 0.85) + r)
  || pathDistance(x, z) < PATH_WIDTH + 1 + r;
const plan = planNature({ heightAt: terrainHeight, clear, paths: PATHS.lines });
const manifest = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url)));
const far = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/far/far.json', import.meta.url)));

describe('Sanctuary nature', () => {
  test('a forest that fills much of the map, with meadows between', () => {
    assert.ok(plan.trees.length > 2500, `${plan.trees.length} trees`);
    // Share of the land (outside the plaza, within the forest's reach) under woods.
    let wooded = 0;
    let land = 0;
    for (let x = -240; x <= 240; x += 8) {
      for (let z = -240; z <= 240; z += 8) {
        if (Math.hypot(x, z) < 30 || Math.hypot(x, z) > NATURE.radius) continue;
        land++;
        if (forestAt(x, z) >= 0.42) wooded++;
      }
    }
    assert.ok(wooded / land > 0.45 && wooded / land < 0.8, `${Math.round((wooded / land) * 100)}% wooded`);
  });

  test('the same plan every time (every graphics level and visit show one world)', () => {
    assert.deepEqual(planNature({ heightAt: terrainHeight, clear }).trees.slice(0, 40), plan.trees.slice(0, 40));
    assert.deepEqual(grassCell(3, -2, { heightAt: terrainHeight }), grassCell(3, -2, { heightAt: terrainHeight }));
  });

  test('nothing on the plaza, the lake shore, the lift line or its pads, nor the habitats\' middles', () => {
    for (const it of [...plan.trees, ...plan.plants, ...plan.rocks]) assert.ok(!clear(it.x, it.z, 0), `${it.model} at ${it.x.toFixed(1)}, ${it.z.toFixed(1)}`);
  });

  test('trees: well spaced, below the snow, standing on the ground', () => {
    for (const t of plan.trees) {
      assert.ok(terrainHeight(t.x, t.z) <= NATURE.snowline);
      assert.ok(Math.abs(t.y - (terrainHeight(t.x, t.z) - 0.2)) < 1e-9);
    }
    const sample = plan.trees.slice(0, 400);
    for (let i = 0; i < sample.length; i++) {
      for (let j = i + 1; j < sample.length; j++) assert.ok(Math.hypot(sample[i].x - sample[j].x, sample[i].z - sample[j].z) >= NATURE.spacing - 1e-9);
    }
  });

  test('grass everywhere except the plaza and the water; denser with the ⚙ grass setting', () => {
    const grassClear = (x, z) => Math.hypot(x, z) < 6.8 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.35;
    let cells = 0;
    let empty = 0;
    for (let i = -10; i < 10; i++) {
      for (let j = -10; j < 10; j++) {
        cells++;
        if (!grassCell(i, j, { heightAt: terrainHeight, clear: grassClear }).length) empty++;
      }
    }
    assert.ok(empty / cells < 0.05, `${empty} of ${cells} cells bare`);
    const cell = grassCell(2, 2, { heightAt: terrainHeight });
    assert.ok(cell.every((g) => Math.floor(g.x / GRASS_CELL) === 2 && Math.floor(g.z / GRASS_CELL) === 2));
    assert.ok(grassCell(2, 2, { heightAt: terrainHeight, density: 1.5 }).length > cell.length * 1.3);
    assert.ok(cell.some((g) => g.model.startsWith('Grass')) && cell.every((g) => manifest.triangles[g.model]));
  });

  test('every model the plan uses is in the built file, and every tree has a far view', () => {
    for (const it of [...plan.trees, ...plan.plants, ...plan.rocks, ...plan.stones]) assert.ok(manifest.triangles[it.model], it.model);
    for (const t of new Set(plan.trees.map((x) => x.model))) assert.ok(far.trees[t], `far view of ${t}`);
    assert.equal(manifest.licence, 'CC0 1.0');
  });

  test('groves of autumn orange and lilac among the green, each a built model with a far view', () => {
    const leafy = plan.trees.filter((t) => t.model.startsWith('CommonTree'));
    for (const colour of Object.keys(LEAF_COLOURS)) {
      const grove = leafy.filter((t) => t.model.endsWith(`_${colour}`));
      const share = grove.length / leafy.length;
      assert.ok(share > 0.04 && share < 0.25, `${colour}: ${Math.round(share * 100)}% of the leafy trees`);
      assert.deepEqual(manifest.roles[colour.toLowerCase()], manifest.roles.tree.map((n) => `${n}_${colour}`));
      // In groves, not scattered: most have a same-coloured tree within 12 m.
      const near = grove.filter((t) => grove.some((o) => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 12));
      assert.ok(near.length / grove.length > 0.8, `${colour} trees stand together`);
      for (const t of grove) assert.ok(TRUNK[t.model] && far.trees[t.model]);
    }
  });

  test('you walk round trunks and big rocks, not through them; open ground is free', () => {
    const solid = solidIndex([...plan.trees, ...plan.rocks]);
    const t = plan.trees[0];
    assert.ok(solid(t.x, t.z));
    assert.ok(solid(t.x + TRUNK[t.model] * t.scale * 0.9, t.z));
    assert.ok(!solid(0, 0), 'the plaza is open');
    assert.ok(!solid(t.x + 3, t.z + 3) || plan.trees.some((o) => o !== t && Math.hypot(o.x - t.x - 3, o.z - t.z - 3) < 1.5));
  });
});

describe('Sanctuary nature: sitting on the ground as drawn', () => {
  test('meshHeight is the mesh: exact at its points, flat across its triangles', async () => {
    const { meshHeight, TERRAIN_SIZE } = await import('../public/js/sanctuary/terrain.js');
    const step = TERRAIN_SIZE / 180;
    const x0 = -400 + step * 60;
    const z0 = -400 + step * 140;
    assert.ok(Math.abs(meshHeight(x0, z0, 180) - (terrainHeight(x0, z0) - 0.03)) < 1e-9);
    // Midway along the shared diagonal: the average of its two ends.
    const mid = meshHeight(x0 + step / 2, z0 + step / 2, 180);
    assert.ok(Math.abs(mid - (meshHeight(x0 + step, z0, 180) + meshHeight(x0, z0 + step, 180)) / 2) < 1e-9);
  });

  test('no tree or rock perched on a steep slope', () => {
    for (const it of [...plan.trees, ...plan.rocks]) {
      const slope = Math.hypot(terrainHeight(it.x + 1, it.z) - terrainHeight(it.x - 1, it.z), terrainHeight(it.x, it.z + 1) - terrainHeight(it.x, it.z - 1)) / 2;
      assert.ok(slope <= MAX_SLOPE + 1e-9, `${it.model} at ${it.x.toFixed(0)}, ${it.z.toFixed(0)}`);
    }
  });

  test('no rocks up on the snowy peaks (they read as floating specks against the snow)', () => {
    for (const r of plan.rocks) assert.ok(terrainHeight(r.x, r.z) <= NATURE.snowline, `${r.model} at ${r.x.toFixed(0)}, ${r.z.toFixed(0)}`);
  });

  test('grass clumps close enough together to cover the meadow', () => {
    let n = 0;
    for (let i = 0; i < 6; i++) n += grassCell(i + 2, i - 3, { heightAt: terrainHeight }).length;
    assert.ok(n / (6 * GRASS_CELL * GRASS_CELL) >= 0.55, `${(n / (6 * GRASS_CELL * GRASS_CELL)).toFixed(2)} clumps per m²`);
  });
});

test('far grass clumps are the lighter models, and those are in the built file', async () => {
  const { FAR_GRASS } = await import('../public/js/sanctuary/nature.js');
  for (const [heavy, light] of Object.entries(FAR_GRASS)) {
    assert.ok(manifest.triangles[light] < manifest.triangles[heavy], `${light} lighter than ${heavy}`);
  }
});
