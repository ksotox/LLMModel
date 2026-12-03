// Profile & settings → Card images: the official picture of every card in the collection, fetched
// to the server when missing, then downloaded as one ZIP (stored, by set).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { safeName } from '../server/zip.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

/** The files in a ZIP, read from its local headers, each checked against its CRC and the central directory. */
function readZip(buf) {
  const files = [];
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    assert.equal(buf.readUInt16LE(at + 8), 0, 'stored');
    const crc = buf.readUInt32LE(at + 14);
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const data = buf.subarray(at + 30 + nameLen, at + 30 + nameLen + size);
    assert.equal(zlib.crc32(data), crc, `${name}: CRC`);
    files.push({ name, data });
    at += 30 + nameLen + size;
  }
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50, 'end of central directory');
  assert.equal(buf.readUInt16LE(end + 10), files.length);
  assert.equal(buf.readUInt32LE(end + 16), at, 'central directory right after the files');
  return files;
}

describe('card images for the whole collection (Profile & settings → Card images)', () => {
  let mock;
  let dataDir;
  let server;
  let base;
  let store;
  let images;
  const call = async (method, p) => {
    const res = await fetch(base + p, { method });
    return { status: res.status, body: await res.json() };
  };
  const finished = async () => {
    for (let i = 0; i < 200; i++) {
      const { body } = await call('GET', '/api/cards/images');
      if (body.job && !body.job.running) return body.job;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the job never finished');
  };

  before(async () => {
    mock = await startMockSources();
    images = mock.ptcgUrl.replace(/\/ptcg$/, '/ptcg-images');
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-images-'));
    const app = createApp({ requireLogin: false, dataDir, catalog: mockCatalog(mock) });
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

  test('gets the missing pictures once, then one ZIP by set; unlinked and other users’ cards left out', async () => {
    assert.deepEqual((await call('GET', '/api/cards/images')).body, { job: null }, 'nothing run yet');
    assert.equal((await call('GET', '/api/cards/images.zip')).status, 404, 'no images yet');
    const me = store.db.prepare('SELECT id FROM users LIMIT 1').get().id;
    const voltorb = { name: 'Voltorb', tcg_id: 'sv02-066', set_name: 'Paldea Evolved', set_code: 'pal', number: '066', official_image_url: `${images}/voltorb.png`, user_id: me };
    const ids = [store.insertCard(voltorb), store.insertCard({ ...voltorb, variant: 'reverse' })];
    store.insertCard({ name: 'Pikachu: “Ex”/Test?', tcg_id: 'sv01-1', set_name: 'Scarlet & Violet', set_code: 'svi', number: '1', official_image_url: `${images}/pika.png`, user_id: me });
    store.insertCard({ name: 'ビリリダマ', tcg_id: 'ja:SV2a-999', language: 'ja', set_code: 'SV2a', number: '999', official_image_url: `${mock.ptcgUrl}/nothing-here.png`, user_id: me });
    store.insertCard({ name: 'Homemade', user_id: me });
    const other = store.createUser({ username: 'friend', display_name: 'Friend', password_hash: '!' });
    store.insertCard({ name: 'Froakie', tcg_id: 'sv01-2', set_name: 'Scarlet & Violet', number: '2', official_image_url: `${images}/froakie.png`, user_id: other });

    const started = await call('POST', '/api/cards/images');
    assert.equal(started.status, 202);
    assert.equal(started.body.job.running, true);
    const job = await finished();
    assert.equal(job.error, undefined);
    assert.equal(job.total, 3, 'one per official card: the two Voltorb copies share theirs');
    assert.equal(job.downloaded, 2);
    assert.equal(job.images, 2);
    assert.deepEqual(job.noImage, ['ビリリダマ (SV2a 999)']);
    assert.deepEqual(job.unlinked, ['Homemade']);
    assert.equal(job.folder, path.resolve(dataDir, 'official'), 'the owner sees the real folder');
    for (const id of ids) assert.match(store.getCard(id).official_image_path, /^official\/sv02-066\.png$/, 'every copy points at the picture');

    const res = await fetch(`${base}/api/cards/images.zip`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    const zip = Buffer.from(await res.arrayBuffer());
    assert.equal(Number(res.headers.get('content-length')), zip.length);
    const files = readZip(zip);
    assert.deepEqual(files.map((f) => f.name).sort(), ['Paldea Evolved (PAL)/066 Voltorb.png', 'Scarlet & Violet (SVI)/1 Pikachu_ “Ex”_Test_.png']);
    assert.ok(files[0].data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'the picture itself');

    // Again: nothing new to download.
    const again = (await call('POST', '/api/cards/images'), await finished());
    assert.equal(again.alreadyHad, 2);
    assert.equal(again.downloaded, 0);
  });

  test('ZIP names are file-safe', () => {
    assert.equal(safeName('a/b\\c:d*e?f"g<h>i|j'), 'a_b_c_d_e_f_g_h_i_j');
    assert.equal(safeName('..\u0000hidden. '), '_hidden');
    assert.equal(safeName(''), '_');
    assert.equal([...safeName('x'.repeat(200))].length, 80);
  });
});
