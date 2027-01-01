// Map editing for a client that leaves the rules to the server (public/js/sanctuary/mapDesk.js), and the thread it
// runs on (server/mapWorker.js).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createMapWorker } from '../server/mapWorker.js';
import { natureRoles, natureTriangles } from '../server/maps.js';
import { createMapDesk, editArena, MAX_DABS } from '../public/js/sanctuary/mapDesk.js';
import { emptyMap, MAP_LIMITS } from '../public/js/sanctuary/mapEdits.js';
import { sanctuaryWorld } from '../public/js/sanctuary/worldPlan.js';

const kit = { roles: natureRoles(), triangles: Object.fromEntries(natureTriangles()) };
const desk = createMapDesk(kit);

/** What a client does with the changes: { world, heights } → the next. */
function follow({ world, heights }, { ground, nature, waters, paths, props }) {
  const next = { ...world, nature: {}, waters: waters ?? world.waters, paths: paths ?? world.paths, props: props ?? world.props };
  const land = heights.slice();
  if (ground) for (let j = 0; j < ground.depth; j++) land.set(ground.heights.subarray(j * ground.width, (j + 1) * ground.width), (ground.j + j) * world.ground.points + ground.i);
  const place = (p) => `${p.model}|${p.x}|${p.z}`;
  for (const kind of Object.keys(world.nature)) {
    const gone = new Set(nature.gone[kind].map(place));
    next.nature[kind] = [...world.nature[kind].filter((p) => !gone.has(place(p))), ...nature.came[kind]];
  }
  return { world: next, heights: land };
}
const inOrder = (nature) => Object.fromEntries(Object.entries(nature).map(([k, list]) => [k, list.map((p) => JSON.stringify(p)).sort()]));

describe('the map desk', () => {
  test('edit after edit, a client that follows the changes shows the world the server would build, and the way back too', () => {
    let doc = emptyMap();
    const first = desk.world(doc);
    let shown = first;
    const tree = first.world.nature.trees.find((t) => Math.hypot(t.x, t.z) < 200);
    const steps = [
      { kind: 'place', model: 'Pine_1', x: 30, z: -45, scale: 1, turn: 0 },
      { kind: 'change', piece: { id: 'a1' }, scale: 2, turn: 1 },
      { kind: 'change', piece: { model: tree.model, x: tree.x, z: tree.z }, turn: 2 },
      { kind: 'brush', brush: 'raise', radius: 12, strength: 6, dabs: Array.from({ length: 30 }, (_, i) => [60 + i / 3, -60, 1 / 30]) },
      { kind: 'path', points: [[20, 70], [40, 80], [60, 78]] },
      { kind: 'water', id: 'new', x: 100, z: 30, radius: 8 },
      { kind: 'water', id: 'lake', x: -60, z: 60, radius: 12 },
      { kind: 'remove', piece: { id: 'a1' } },
    ];
    const past = [doc];
    for (const edit of steps) {
      const { doc: next, problem } = desk.edit(doc, edit);
      assert.equal(problem, undefined, `${edit.kind}: ${problem}`);
      shown = follow(shown, desk.changes(doc, next));
      doc = next;
      past.push(doc);
    }
    const whole = sanctuaryWorld(doc, kit.roles);
    assert.deepEqual(shown.heights, whole.heights);
    assert.deepEqual(inOrder(shown.world.nature), inOrder(whole.world.nature));
    for (const part of ['waters', 'paths', 'props']) assert.deepEqual(shown.world[part], whole.world[part], part);
    assert.deepEqual(desk.lists(doc).waters.map((w) => [w.id, w.moved]), [['lake', true], ['w1', false]]);
    const shore = desk.changes(emptyMap(), doc).habitats.find((h) => h.id === 'shore');
    assert.deepEqual([shore.x, shore.z], [-60, 60], 'the shore goes with the lake');
    for (let i = past.length - 1; i > 0; i--) shown = follow(shown, desk.changes(past[i], past[i - 1]));
    assert.deepEqual(shown.heights, first.heights);
    assert.deepEqual(inOrder(shown.world.nature), inOrder(first.world.nature));
  });

  test('says why something can’t be, and what it can’t read', () => {
    const doc = emptyMap();
    const why = (edit, of = doc) => desk.edit(of, edit).problem;
    const pine = { kind: 'place', model: 'Pine_1', x: 30, z: -45, scale: 1, turn: 0 };
    assert.equal(why({ ...pine, z: 400 }), 'Outside the map');
    assert.match(why({ ...pine, x: 27, z: -21 }), /water/);
    for (const bad of [{ model: 'Grass_Common_Short' }, { model: 'constructor' }, { x: '30' }, { z: NaN }, { scale: MAP_LIMITS.scaleMax + 1 }, { turn: null }]) assert.match(why({ ...pine, ...bad }), /can’t be read/, JSON.stringify(bad));
    for (const bad of [undefined, {}, { kind: 'toString' }, { kind: 'rename', name: 'x' }]) assert.match(why(bad), /can’t be read/);
    for (const kind of ['change', 'remove']) for (const piece of [undefined, {}, { id: 'a9' }]) assert.equal(why({ kind, piece }), 'That piece is no longer there');
    const dab = { kind: 'brush', brush: 'raise', radius: 10, strength: 5, dabs: [[80, -60, 0.1]] };
    assert.match(why({ ...dab, dabs: [[0, 0, 0.1]] }), /fixed here/);
    for (const bad of [{ brush: 'dig' }, { radius: 99 }, { strength: 0 }, { dabs: [] }, { dabs: [[1, 2]] }, { dabs: [[1, 2, Infinity]] }, { dabs: Array(MAX_DABS + 1).fill([80, -60, 0]) }]) assert.match(why({ ...dab, ...bad }), /can’t be read/);
    assert.match(why({ kind: 'path', points: [[20, 70]] }), /two spots/);
    assert.match(why({ kind: 'path', points: [[10, -21], [40, -21]] }), /water/);
    assert.equal(why({ kind: 'water', id: 'w7', x: 100, z: 30, radius: 8 }), 'That pond is no longer there');
    assert.match(why({ kind: 'water', id: 'lake', x: 0, z: 0, radius: 12 }), /plaza/);
  });

  test('a brush stroke sent in parts is the stroke sent whole', () => {
    const dabs = Array.from({ length: 40 }, (_, i) => [90 + i / 2, -60 - i / 4, 1 / 60]);
    const stroke = { kind: 'brush', brush: 'flatten', radius: 9, strength: 8 };
    const whole = desk.edit(emptyMap(), { ...stroke, dabs });
    const begun = desk.edit(emptyMap(), { ...stroke, dabs: dabs.slice(0, 15) });
    const done = desk.edit(begun.doc, { ...stroke, dabs: dabs.slice(15), target: begun.target });
    const worst = Math.max(...Object.entries(whole.doc.land).flatMap(([k, cm]) => cm.map((v, i) => Math.abs(v - (done.doc.land[k]?.[i] ?? 0)))));
    assert.ok(Object.keys(whole.doc.land).length > 0);
    assert.ok(worst <= 1, `at most a centimetre of rounding, not ${worst}`);
  });

  test('an arena: its own rules', () => {
    let doc = { id: null, name: 'New', base: 'night', version: 0, removed: [], added: [] };
    const go = (edit) => editArena(doc, edit, kit);
    assert.match(go({ kind: 'place', model: 'Pine_1', x: 0, z: 0, scale: 1, turn: 0 }).problem, /battle line/);
    assert.match(go({ kind: 'place', model: 'Pine_1', x: 30, z: 0, scale: 1, turn: 0 }).problem, /Outside the arena/);
    doc = go({ kind: 'place', model: 'Pine_1', x: 9, z: 9, scale: 1, turn: 0 }).doc;
    assert.match(go({ kind: 'place', model: 'Pine_1', x: 9.1, z: 9, scale: 1, turn: 0 }).problem, /Too close/);
    doc = go({ kind: 'change', piece: { id: 'a1' }, x: 9.25 }).doc;
    assert.deepEqual([doc.added.length, doc.added[0].x], [1, 9.25]);
    assert.equal(go({ kind: 'rename', name: '  Rock   Garden ' }).doc.name, 'Rock Garden');
    assert.match(go({ kind: 'rename', name: ' ' }).problem, /name/);
    assert.match(go({ kind: 'brush' }).problem, /can’t be read/);
    assert.deepEqual(go({ kind: 'remove', piece: { id: 'a1' } }).doc.added, []);
  });
});

test('the map’s thread: several questions at once, let go when idle, started again', async () => {
  const worker = createMapWorker(kit, { idleMs: 20 });
  try {
    const [world, answer, no] = await Promise.all([
      worker.world(emptyMap()),
      worker.edit({ map: emptyMap(), edit: { kind: 'water', id: 'new', x: 100, z: 30, radius: 8 } }),
      worker.edit({ map: emptyMap(), edit: { kind: 'nothing' } }),
    ]);
    assert.equal(world.bytes.length, world.world.ground.points ** 2 * 4);
    assert.equal(answer.map.ponds.length, 1);
    assert.equal(answer.changes.ground.heights.length, answer.changes.ground.width * answer.changes.ground.depth * 4);
    assert.ok(no.problem);
    await assert.rejects(worker.world(null), 'a question it can’t answer fails alone');
    await new Promise((r) => setTimeout(r, 120));
    assert.equal((await worker.world(emptyMap())).sha256, world.sha256);
  } finally { worker.close(); }
});
