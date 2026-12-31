// The game's gateway (public/js/game/gateway.js) against the real server: every call the game makes
// reaches a route and comes back in the shape the pages use.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { Models3D } from '../server/models3d.js';
import { gateway } from '../public/js/game/gateway.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

describe('game gateway', () => {
  let mock;
  let server;
  let app;
  let dataDir;
  const realFetch = globalThis.fetch;

  before(async () => {
    mock = await startMockSources();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-gateway-'));
    const models3d = new Models3D({ dataDir, indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles });
    app = createApp({ dataDir, catalog: mockCatalog(mock), models3d, requireLogin: false });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    // (In the page, addresses are relative to the server; Node needs the whole address.)
    globalThis.fetch = (url, init) => realFetch(String(url).startsWith('/') ? base + url : url, init);
    const form = new FormData();
    form.append('cards', JSON.stringify([{ name: 'Pikachu' }, { name: 'Charizard' }]));
    assert.ok((await fetch('/api/cards', { method: 'POST', body: form })).ok);
  });
  after(async () => {
    globalThis.fetch = realFetch;
    server.closeAllConnections?.();
    server.close();
    app.locals.store.close();
    await mock.close?.();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('the roster and one card’s battle data', async () => {
    const cards = await gateway.roster();
    assert.deepEqual(cards.map((c) => c.name).sort(), ['Charizard', 'Pikachu']);
    assert.ok(cards.every((c) => c.species.heightM > 0));
    const entry = await gateway.battleCard(cards[0].id);
    assert.ok(entry.battle.hp > 0 && entry.battle.attacks.length && entry.models);
    await assert.rejects(gateway.battleCard(99999), (err) => err.status === 404);
  });

  test('trainer models: the app’s own, and their files', async () => {
    const trainers = await gateway.trainers();
    assert.ok(trainers.some((t) => t.id === 'builtin-ash'));
    assert.equal((await fetch(gateway.trainerUrl('builtin-ash'))).status, 200);
    await assert.rejects(gateway.addTrainer(new Blob(['not a model'])), /./);
    await assert.rejects(gateway.removeTrainer('builtin-ash'), /./);
  });

  test('the Sanctuary’s map: read, save, earlier saves, go back', async () => {
    const { map, canEdit } = await gateway.sanctuaryMap();
    assert.equal(canEdit, true);
    const manifest = await gateway.natureManifest();
    assert.ok(manifest.roles);
    const piece = { id: 'a1', model: 'Pine_1', x: 40, z: 40, scale: 1, turn: 0 };
    const first = await gateway.saveSanctuaryMap({ baseVersion: map.version, removed: [], added: [piece], land: {}, paths: [] });
    assert.equal(first.map.added.length, 1);
    await gateway.saveSanctuaryMap({ baseVersion: first.map.version, removed: [], added: [], land: {}, paths: [] });
    const { versions } = await gateway.sanctuaryMapVersions();
    assert.ok(versions.some((v) => v.version === first.map.version));
    assert.equal((await gateway.restoreSanctuaryMap(first.map.version)).map.added.length, 1);
  });

  test('custom arenas: make, list, read, delete', async () => {
    const { arena } = await gateway.saveArena('rock-garden', { baseVersion: 0, name: 'Rock Garden', base: 'meadow', added: [] });
    assert.equal(arena.name, 'Rock Garden');
    assert.ok((await gateway.arenas()).arenas.some((a) => a.id === 'rock-garden'));
    assert.equal((await gateway.arena('rock-garden')).arena.base, 'meadow');
    await gateway.deleteArena('rock-garden');
    await assert.rejects(gateway.arena('rock-garden'), (err) => err.status === 404);
  });
});
