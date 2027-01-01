// The owner's map edits (public/js/sanctuary/mapEdits.js) on top of the generated nature, and the nature
// drawing an edited plan (nature.js replacePlan).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import * as THREE from 'three';
import {
  addItem, applyEdits, blockKey, blockLimit, blockLoad, BUDGET_FACTOR, changeCount, createHistory, deleteItem, emptyMap,
  groundHit, itemAt, kindOf, MATCH, pickAlongRay, placeable, updateItem,
} from '../public/js/sanctuary/mapEdits.js';
import { buildNature } from '../public/js/sanctuary/nature.js';
import { planNature } from '../public/js/sanctuary/natureLayout.js';
import { pieceName, PALETTE } from '../public/js/sanctuary/mapEdits.js';
import { terrainHeight } from '../public/js/sanctuary/terrain.js';

const manifest = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url)));
const { roles, triangles } = manifest;
const groundAt = terrainHeight;
const base = planNature({ heightAt: groundAt });
const opts = { groundAt, roles };

describe('map edits', () => {
  test('placeable pieces: trees, plants, rocks and stones, but not the grass and flower clumps', () => {
    const models = placeable(roles);
    assert.equal(kindOf('Pine_1', models), 'trees');
    assert.equal(kindOf('CommonTree_2_Autumn', models), 'trees');
    assert.equal(kindOf('Bush_Common', models), 'plants');
    assert.equal(kindOf('Rock_Medium_2', models), 'rocks');
    assert.equal(kindOf('RockPath_Round_Wide', models), 'stones');
    assert.equal(kindOf('Grass_Common_Tall', models), null);
    assert.equal(kindOf('Flower_3_Group', models), null);
    // Every palette role is placeable, and every placeable model has a friendly name.
    for (const [, rs] of PALETTE) for (const r of rs) assert.ok(roles[r]?.length, r);
    for (const m of models.keys()) assert.doesNotMatch(pieceName(m), /_/, m);
  });

  test('no edits: the generated plan, unchanged and not copied over', () => {
    const { plan, skipped } = applyEdits(base, emptyMap(), opts);
    assert.equal(skipped, 0);
    for (const k of ['trees', 'plants', 'rocks', 'stones']) assert.equal(plan[k].length, base[k].length);
    assert.equal(plan.trees[0], base.trees[0], 'the same pieces');
  });

  test('a removal takes the generated piece of that model within 0.6 m; a stale one is only counted', () => {
    const tree = base.trees[10];
    const rock = base.rocks[3];
    const doc = { ...emptyMap(), removed: [
      { model: tree.model, x: tree.x + 0.3, z: tree.z - 0.2 },
      { model: rock.model, x: rock.x, z: rock.z },
      { model: tree.model, x: tree.x + 50, z: tree.z }, // (nothing there any more)
      { model: 'Pine_1', x: tree.x, z: tree.z }, // (a different model at the spot: not this tree)
    ] };
    const { plan, skipped } = applyEdits(base, doc, opts);
    assert.ok(!plan.trees.includes(tree));
    assert.ok(!plan.rocks.includes(rock));
    assert.equal(plan.trees.length, base.trees.length - 1);
    assert.equal(plan.rocks.length, base.rocks.length - 1);
    assert.equal(skipped, base.trees.some((t) => t.model === 'Pine_1' && Math.hypot(t.x - tree.x, t.z - tree.z) <= MATCH) ? 1 : 2);
    assert.equal(base.trees.length, applyEdits(base, emptyMap(), opts).plan.trees.length, 'the generated plan is untouched');
  });

  test('added pieces stand on the ground in their own list, with their id', () => {
    let { doc } = addItem(emptyMap(), { model: 'Pine_2', x: 40.123456, z: -12, scale: 1.5, turn: 7 });
    ({ doc } = addItem(doc, { model: 'Rock_Medium_1', x: 41, z: -13, scale: 9 }));
    ({ doc } = addItem(doc, { model: 'Mushroom_Common', x: 42, z: -14 }));
    assert.deepEqual(doc.added.map((a) => a.id), ['a1', 'a2', 'a3']);
    assert.equal(doc.added[0].x, 40.12, 'rounded to centimetres');
    assert.ok(doc.added[0].turn < Math.PI * 2, 'turn kept within a circle');
    assert.equal(doc.added[1].scale, 4, 'size capped');
    const { plan } = applyEdits(base, doc, opts);
    const pine = plan.trees.find((t) => t.id === 'a1');
    assert.ok(Math.abs(pine.y - (groundAt(pine.x, pine.z) - 0.2)) < 1e-9, 'trunk sunk in like the generated trees');
    assert.ok(plan.rocks.some((r) => r.id === 'a2'));
    const mush = plan.plants.find((p) => p.id === 'a3');
    assert.equal(mush.y, groundAt(42, -14), 'mushrooms sit right on the ground');
  });

  test('changing a generated piece removes it and adds the changed copy; the owner’s own change in place', () => {
    const tree = base.trees[5];
    const moved = updateItem(emptyMap(), tree, { x: tree.x + 3, z: tree.z });
    assert.equal(moved.doc.removed.length, 1);
    assert.equal(moved.doc.added.length, 1);
    assert.equal(moved.id, 'a1');
    const { plan } = applyEdits(base, moved.doc, opts);
    assert.ok(!plan.trees.includes(tree));
    const copy = plan.trees.find((t) => t.id === 'a1');
    assert.equal(copy.model, tree.model);
    assert.ok(Math.abs(copy.x - (tree.x + 3)) < 0.01);
    // Turn the copy: changed in place, no new piece.
    const turned = updateItem(moved.doc, copy, { turn: 1 });
    assert.equal(turned.id, 'a1');
    assert.equal(turned.doc.added.length, 1);
    assert.equal(turned.doc.added[0].turn, 1);
    // Delete it: the owner's piece goes; a generated piece is removed.
    assert.equal(deleteItem(turned.doc, copy).added.length, 0);
    assert.equal(deleteItem(emptyMap(), base.rocks[0]).removed.length, 1);
    assert.equal(changeCount(turned.doc), 2);
  });

  test('undo and redo over documents; saved tracks what the server has', () => {
    const h = createHistory(emptyMap(), 3);
    assert.equal(h.dirty, false);
    const a = addItem(h.current, { model: 'Pine_1', x: 1, z: 1 }).doc;
    h.do(a);
    const b = addItem(h.current, { model: 'Pine_1', x: 2, z: 2 }).doc;
    h.do(b);
    assert.equal(h.dirty, true);
    assert.equal(h.undo(), a);
    assert.equal(h.redo(), b);
    h.markSaved();
    assert.equal(h.dirty, false);
    assert.equal(h.undo(), a, 'undo still works after a save');
    assert.equal(h.dirty, true);
    h.redo();
    h.do(addItem(h.current, { model: 'Pine_1', x: 3, z: 3 }).doc);
    assert.equal(h.canRedo, false, 'a new change clears redo');
    for (let i = 0; i < 5; i++) h.do(addItem(h.current, { model: 'Pine_1', x: 4 + i, z: 3 }).doc);
    let n = 0;
    while (h.canUndo) { h.undo(); n++; }
    assert.equal(n, 3, 'capped');
  });

  test('picking: the trunk nearest a click; a ray from the camera to the ground and to a piece', () => {
    const tree = base.trees[20];
    assert.equal(itemAt(base, tree.x + 0.2, tree.z).item, tree);
    assert.equal(itemAt({ trees: [], plants: [], rocks: [], stones: [] }, 0, 0), null);
    // A camera 30 m up looking at a spot.
    const spot = { x: 60, z: 40 };
    const o = { x: 60, y: groundAt(60, 70) + 30, z: 70 };
    const d = { x: spot.x - o.x, y: groundAt(spot.x, spot.z) - o.y, z: spot.z - o.z };
    const hit = groundHit(o, d, groundAt);
    assert.ok(Math.hypot(hit.x - spot.x, hit.z - spot.z) < 0.1, `${hit.x},${hit.z}`);
    assert.equal(groundHit(o, { x: 0, y: 1, z: 0 }, groundAt), null, 'looking at the sky');
    // A ray at a piece's trunk picks it (the nearest along the ray when several line up).
    const lone = { trees: [{ model: 'Pine_1', x: 5, y: 0, z: 0, scale: 1, turn: 0 }, { model: 'Pine_1', x: 15, y: 0, z: 0, scale: 1, turn: 0 }], plants: [], rocks: [], stones: [] };
    assert.equal(pickAlongRay(lone, { x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }).item, lone.trees[0]);
    assert.equal(pickAlongRay(lone, { x: 0, y: 1.5, z: 3 }, { x: 1, y: 0, z: 0 }), null, 'passing beside them');
  });

  test('the block budget: triangles per 64 m block, the limit 1.3× the busiest generated block', () => {
    const load = blockLoad(base, triangles);
    const limit = blockLimit(base, triangles);
    const most = Math.max(...load.values());
    assert.equal(limit, Math.round(most * BUDGET_FACTOR));
    const t = base.trees[0];
    const sum = [...base.trees, ...base.plants, ...base.rocks, ...base.stones].filter((it) => blockKey(it.x, it.z) === blockKey(t.x, t.z)).reduce((n, it) => n + triangles[it.model], 0);
    assert.equal(load.get(blockKey(t.x, t.z)), sum);
    // A block filled with twisted trees goes over the limit.
    let doc = emptyMap();
    for (let i = 0; doc.added.length < 400; i++) doc = addItem(doc, { model: 'TwistedTree_1', x: 100 + (i % 20), z: 100 + Math.floor(i / 20) }).doc;
    assert.ok(blockLoad(applyEdits(base, doc, opts).plan, triangles).get(blockKey(105, 105)) > limit);
  });
});

describe('the nature draws an edited plan', () => {
  const farInfo = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/far/far.json', import.meta.url)));
  const assets = {
    gltf: async () => {
      const scene = new THREE.Group();
      for (const name of Object.keys(triangles)) {
        const holder = new THREE.Group();
        holder.name = name;
        holder.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: 'Bark' })));
        scene.add(holder);
      }
      return { scene };
    },
    far: async () => farInfo,
    texture: async () => new THREE.Texture(),
  };

  test('replacePlan: collisions, drawn pieces and the habitats’ trees follow the edits', async () => {
    const plan = planNature({ heightAt: groundAt });
    const nature = buildNature(plan, { heightAt: groundAt, assets });
    assert.equal(await nature.ready, true);
    nature.setLevel('high');
    nature.addTrees([{ model: 'Pine_1', x: 2, y: 0, z: 30, scale: 1, turn: 0 }]); // (a habitat's tree: drawn, not solid)
    const tree = plan.trees.find((t) => Math.hypot(t.x, t.z) > 40);
    assert.equal(nature.solid(tree.x, tree.z), true);
    // Move that tree 5 m and add a rock where there was nothing.
    const spot = { x: 90, z: -150 };
    let doc = updateItem(emptyMap(), tree, { x: tree.x + 5, z: tree.z }).doc;
    doc = addItem(doc, { model: 'Rock_Medium_1', x: spot.x, z: spot.z, scale: 1.5 }).doc;
    const edited = applyEdits(plan, doc, opts).plan;
    nature.replacePlan(edited);
    assert.equal(nature.solid(tree.x, tree.z), false, 'nothing to walk round where it stood');
    assert.equal(nature.solid(tree.x + 5, tree.z), true);
    assert.equal(nature.solid(spot.x, spot.z), true, 'the new rock');
    assert.equal(nature.solid(2, 30), false, 'the habitat tree keeps its own collision');
    // Drawn: the near sets round the new rock hold it (one more instance of its model in view).
    const camera = new THREE.PerspectiveCamera();
    const settle = () => { for (let f = 0; f < 400; f++) nature.update(camera, f / 60, spot); }; // (the grass round the spot all in)
    settle();
    const instances = () => { let n = 0; nature.group.traverse((o) => { if (o.isInstancedMesh && o.visible) n += o.count; }); return n; };
    const withRock = instances();
    nature.replacePlan(applyEdits(plan, emptyMap(), opts).plan);
    settle();
    assert.equal(instances(), withRock - 1, 'the edits undone: the rock no longer drawn');
    // A piece's model as a small group (the editor's preview), see-through when asked.
    const ghost = nature.modelGroup('Pine_2', { ghost: true });
    assert.ok(ghost.group.children.length > 0);
    assert.ok(ghost.materials.every((m) => m.transparent && m.opacity < 1));
    // Picked again: the same materials, still alive (new ones mean new shaders, and a stall, at every pick).
    let thrownAway = 0;
    for (const m of ghost.materials) { m.addEventListener('dispose', () => thrownAway++); m.emissive?.setHex(0xcc0000); }
    ghost.dispose();
    const again = nature.modelGroup('Pine_2', { ghost: true });
    assert.deepEqual(again.materials.map((m) => m.uuid), ghost.materials.map((m) => m.uuid));
    assert.equal(thrownAway, 0);
    assert.ok(again.materials.every((m) => !m.emissive || m.emissive.getHex() === 0), 'without the last preview’s red');
    again.dispose();
    assert.equal(nature.modelGroup('NoSuchModel'), null);
    nature.dispose();
    assert.equal(thrownAway, ghost.materials.length, 'freed with the nature');
  });
});
