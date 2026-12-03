// Profile & settings → Download my collection: a job gets each official card's data, picture and
// 3D model; the browser sends the flattened 3D Pop-out pictures; then one ZIP, a folder per card.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import zlib from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { cardFolder, exportKey, readme, yourCopy } from '../server/collectionExport.js';
import { Models3D } from '../server/models3d.js';
import { writeZip, zipSize } from '../server/zip.js';
import { faceUrl, popoutRecipe, recipeText, wantsModel } from '../public/js/exportPopout.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

/** The files in a ZIP (ZIP64 too), each checked against its CRC, size and central directory record. */
function readZip(buf) {
  let end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50, 'end of central directory');
  let count = buf.readUInt16LE(end + 10);
  let dirStart = buf.readUInt32LE(end + 16);
  if (buf.readUInt32LE(end - 20) === 0x07064b50) { // ZIP64: the real numbers are in its own record
    const rec = Number(buf.readBigUInt64LE(end - 20 + 8));
    assert.equal(buf.readUInt32LE(rec), 0x06064b50, 'ZIP64 end record');
    count = Number(buf.readBigUInt64LE(rec + 32));
    dirStart = Number(buf.readBigUInt64LE(rec + 48));
    end = rec;
  }
  const files = [];
  let at = dirStart;
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50, 'central record');
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    let offset = buf.readUInt32LE(at + 42);
    if (offset === 0xffffffff) {
      assert.equal(buf.readUInt16LE(at + 46 + nameLen), 0x0001, 'ZIP64 extra');
      offset = Number(buf.readBigUInt64LE(at + 46 + nameLen + 4));
    }
    assert.equal(buf.readUInt32LE(offset), 0x04034b50, `${name}: local header where the directory says`);
    assert.equal(buf.toString('utf8', offset + 30, offset + 30 + nameLen), name, `${name}: same name`);
    const data = buf.subarray(offset + 30 + nameLen + buf.readUInt16LE(offset + 28)).subarray(0, size);
    assert.equal(zlib.crc32(data), buf.readUInt32LE(at + 16), `${name}: CRC`);
    files.push({ name, data });
    at += 46 + nameLen + extraLen;
  }
  assert.equal(at, end, 'the directory ends where the end record begins');
  return files;
}

describe('download my collection (Profile & settings)', () => {
  let mock;
  let dataDir;
  let server;
  let base;
  let store;
  const call = async (method, p, body, type) => {
    const res = await fetch(base + p, { method, body, headers: type ? { 'Content-Type': type } : {} });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const finished = async () => {
    for (let i = 0; i < 300; i++) {
      const { body } = await call('GET', '/api/export');
      if (body.job && !body.job.running) return body.job;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the job never finished');
  };

  before(async () => {
    mock = await startMockSources();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-export-'));
    const models3d = new Models3D({ dataDir, indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles });
    const app = createApp({ requireLogin: false, dataDir, catalog: mockCatalog(mock), models3d });
    store = app.locals.store;
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    server.on('close', () => store.close());
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((r) => server.close(r));
    await mock.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('prepares data, pictures and models, takes the pop-out pictures, then one ZIP with a folder per card', async () => {
    assert.deepEqual((await call('GET', '/api/export')).body, { job: null }, 'nothing run yet');
    assert.equal((await call('GET', '/api/export.zip')).status, 404, 'nothing prepared yet');
    const images = mock.ptcgUrl.replace(/\/ptcg$/, '/ptcg-images');
    const me = store.db.prepare('SELECT id FROM users LIMIT 1').get().id;
    const voltorb = { name: 'Voltorb', tcg_id: 'sv02-066', set_name: 'Paldea Evolved', set_code: 'pal', number: '066', category: 'Pokemon', official_image_url: `${images}/voltorb.png`, user_id: me };
    store.insertCard({ ...voltorb, condition: 'NM', purchase_price: 1.5, scan_token: 'secret-token' });
    store.insertCard({ ...voltorb, variant: 'reverse' });
    store.insertCard({ name: 'Spidops', tcg_id: 'sv04-999', set_name: 'Paradox Rift', set_code: 'par', number: '999', category: 'Pokemon', official_image_url: `${images}/spidops.png`, user_id: me });
    store.insertCard({ name: 'Boss’s Orders', tcg_id: 'sv02-172', set_name: 'Paldea Evolved', set_code: 'pal', number: '172', category: 'Trainer', official_image_url: `${images}/boss.png`, user_id: me });
    store.insertCard({ name: 'Homemade', user_id: me });

    const started = await call('POST', '/api/export');
    assert.equal(started.status, 202);
    assert.equal(started.body.job.running, true);
    const job = await finished();
    assert.equal(job.error, undefined);
    assert.equal(job.total, 3, 'one per official card: the two Voltorb copies share theirs; the unlinked one is left out');
    assert.deepEqual(job.items.map((it) => [it.name, it.picture, it.data, it.model && `${it.model.form}/${it.model.file}`, it.popout]), [
      ['Boss’s Orders', true, false, null, null],
      ['Spidops', true, false, 'regular/918.glb', null],
      ['Voltorb', true, true, 'regular/100.glb', null],
    ]);
    assert.deepEqual(job.missing.unlinked, ['Homemade']);
    assert.deepEqual(job.missing.data, ['Boss’s Orders (pal 172)', 'Spidops (par 999)'], 'not in the card sources');
    assert.deepEqual(job.missing.models, [], 'Trainers need no model');
    const volt = job.items.find((it) => it.name === 'Voltorb');
    assert.equal(volt.card.ids.length, 2, 'the browser gets every copy (for a copy’s diorama)');
    assert.match(volt.card.official_url, /^\/media\/official\//, 'its picture is on the server now');
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'card-data', 'sv02-066.json'), 'utf8'));
    assert.equal(saved.source, 'tcgdex');
    assert.deepEqual(saved.official.attacks.map((a) => a.name), ['Rollout', 'Lightning Ball'], 'the full official record');

    // The browser's pop-out pictures: PNG only, and only for the user's own cards.
    const recipe = 'v1:{"effect":"electric"}';
    assert.equal((await call('PUT', `/api/export/popouts/sv02-066?recipe=${encodeURIComponent(recipe)}`, PNG, 'image/png')).status, 204);
    assert.equal((await call('PUT', '/api/export/popouts/sv09-001', PNG, 'image/png')).status, 404);
    assert.equal((await call('PUT', '/api/export/popouts/sv04-999', Buffer.from('GIF89a......'), 'image/png')).status, 400);
    assert.equal((await call('GET', '/api/export')).body.job.items.find((it) => it.name === 'Voltorb').popout, recipe, 'remembered, so it isn’t drawn again');

    const res = await fetch(`${base}/api/export.zip`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    const zip = Buffer.from(await res.arrayBuffer());
    assert.equal(Number(res.headers.get('content-length')), zip.length);
    const files = readZip(zip);
    assert.equal(files[0].name, 'README.txt', 'the README first');
    assert.deepEqual(files.map((f) => f.name).sort(), [
      'README.txt',
      'Paldea Evolved (PAL)/066 Voltorb/official.png', 'Paldea Evolved (PAL)/066 Voltorb/popout.png', 'Paldea Evolved (PAL)/066 Voltorb/model.glb', 'Paldea Evolved (PAL)/066 Voltorb/card.json',
      'Paldea Evolved (PAL)/172 Boss’s Orders/official.png', 'Paldea Evolved (PAL)/172 Boss’s Orders/card.json',
      'Paradox Rift (PAR)/999 Spidops/official.png', 'Paradox Rift (PAR)/999 Spidops/model.glb', 'Paradox Rift (PAR)/999 Spidops/card.json',
    ].sort());
    const file = (name) => files.find((f) => f.name === name).data;
    assert.ok(file('Paldea Evolved (PAL)/066 Voltorb/popout.png').equals(PNG));
    assert.equal(file('Paldea Evolved (PAL)/066 Voltorb/model.glb').toString('latin1', 0, 4), 'glTF');
    assert.equal(file('Paradox Rift (PAR)/999 Spidops/model.glb').toString('latin1', 0, 4), 'glTF', 'the model made for this app');
    const info = JSON.parse(file('Paldea Evolved (PAL)/066 Voltorb/card.json').toString('utf8'));
    assert.equal(info.name, 'Voltorb');
    assert.equal(info.official.name, 'Voltorb');
    assert.equal(info.official_data_source, 'TCGdex (tcgdex.dev)');
    assert.deepEqual(info.model, { name: 'Voltorb', form: 'regular', file: '100.glb', from: 'api' });
    assert.deepEqual(info.files, ['card.json', 'official.png', 'popout.png', 'model.glb']);
    assert.equal(info.your_copies.length, 2);
    assert.equal(info.your_copies.find((c) => c.condition === 'NM').purchase_price, 1.5);
    for (const copy of info.your_copies) {
      for (const k of ['user_id', 'scan_token', 'photo_path', 'deleted_at']) assert.equal(k in copy, false, `${k} stays private`);
    }
    const text = file('README.txt').toString('utf8');
    assert.match(text, /3 cards, one folder each/);
    assert.match(text, /Included: 3 official pictures, 1 pop-out pictures, 2 3D models\./);
    assert.match(text, /No pop-out picture[^\n]*\(2\):\r\n {2}- Boss’s Orders \(pal 172\)\r\n {2}- Spidops \(par 999\)/);
    assert.match(text, /Not linked to an official card[^\n]*\(1\):\r\n {2}- Homemade/);

    // Again: nothing new is fetched, and the drawn picture is still known.
    mock.state.modelDownloads.length = 0;
    await call('POST', '/api/export');
    const again = await finished();
    assert.deepEqual(mock.state.modelDownloads, []);
    assert.equal(again.items.find((it) => it.name === 'Voltorb').popout, recipe);
  });
});

test('ZIP64 past the limits: offsets and counts move to the ZIP64 records, and zipSize stays exact', async () => {
  const entries = [{ name: 'a/one.txt', data: 'hello' }, { name: 'b/é two.bin', data: Buffer.alloc(300, 7) }, { name: 'c/three.json', data: '{}' }];
  for (const opts of [undefined, { limit: 100, countLimit: 2 }]) {
    const out = new PassThrough();
    const chunks = [];
    out.on('data', (c) => chunks.push(c));
    await writeZip(out, entries, opts);
    const buf = Buffer.concat(chunks);
    assert.equal(buf.length, zipSize(entries, opts));
    assert.equal(buf.readUInt32LE(buf.length - 42) === 0x07064b50, Boolean(opts), 'the ZIP64 locator only when needed');
    assert.deepEqual(readZip(buf).map((f) => [f.name, f.data.length]), [['a/one.txt', 5], ['b/é two.bin', 300], ['c/three.json', 2]]);
  }
});

test('folder names, private fields and the README', () => {
  const used = new Set();
  const card = { name: 'Pikachu ex', set_name: 'Scarlet & Violet', set_code: 'svi', number: '1' };
  assert.equal(cardFolder(card, used), 'Scarlet & Violet (SVI)/1 Pikachu ex');
  assert.equal(cardFolder({ ...card, name: 'PIKACHU EX' }, used), 'Scarlet & Violet (SVI)/1 PIKACHU EX (2)', 'unique, as Windows ignores case');
  assert.equal(cardFolder({ name: 'Odd/Card?' }, used), 'Other cards/Odd_Card_');
  assert.equal(exportKey('ja:SV2a-100'), 'ja_SV2a-100');
  assert.deepEqual(yourCopy({ id: 3, user_id: 1, scan_token: 'x', photo_path: 'p.jpg', variant: 'holo', notes: '', grade: null }), { id: 3, variant: 'holo', has_photo: true });
  const text = readme({ date: '2026-12-03', cards: 1, pictures: 1, popouts: 0, models: 0, missing: { pictures: [], data: [], popouts: ['A (X 1)'], models: [], unlinked: [] } });
  assert.match(text, /^Pokédex — my collection \(2026-12-03\)\r\n/);
  assert.match(text, /No pop-out picture.*\(1\):\r\n {2}- A \(X 1\)\r\n$/);
  assert.doesNotMatch(text, /No 3D model yet/, 'empty lists are left out');
});

test('the pop-out picture’s recipe follows what the gallery shows', () => {
  const pokemon = { id: 1, ids: [1], name: 'Voltorb', category: 'Pokemon', types: 'Lightning', set_code: 'pal', number: '066', tcg_id: 'sv02-066', official_url: '/media/official/sv02-066.png' };
  assert.deepEqual(popoutRecipe(pokemon, { modelKey: 'regular/100' }), { effect: 'electric', face: '/media/official/sv02-066.png', foreground: null, model: 'regular/100' });
  assert.equal(wantsModel(pokemon, null), true);
  assert.deepEqual(popoutRecipe(pokemon, { diorama: '/api/card-effects/images/d.webp' }), { effect: 'electric', scene: '/api/card-effects/images/d.webp' }, 'a diorama wins');
  assert.equal(wantsModel(pokemon, '/api/card-effects/images/d.webp'), false);
  const prepared = { ...pokemon, set_code: 'DRI', number: '190', types: 'Fire' };
  assert.deepEqual(popoutRecipe(prepared, { modelKey: 'regular/5' }), { effect: 'fire', scene: '/popout-art/scenes/DRI-190.webp' }, 'prepared scene art');
  const trainer = { ...pokemon, name: 'Boss’s Orders', category: 'Trainer', types: null };
  assert.equal(popoutRecipe(trainer, { modelKey: 'regular/1' }).model, null, 'no Pokémon on a Trainer');
  assert.equal(faceUrl({ tcg_id: 'sv02-066', official_url: 'https://assets.tcgdex.net/x/high.png' }), '/api/catalog/cards/sv02-066/scan-image', 'same-origin, so the drawing can be saved');
  assert.equal(faceUrl({ official_url: '//evil.test/x.png' }), null);
  assert.notEqual(recipeText({ a: 1 }), recipeText({ a: 2 }));
});
