// The Sanctuary map's saved edits (server/maps.js): everyone reads them, only the owner saves, a stale
// save is refused, and earlier saves are kept to go back to.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { createApp } from '../server/app.js';
import { KEEP_VERSIONS, mapsRouter, natureModels, natureTriangles, validArena, validSanctuaryMap } from '../server/maps.js';
import { WATER } from '../public/js/sanctuary/waterEdits.js';
import { LAND } from '../public/js/sanctuary/landEdits.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

const models = natureModels();
const pine = (id, x = 10) => ({ id, model: 'Pine_1', x, z: 5, scale: 1.2, turn: 0.5 });

describe('map edits: checking a saved map', () => {
  test('known models, inside the map, sizes in range, unique ids, not too many', () => {
    assert.ok(models.has('Pine_1') && models.has('Rock_Medium_1') && !models.has('Grass_Common_Tall'));
    const ok = validSanctuaryMap({ removed: [{ model: 'Rock_Medium_1', x: 1, z: 2, extra: 'dropped' }], added: [pine('a1')] }, models);
    assert.deepEqual(ok.removed, [{ model: 'Rock_Medium_1', x: 1, z: 2 }]);
    const bad = (body, re) => assert.throws(() => validSanctuaryMap(body, models), (err) => err.status === 400 && re.test(err.message));
    bad({}, /missing/);
    bad({ removed: [], added: [{ ...pine('a1'), model: 'Grass_Common_Tall' }] }, /Unknown piece/);
    bad({ removed: [], added: [{ ...pine('a1'), model: '../../etc' }] }, /Unknown piece/);
    bad({ removed: [], added: [pine('a1', 400)] }, /outside/);
    bad({ removed: [], added: [{ ...pine('a1'), scale: 10 }] }, /size/);
    bad({ removed: [], added: [{ ...pine('a1'), turn: 'x' }] }, /size or turn/);
    bad({ removed: [], added: [pine('a1'), pine('a1')] }, /bad id/);
    bad({ removed: [{ model: 'Rock_Medium_1', x: NaN, z: 0 }], added: [] }, /removed/);
    bad({ removed: [], added: Array.from({ length: 2001 }, (_, i) => pine(`a${i + 1}`)) }, /Too many/);
  });
});

describe('map edits: checking the ground and the paths', () => {
  const chunk = (v = 0) => Array.from({ length: LAND.chunk ** 2 }, () => v);
  const map = (extra) => ({ removed: [], added: [], ...extra });
  test('an older save without them is fine: none', () => {
    const ok = validSanctuaryMap(map(), models);
    assert.deepEqual(ok.land, {});
    assert.deepEqual(ok.paths, []);
    assert.equal(ok.lake, null);
    assert.deepEqual(ok.ponds, []);
  });
  test('the lake and the ponds: a size in range, inside the map, not too many', () => {
    const ok = validSanctuaryMap(map({ lake: { x: 60, z: -60, r: 14, extra: 1 }, ponds: [{ id: 'w1', x: 90, z: 40, r: 8 }] }), models);
    assert.deepEqual(ok.lake, { x: 60, z: -60, r: 14 });
    assert.deepEqual(ok.ponds, [{ id: 'w1', x: 90, z: 40, r: 8 }]);
    const bad = (extra, why) => assert.throws(() => validSanctuaryMap(map(extra), models), (e) => e.status === 400 && why.test(e.message));
    bad({ lake: { x: 0, z: 0, r: 400 } }, /across/);
    bad({ lake: { x: 0, z: 0, r: '9' } }, /across/);
    bad({ lake: { x: 400, z: 0, r: 12 } }, /outside/);
    bad({ ponds: {} }, /readable/);
    bad({ ponds: [{ id: 'w1', x: 1, z: 1, r: 1 }] }, /across/);
    bad({ ponds: [{ id: 'p1', x: 1, z: 1, r: 8 }] }, /bad id/);
    bad({ ponds: [{ id: 'w1', x: 1, z: 1, r: 8 }, { id: 'w1', x: 60, z: 1, r: 8 }] }, /bad id/);
    bad({ ponds: Array.from({ length: WATER.ponds + 1 }, (_, i) => ({ id: `w${i + 1}`, x: 1, z: 1, r: 8 })) }, /Too many ponds/);
  });

  test('whole centimetres in range, chunks on the map; paths inside the map with 2 points or more', () => {
    const ok = validSanctuaryMap(map({ land: { '-2,3': chunk(150) }, paths: [{ id: 'p1', points: [[60, 60], [80, 70]], extra: 1 }] }), models);
    assert.equal(ok.land['-2,3'][0], 150);
    assert.deepEqual(ok.paths, [{ id: 'p1', points: [[60, 60], [80, 70]] }]);
    const bad = (body, re) => assert.throws(() => validSanctuaryMap(map(body), models), (err) => err.status === 400 && re.test(err.message));
    bad({ land: [1] }, /readable/);
    bad({ land: { '99,0': chunk() } }, /outside/);
    bad({ land: { '../x': chunk() } }, /outside/);
    bad({ land: { __proto__x: chunk() } }, /outside/);
    bad({ land: { '1,1': [1, 2] } }, /raised/);
    bad({ land: { '1,1': chunk(LAND.up * 100 + 1) } }, /raised/);
    bad({ land: { '1,1': chunk(-LAND.down * 100 - 1) } }, /raised/);
    bad({ land: { '1,1': chunk(0.5) } }, /raised/);
    bad({ land: { '1,1': chunk('5') } }, /raised/);
    bad({ paths: 'x' }, /readable/);
    bad({ paths: [{ id: 'p1', points: [[1, 1]] }] }, /2 to/);
    bad({ paths: [{ id: 'p1', points: [[1, 1], [400, 0]] }] }, /outside/);
    bad({ paths: [{ id: 'x', points: [[1, 1], [2, 2]] }] }, /bad id/);
    bad({ paths: Array.from({ length: LAND.paths + 1 }, (_, i) => ({ id: `p${i + 1}`, points: [[1, 1], [9, 9]] })) }, /Too many paths/);
  });
});

const triangles = natureTriangles();
const tree = (id, x = 4, z = 4, extra = {}) => ({ id, model: 'CommonTree_1', x, z, scale: 1, turn: 0, ...extra });

describe('custom arenas: checking a saved arena', () => {
  test('a name, an editable base, pieces off the battle line, inside the arena, within budget', () => {
    assert.ok(triangles.get('CommonTree_1') > 1000, 'the manifest counts triangles');
    const ok = validArena({ name: '  Rock   Garden ', base: 'meadow', added: [tree('a1'), tree('a2', -4, -4)] }, models, triangles);
    assert.equal(ok.name, 'Rock Garden');
    assert.equal(ok.added.length, 2);
    const bad = (body, re) => assert.throws(() => validArena({ name: 'X', base: 'meadow', added: [], ...body }, models, triangles), (err) => err.status === 400 && re.test(err.message));
    bad({ name: '' }, /name/);
    bad({ name: 'x'.repeat(41) }, /too long/);
    bad({ base: 'reef' }, /start from/);
    bad({ base: 'nowhere' }, /start from/);
    bad({ added: 'x' }, /missing/);
    bad({ added: [tree('a1', 0, 0)] }, /battle line/);
    bad({ added: [tree('a1', -7, 10)] }, /camera/);
    bad({ added: [tree('a1', 30, -30)] }, /Outside/);
    bad({ base: 'floating', added: [tree('a1', 9, 9)] }, /Outside/, 'past the floating deck');
    bad({ added: [tree('a1', 4, 4, { model: 'Grass_Common_Tall' })] }, /Unknown/);
    bad({ added: [tree('a1'), tree('a1', -4, -4)] }, /bad id/);
    bad({ added: Array.from({ length: 301 }, (_, i) => tree(`a${i + 1}`)) }, /Too many/);
    const many = Array.from({ length: 120 }, (_, i) => tree(`a${i + 1}`, 4 + (i % 10), 4 + Math.floor(i / 10)));
    bad({ added: many }, /detail/, '120 big trees are too much for a phone');
  });
});

describe('map edits: the routes', () => {
  let dataDir;
  let server;
  let base;
  let owner = true;
  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-maps-'));
    const app = express();
    app.use(express.json());
    app.use('/api/maps', mapsRouter({ dataDir, isOwner: () => owner, models }));
    app.use((err, _req, res, _next) => res.status(err.status ?? 500).json({ error: err.message }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}/api/maps`;
  });
  after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const call = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  test('read by everyone, saved by the owner only, refused when another window saved first', async () => {
    let r = await call('GET', '/sanctuary');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map.added, []);
    assert.equal(r.body.map.version, 0);
    assert.equal(r.body.canEdit, true);

    owner = false;
    r = await call('GET', '/sanctuary');
    assert.equal(r.body.canEdit, false, 'another profile sees the map but no editor');
    assert.equal((await call('PUT', '/sanctuary', { baseVersion: 0, removed: [], added: [pine('a1')] })).status, 403);
    assert.equal((await call('GET', '/sanctuary/versions')).status, 403);
    owner = true;

    r = await call('PUT', '/sanctuary', { baseVersion: 0, removed: [], added: [pine('a1')] });
    assert.equal(r.status, 200);
    assert.equal(r.body.map.version, 1);
    assert.ok(r.body.map.savedAt);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'maps', 'sanctuary.json'), 'utf8')).added[0].model, 'Pine_1');
    r = await call('PUT', '/sanctuary', { baseVersion: 0, removed: [], added: [] });
    assert.equal(r.status, 409, 'saved from a window with an older map');
    assert.match(r.body.error, /another window/);
    assert.equal((await call('PUT', '/sanctuary', { baseVersion: 1, removed: [], added: [{ ...pine('a1'), model: 'Nope' }] })).status, 400);
  });

  test('the 20 saves before are kept, and going back to one is a new save', async () => {
    let version = (await call('GET', '/sanctuary')).body.map.version;
    for (let i = 0; i < KEEP_VERSIONS + 4; i++) {
      const r = await call('PUT', '/sanctuary', { baseVersion: version, removed: [], added: [pine('a1', i)] });
      assert.equal(r.status, 200);
      version = r.body.map.version;
    }
    const { body } = await call('GET', '/sanctuary/versions');
    assert.equal(body.current, version);
    assert.equal(body.versions.length, KEEP_VERSIONS);
    assert.equal(body.versions[0].version, version - 1, 'newest first');
    assert.equal(body.versions[0].changes, 1);
    assert.equal((await call('POST', '/sanctuary/restore/1')).status, 404, 'too old: no longer kept');
    const back = body.versions[3].version;
    const r = await call('POST', `/sanctuary/restore/${back}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.map.version, version + 1);
    const old = JSON.parse(fs.readFileSync(path.join(dataDir, 'maps', 'history', `sanctuary-${back}.json`), 'utf8'));
    assert.deepEqual(r.body.map.added, old.added);
  });

  test('arenas: made and saved by the owner, listed for everyone, stale saves refused, deleted', async () => {
    let r = await call('GET', '/arenas');
    assert.deepEqual(r.body, { arenas: [], canEdit: true });
    const body = { baseVersion: 0, name: 'Rock Garden', base: 'meadow', added: [tree('a1')] };
    owner = false;
    assert.equal((await call('PUT', '/arenas/rock-garden', body)).status, 403);
    owner = true;
    r = await call('PUT', '/arenas/rock-garden', body);
    assert.equal(r.status, 200);
    assert.equal(r.body.arena.version, 1);
    assert.equal(r.body.arena.id, 'rock-garden');
    assert.ok(fs.existsSync(path.join(dataDir, 'maps', 'arenas', 'rock-garden.json')));
    assert.equal((await call('PUT', '/arenas/rock-garden', body)).status, 409, 'made from another window already');
    assert.equal((await call('PUT', '/arenas/rock-garden', { ...body, baseVersion: 1, added: [tree('a1', 0, 0)] })).status, 400, 'a tree on the battle line');
    r = await call('PUT', '/arenas/rock-garden', { ...body, baseVersion: 1, base: 'beach', added: [] });
    assert.equal(r.body.arena.version, 2);

    owner = false;
    r = await call('GET', '/arenas');
    assert.equal(r.body.canEdit, false);
    assert.deepEqual(r.body.arenas.map((a) => [a.id, a.name, a.base, a.pieces]), [['rock-garden', 'Rock Garden', 'beach', 0]]);
    r = await call('GET', '/arenas/rock-garden');
    assert.equal(r.body.arena.name, 'Rock Garden');
    assert.equal((await call('DELETE', '/arenas/rock-garden')).status, 403);
    owner = true;

    assert.equal((await call('GET', '/arenas/..%2F..%2Fsanctuary')).status, 404, 'not a file outside the arenas folder');
    assert.equal((await call('PUT', '/arenas/Bad_Id', body)).status, 404);
    assert.equal((await call('DELETE', '/arenas/rock-garden')).status, 200);
    assert.equal((await call('GET', '/arenas/rock-garden')).status, 404);
    assert.deepEqual((await call('GET', '/arenas')).body.arenas, []);
  });
});

describe('map edits in the app', () => {
  let mock;
  let dataDir;
  let server;
  before(async () => {
    mock = await startMockSources();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-maps-app-'));
    const app = createApp({ requireLogin: false, dataDir, catalog: mockCatalog(mock) });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    server.on('close', () => app.locals.store.close());
  });
  after(async () => {
    await new Promise((r) => server.close(r));
    await mock.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('the built-in profile is the owner: it may edit and save', async () => {
    const url = `http://127.0.0.1:${server.address().port}/api/maps/sanctuary`;
    assert.equal((await (await fetch(url)).json()).canEdit, true);
    const res = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion: 0, removed: [], added: [pine('a1')] }) });
    assert.equal(res.status, 200);
    const cross = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ baseVersion: 1, removed: [], added: [] }) });
    assert.equal(cross.status, 403, 'not from another website');
  });
});
