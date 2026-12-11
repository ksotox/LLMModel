// The Sanctuary map's saved edits (server/maps.js): everyone reads them, only the owner saves, a stale
// save is refused, and earlier saves are kept to go back to.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { createApp } from '../server/app.js';
import { KEEP_VERSIONS, mapsRouter, natureModels, validSanctuaryMap } from '../server/maps.js';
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
