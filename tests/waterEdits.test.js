// The owner's water (public/js/sanctuary/waterEdits.js, roadmap E3): the lake moved or resized, and ponds.
// The ground as drawn must hold the water: under it inside, above it all round, on phones too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import * as THREE from 'three';
import * as world from '../public/js/battle/world.js';
import { inLakeWater, LAKE, lakeFill, landKeep, liftLineDistance, PATHS, shoreRadius, TERRAIN_SIZE, terrainHeight, WATER_KEEP_OUT } from '../public/js/battle/world.js';
import { moveShore, planHabitats } from '../public/js/sanctuary/habitats.js';
import { brush, landField } from '../public/js/sanctuary/landEdits.js';
import { createLandShape, onMesh } from '../public/js/sanctuary/landShape.js';
import { applyEdits, changeCount, emptyMap } from '../public/js/sanctuary/mapEdits.js';
import { shoreLine } from '../public/js/sanctuary/paths.js';
import { MOVE } from '../public/js/sanctuary/player.js';
import { addPond, bowl, createWaters, removeWater, updateWater, WATER, waterProblem, watersOf } from '../public/js/sanctuary/waterEdits.js';
import { freeSpot, HABITATS, settleCreatures, stepCreature } from '../public/js/sanctuary/zoo.js';

const { roles } = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url)));
const home = { x: LAKE.x, z: LAKE.z, level: LAKE.level, shore: shoreRadius() };
const kit = { home, homeReach: 28, baseAt: terrainHeight, fill: lakeFill, keep: landKeep };
const rules = { circles: WATER_KEEP_OUT, lift: liftLineDistance, lines: PATHS.lines.filter((l) => l.id !== 'shore') };
/** Spots where water of this size fits, across the meadow. */
const spots = (r, count, extra = {}) => {
  const w = createWaters(kit);
  const out = [];
  for (let x = -130; x <= 130 && out.length < count; x += 13) for (let z = -130; z <= 130 && out.length < count; z += 13) {
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < 45 + r) continue;
    if (!waterProblem({ id: 'new', x, z, r }, { ...rules, ground: w.ground, waters: out.map((o, i) => ({ id: `w${i}`, ...o })), ...extra })) out.push({ x, z, r });
  }
  return out;
};
function drawn(segments, waters) {
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)) - 0.03);
  geo.computeVertexNormals();
  const start = pos.array.slice();
  const shape = createLandShape({ geo, size: TERRAIN_SIZE, segments, shape: waters.shape, repaint: () => {} });
  return { shape, pos, start, at: (x, z) => onMesh(x, z, segments, TERRAIN_SIZE, (i, j) => pos.getY(j * (segments + 1) + i)) };
}

describe('water in the document', () => {
  test('ponds added, moved, deleted; the lake moved and put back; each counts as a change', () => {
    const { doc, id } = addPond(emptyMap(), { x: 90.123, z: 40, r: 8.2 });
    assert.deepEqual(doc.ponds, [{ id: 'w1', x: 90.12, z: 40, r: 8 }]);
    assert.equal(addPond(doc, { x: 0, z: 0, r: 1 }).doc.ponds[1].r, WATER.pondMin);
    const moved = updateWater(updateWater(doc, id, { x: 60, z: 1, r: 99 }), 'lake', { x: 70, z: -70, r: 3 });
    assert.deepEqual(moved.ponds, [{ id: 'w1', x: 60, z: 1, r: WATER.pondMax }]);
    assert.deepEqual(moved.lake, { x: 70, z: -70, r: WATER.lakeMin });
    assert.deepEqual(watersOf(moved).map((w) => w.id), ['lake', 'w1']);
    assert.equal(changeCount(moved), 2);
    assert.equal(changeCount(removeWater(removeWater(moved, 'lake'), 'w1')), 0);
    assert.deepEqual(watersOf({}), [], 'a save from before there was water');
  });
});

describe('where water can go', () => {
  test('plenty of places in the meadow; not on the plaza, a habitat, the lift, a path, other water or a cliff', () => {
    assert.ok(spots(8, 12).length >= 6, `${spots(8, 12).length} places for a 16 m pond`);
    const why = (x, z, r = 8, extra = {}) => waterProblem({ id: 'new', x, z, r }, { ...rules, ...extra });
    assert.match(why(0, 0), /plaza/);
    for (const h of HABITATS) if (h.id !== 'meadow' && h.id !== 'shore') assert.match(why(h.x, h.z), /Too close/, h.id);
    const { LIFT } = world;
    assert.match(why((LIFT.base.x + LIFT.top.x) / 2, (LIFT.base.z + LIFT.top.z) / 2), /ski lift/);
    assert.match(why(285, 0), /edge/);
    const [spot] = spots(8, 1);
    assert.equal(why(spot.x, spot.z), null);
    assert.match(why(spot.x, spot.z, 8, { waters: [{ id: 'w1', x: spot.x + 18, z: spot.z, r: 8 }] }), /other water/);
    assert.equal(why(spot.x, spot.z, 8, { waters: [{ id: 'new', x: spot.x + 18, z: spot.z, r: 8 }] }), null, 'moving it a little: not in its own way');
    assert.match(why(spot.x, spot.z, 8, { lines: [{ points: [[spot.x + 9, spot.z]] }] }), /path/);
    assert.match(why(spot.x, spot.z, 8, { ground: (x) => x }), /steep/);
  });

  test('the lake can be made bigger or smaller where it is', () => {
    const w = createWaters(kit);
    const fits = (r) => waterProblem({ id: 'lake', x: LAKE.x, z: LAKE.z, r }, { ...rules, ground: (x, z) => w.ground(x, z, true) });
    assert.equal(fits(8), null);
    assert.equal(fits(12), null);
    assert.match(fits(25), /Too close/);
  });
});

describe('the ground holds the water', () => {
  for (const [segments, on] of [[180, 'phones'], [340, 'computers']]) {
    test(`under water inside, above it all round, back as it was when it goes (${on})`, () => {
      const waters = createWaters(kit);
      const g = drawn(segments, waters);
      const list = [...spots(5, 3), ...spots(14, 2)].filter((a, i, all) => all.slice(0, i).every((b) => Math.hypot(a.x - b.x, a.z - b.z) > a.r + b.r + WATER.bank)).map((s, i) => ({ id: `w${i + 1}`, ...s }));
      assert.ok(list.length >= 3);
      g.shape.setLand(landField(), waters.set(list));
      const cell = TERRAIN_SIZE / segments;
      for (const w of waters.list) {
        assert.ok(g.at(w.x, w.z) < w.level - MOVE.swimDepth * 0.5, `pond ${w.r} m at ${w.x}, ${w.z}: ${(w.level - g.at(w.x, w.z)).toFixed(2)} m deep`);
        for (let a = 0; a < 6.28; a += 0.1) {
          const d = w.r + 4;
          assert.ok(g.at(w.x + Math.cos(a) * d, w.z + Math.sin(a) * d) > w.level, `the water shows past its bank at ${w.x}, ${w.z}`);
          const steep = Math.abs(g.at(w.x + Math.cos(a) * (w.r + 1), w.z + Math.sin(a) * (w.r + 1)) - g.at(w.x + Math.cos(a) * (w.r - 1), w.z + Math.sin(a) * (w.r - 1))) / 2;
          assert.ok(steep < MOVE.maxClimb, 'you can walk out');
        }
        assert.ok(cell > 0);
      }
      const boxes = waters.set([]);
      assert.equal(boxes.length, list.length);
      g.shape.setLand(landField(), boxes);
      g.pos.array.forEach((v, i) => assert.ok(Math.abs(v - g.start[i]) < 1e-4));
    });
  }

  test('the lake moved: its old place is filled in and can be shaped; the new one is a lake; put back, as before', () => {
    const waters = createWaters(kit);
    const g = drawn(340, waters);
    const [spot] = spots(12, 1);
    assert.equal(waters.lake.moved, false);
    g.shape.setLand(landField(), waters.set([{ id: 'lake', ...spot }]));
    assert.ok(waters.lake.moved && waters.lake.shore === 12);
    assert.ok(g.at(LAKE.x, LAKE.z) > LAKE.level, 'the old hollow is filled in');
    assert.ok(Math.abs(g.at(LAKE.x, LAKE.z) - g.at(LAKE.x + 15, LAKE.z)) < 1.5, 'level with the meadow round it');
    assert.ok(g.at(spot.x, spot.z) < waters.lake.level - 1.5);
    assert.equal(landKeep(LAKE.x, LAKE.z), 0);
    assert.ok(landKeep(LAKE.x, LAKE.z, false) > 0.9, 'free to shape');
    g.shape.setLand(landField(), waters.set([]));
    assert.equal(waters.lake.moved, false);
    g.pos.array.forEach((v, i) => assert.ok(Math.abs(v - g.start[i]) < 1e-4));
    assert.ok(inLakeWater(LAKE.x, LAKE.z));
  });

  test('water finds its own level: the bank dug lower, it drops; and only then is all of it drawn again', () => {
    const waters = createWaters(kit);
    const [spot] = spots(8, 1);
    waters.set([{ id: 'w1', ...spot }]);
    const before = waters.list[0].level;
    const field = landField();
    brush(field, { kind: 'lower', x: spot.x + 10, z: spot.z, radius: 6, amount: 1.5, baseAt: terrainHeight });
    const box = { minX: spot.x + 4, maxX: spot.x + 16, minZ: spot.z - 6, maxZ: spot.z + 6 };
    const boxes = waters.setLand(field, [box]);
    assert.ok(waters.list[0].level < before - 0.4, `${before} → ${waters.list[0].level}`);
    assert.equal(boxes.length, 2);
    const away = { minX: -200, maxX: -190, minZ: -200, maxZ: -190 };
    assert.deepEqual(waters.setLand(field, [away]), [away]);
  });

  test('the bowl: no step at the water’s edge or the end of the bank', () => {
    const w = { r: 10, level: 2 };
    for (const h of [2.4, 4, 5.9]) {
      let last = bowl(w, 0, h);
      for (let d = 0.1; d < 20; d += 0.1) { const y = bowl(w, d, h); assert.ok(Math.abs(y - last) < 0.12, `${h}: at ${d}`); last = y; }
      assert.equal(last, h);
    }
    assert.equal(bowl(w, 0, -9), -9, 'a deeper hole stays');
  });
});

describe('what lives round the water', () => {
  test('pieces make way for it, the owner’s too, and are back when it goes', () => {
    const base = { trees: [{ model: 'Pine_1', x: 60, y: 0, z: 60, scale: 1, turn: 0 }, { model: 'Pine_1', x: 90, y: 0, z: 60, scale: 1, turn: 0 }], plants: [], rocks: [], stones: [] };
    const doc = { ...emptyMap(), added: [{ id: 'a1', model: 'Pine_2', x: 61, z: 60, scale: 1, turn: 0 }] };
    const at = { groundAt: () => 0, roles };
    const { plan } = applyEdits(base, doc, { ...at, makesWay: (kind, p) => Math.hypot(p.x - 60, p.z - 60) < 8 });
    assert.deepEqual(plan.trees.map((t) => t.x), [90]);
    assert.equal(applyEdits(base, doc, at).plan.trees.length, 3);
  });

  test('the shore goes with the lake: palms, boat, pier and sign, and a path to the sign', () => {
    const lake = { x: 27, z: -21, shore: 10.5 };
    const plan = planHabitats({ inWater: () => false, lake });
    const shore = plan.filter((p) => p.habitat === 'shore');
    const rest = JSON.stringify(plan.filter((p) => p.habitat !== 'shore'));
    const gaps = shore.map((p) => Math.hypot(p.x - lake.x, p.z - lake.z) - lake.shore);
    const now = { x: -90, z: 70, shore: 16 };
    moveShore(plan, now);
    shore.forEach((p, i) => assert.ok(Math.abs(Math.hypot(p.x - now.x, p.z - now.z) - now.shore - gaps[i]) < 1e-9, `${p.kind} is as far from the water as before`));
    assert.equal(JSON.stringify(plan.filter((p) => p.habitat !== 'shore')), rest);
    const sign = shore.find((p) => p.kind === 'sign');
    assert.ok(Math.hypot(sign.x, sign.z) < Math.hypot(now.x, now.z), 'the sign faces the plaza');
    const [ex, ez] = shoreLine(now).points.at(-1);
    assert.ok(Math.hypot(ex - sign.x, ez - sign.z) < 2);
    moveShore(plan, lake);
    assert.deepEqual(plan, planHabitats({ inWater: () => false, lake }));
  });

  test('Pokémon settle where they can be: swimmers in the new lake, the others on dry land', () => {
    const from = { x: 27, z: -21, shore: 10 };
    const to = { x: 90, z: 60, shore: 14 };
    const pond = { x: 0, z: 34, r: 6 };
    const wet = (x, z) => Math.hypot(x - to.x, z - to.z) < to.shore || Math.hypot(x - pond.x, z - pond.z) < pond.r;
    const blocked = (x, z, mode) => (mode === 'swim' ? !wet(x, z) : wet(x, z));
    const c = (id, x, z, mode) => ({ habitat: { id }, x, z, home: { x, z }, plan: { mode, radius: 0.5, heightM: 1, walkSpeed: 1, runSpeed: 3 }, state: 'wander', target: { x: 0, z: 0 }, timer: 5, alt: 0, hop: 0, facing: 0 });
    const fish = c('shore', 27, -15, 'swim');
    const crab = c('shore', 27, -8, 'walk');
    const mouse = c('plain', 1, 34, 'walk');
    const far = c('woods', -34, -8, 'walk');
    settleCreatures([fish, crab, mouse, far], from, to, blocked);
    assert.ok(wet(fish.x, fish.z) && wet(fish.home.x, fish.home.z) && fish.state === 'idle');
    assert.ok(Math.abs(Math.hypot(crab.x - to.x, crab.z - to.z) - to.shore - 3) < 1e-9);
    assert.ok(!wet(mouse.x, mouse.z) && Math.hypot(mouse.x - 1, mouse.z - 34) < 8);
    assert.deepEqual([far.x, far.z, far.state], [-34, -8, 'wander'], 'nothing changed for it');
    assert.deepEqual(freeSpot(3, 4, () => false), { x: 3, z: 4 });
    stepCreature(fish, 0.1, { x: 0, z: 0 }, () => 0.5, { heightAt: () => -3, waterAt: () => 7, blocked });
    assert.ok(fish.y > 6 && fish.y < 7, 'it floats at the level of its own water');
  });
});
