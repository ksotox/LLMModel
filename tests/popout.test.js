// 3D Pop-out in the gallery: matching prepared art to printings, the effect colour, which 3D model
// each card has, and saving / serving the drawn model pictures.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { Models3D } from '../server/models3d.js';
import { artworkForCard, cardArtworkKey, hasPokemon, registerArtwork } from '../public/js/pokemon-popout.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

// A tiny real WebP header (RIFF....WEBP) and a PNG signature, padded.
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(40, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 2)]);

describe('3D Pop-out: prepared art and effects', () => {
  test('a printing is matched by set and number however the number is written', () => {
    assert.equal(cardArtworkKey({ set_code: 'dri', number: '190/182' }), 'DRI:190');
    assert.equal(cardArtworkKey({ set_code: 'DRI', number: '020' }), 'DRI:20');
    assert.equal(cardArtworkKey({ set_code: 'SWSH', number: 'TG05' }), 'SWSH:TG05');
  });

  test('prepared scenes for the four sample cards; everything else gets a glow from its type', () => {
    assert.deepEqual(artworkForCard({ set_code: 'DRI', number: '190', types: 'Fire' }), { effect: 'fire', scene: '/popout-art/scenes/DRI-190.webp' });
    assert.equal(artworkForCard({ set_code: 'PBL', number: '031/084' }).scene, '/popout-art/scenes/PBL-031.webp');
    assert.deepEqual(artworkForCard({ set_code: 'SV2', number: '66', types: 'Lightning' }), { effect: 'electric' });
    assert.equal(artworkForCard({ types: 'Grass, Psychic' }).effect, 'grass');
    assert.equal(artworkForCard({ types: ['Darkness'] }).effect, 'dark');
    assert.equal(artworkForCard({}).effect, 'holo');
    registerArtwork('MEG:7', { background: '/bg.webp', foreground: '/fg.webp', effect: 'water' });
    assert.deepEqual(artworkForCard({ set_code: 'MEG', number: '007' }), { effect: 'water', background: '/bg.webp', foreground: '/fg.webp' });
    assert.throws(() => registerArtwork('MEG-7', { scene: '/x.webp' }));
    assert.throws(() => registerArtwork('MEG:8', { foreground: '/fg.webp' }));
    assert.equal(hasPokemon({ category: 'Trainer' }), false);
    assert.equal(hasPokemon({ category: 'Pokemon' }), true);
    assert.equal(hasPokemon({}), true);
  });
});

describe('3D Pop-out: models and pictures', () => {
  let mock;
  let dataDir;
  let server;
  let base;
  let store;
  const call = async (method, p, body, type) => {
    const init = { method, headers: {} };
    if (Buffer.isBuffer(body)) { init.body = body; init.headers['content-type'] = type ?? 'image/webp'; }
    else if (body !== undefined) { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
    const res = await fetch(base + p, init);
    const ctype = res.headers.get('content-type') ?? '';
    return { status: res.status, type: ctype, body: ctype.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  const add = async (cards) => {
    const form = new FormData();
    form.append('cards', JSON.stringify(cards));
    return (await (await fetch(`${base}/api/cards`, { method: 'POST', body: form })).json()).cards;
  };

  before(async () => {
    mock = await startMockSources();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-popout-'));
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

  test('each card’s model (by name, or Pokédex number for Japanese cards); none for Trainers or other profiles', async () => {
    const [voltorb, linoone, jp, helmet] = await add([
      { tcg_id: 'sv02-066', name: 'Voltorb' }, { tcg_id: 'sv03-168', name: 'Linoone' },
      { tcg_id: 'ja:SV2a-100', name: 'ビリリダマ' }, { tcg_id: 'me02-092', name: 'Punk Helmet' },
    ]);
    const other = store.createUser({ username: 'friend', display_name: 'Friend', password_hash: '!' });
    const theirs = store.insertCard({ name: 'Voltorb', tcg_id: 'sv02-066', user_id: other });
    const { status, body } = await call('POST', '/api/popout/models', { ids: [voltorb.id, linoone.id, jp.id, helmet.id, theirs, 99999] });
    assert.equal(status, 200);
    assert.deepEqual(body.models[voltorb.id], { form: 'regular', id: '100', model: '/api/battles/models/regular/100.glb', picture: '/api/popout/pictures/regular/100', has: false });
    assert.equal(body.models[linoone.id].id, '264');
    assert.equal(body.models[jp.id].id, '100', 'a Japanese name is matched by its Pokédex number');
    assert.equal(body.models[helmet.id], null);
    assert.equal(body.models[theirs], null);
    assert.equal(body.models[99999], null);
    assert.equal((await call('POST', '/api/popout/models', { ids: 'all' })).status, 400);
  });

  test('a drawn picture is saved once per model and served; only pictures of listed models', async () => {
    assert.equal((await call('GET', '/api/popout/pictures/regular/100')).status, 404, 'not drawn yet');
    assert.equal((await call('PUT', '/api/popout/pictures/regular/100', Buffer.from('<svg></svg>'.padEnd(60)), 'image/webp')).status, 400, 'not a picture');
    assert.equal((await call('PUT', '/api/popout/pictures/regular/100', WEBP)).status, 204);
    const got = await call('GET', '/api/popout/pictures/regular/100');
    assert.equal(got.status, 200);
    assert.equal(got.type, 'image/webp');
    assert.ok(got.body.equals(WEBP));
    assert.equal((await call('PUT', '/api/popout/pictures/regular/100', PNG, 'image/png')).status, 204);
    assert.ok((await call('GET', '/api/popout/pictures/regular/100')).body.equals(WEBP), 'the first picture is kept');
    assert.equal((await call('PUT', '/api/popout/pictures/regular/264', PNG, 'image/png')).status, 204);
    assert.equal((await call('GET', '/api/popout/pictures/regular/264')).type, 'image/png');
    const [voltorb] = await add([{ tcg_id: 'sv02-066', name: 'Voltorb' }]);
    assert.equal((await call('POST', '/api/popout/models', { ids: [voltorb.id] })).body.models[voltorb.id].has, true, 'other Voltorb cards reuse it');
    for (const bad of ['/api/popout/pictures/regular/9999', '/api/popout/pictures/regular/..%2F..%2Fcollection', '/api/popout/pictures/..%2Fofficial/100']) {
      assert.equal((await call('PUT', bad, WEBP)).status, 404, bad);
    }
    assert.equal((await call('PUT', '/api/popout/pictures/shiny/100', Buffer.concat([WEBP, Buffer.alloc(1024 * 1024)]))).status, 413, 'over 1 MB');
    assert.ok(!fs.existsSync(path.join(dataDir, 'popout', 'shiny')));
  });
});

describe('3D models for the whole collection (Profile & settings → 3D models)', () => {
  let mock;
  let dataDir;
  let server;
  let base;
  let store;
  const call = async (method, p) => {
    const res = await fetch(base + p, { method });
    return { status: res.status, body: await res.json() };
  };
  const finished = async () => {
    for (let i = 0; i < 200; i++) {
      const { body } = await call('GET', '/api/battles/models/collection');
      if (body.job && !body.job.running) return body.job;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the job never finished');
  };

  before(async () => {
    mock = await startMockSources();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-models-'));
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

  test('downloads each collection Pokémon’s model once, lists where it is, and what has none', async () => {
    assert.deepEqual((await call('GET', '/api/battles/models/collection')).body, { job: null }, 'nothing run yet');
    const me = store.listUsers?.()[0]?.id ?? store.db.prepare('SELECT id FROM users LIMIT 1').get().id;
    for (const c of [
      { name: 'Voltorb', tcg_id: 'sv02-066' }, { name: 'Voltorb', tcg_id: 'sv02-066' }, { name: 'ビリリダマ', tcg_id: 'ja:SV2a-100' },
      { name: 'Linoone', tcg_id: 'sv03-168' }, { name: 'Pawmot' }, { name: 'Missingmon' }, { name: 'Armarouge' }, { name: 'Spidops' }, { name: 'Tarountula' },
      { name: 'Boss’s Orders', category: 'Trainer' },
    ]) store.insertCard({ ...c, user_id: me });
    const other = store.createUser({ username: 'friend', display_name: 'Friend', password_hash: '!' });
    store.insertCard({ name: 'Froakie', user_id: other });
    fs.mkdirSync(path.join(dataDir, 'models3d', 'regular'), { recursive: true });
    mock.state.modelDownloads.length = 0;

    const started = await call('POST', '/api/battles/models/collection');
    assert.equal(started.status, 202);
    assert.equal(started.body.job.running, true);
    const job = await finished();
    assert.equal(job.error, undefined);
    assert.deepEqual(mock.state.modelDownloads.sort(), ['regular/100', 'regular/264', 'regular/917', 'regular/923', 'regular/936'], 'Voltorb once for three cards; not the friend’s Froakie; not Spidops, made for this app');
    assert.deepEqual(job.items.map((i) => [i.name, i.path, i.source, i.cards]), [
      ['Armarouge', 'models3d/backup/regular/936.glb', 'backup', 1], ['Linoone', 'models3d/regular/264.glb', 'api', 1],
      ['Pawmot', 'models3d/regular/923.glb', undefined, 1], ['Spidops', 'app: public/assets/models3d/regular/918.glb', 'made', 1],
      ['Voltorb', 'models3d/regular/100.glb', 'api', 3],
    ]);
    assert.deepEqual(mock.state.backupRequests, ['sitemap', 'armarouge', 'Armarouge.glb'], 'the backup only for files the API lacks, and only Pokémon it has');
    assert.equal(job.cards, 9, 'the Trainer card is left out');
    assert.equal(job.downloaded, 3);
    assert.equal(job.alreadyHad, 1, 'Spidops comes with the app');
    assert.equal(job.failed, 1, 'Pawmot’s file is broken');
    assert.match(job.items.find((i) => i.name === 'Pawmot').error, /isn’t a 3D model/);
    assert.deepEqual(job.missing, ['Missingmon', 'Tarountula'], 'in neither source: no model yet, not an error');
    assert.ok(job.bytes > 0 && job.bytes === job.items.reduce((s, i) => s + (i.bytes ?? 0), 0));
    assert.equal(job.folder, path.resolve(dataDir, 'models3d'), 'the owner sees the real folder');
    assert.ok(fs.existsSync(path.join(job.folder, 'regular', '100.glb')));

    // Again: nothing to download.
    mock.state.modelDownloads.length = 0;
    mock.state.backupRequests.length = 0;
    await call('POST', '/api/battles/models/collection');
    const again = await finished();
    assert.equal(again.alreadyHad, 4);
    assert.equal(again.downloaded, 0);
    assert.deepEqual(mock.state.modelDownloads, ['regular/923'], 'only the broken one is retried; files the API lacks are remembered');
    assert.deepEqual(mock.state.backupRequests, [], 'the backup’s list is remembered too');
    // The battle model address serves the backup file in place of the missing one.
    const res = await fetch(`${base}/api/battles/models/regular/936.glb`);
    assert.equal(res.status, 200);
    assert.equal(Buffer.from(await res.arrayBuffer()).toString('latin1', 0, 4), 'glTF');
    assert.equal((await fetch(`${base}/api/battles/models/regular/917.glb`)).status, 404);
    // And the one made for this app (Spidops: a real model with Idle, Attack and Faint) at its usual address.
    const made = Buffer.from(await (await fetch(`${base}/api/battles/models/regular/918.glb`)).arrayBuffer());
    assert.equal(made.toString('latin1', 0, 4), 'glTF');
    const json = JSON.parse(made.toString('utf8', 20, 20 + made.readUInt32LE(12)));
    assert.deepEqual(json.animations.map((a) => a.name).sort(), ['Attack', 'Faint', 'Idle']);
  });

  test('the model list being down is reported, not shown as “no model” for everything', async () => {
    mock.state.modelsDown = true;
    const fresh = new Models3D({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-models-down-')), indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles });
    await assert.rejects(fresh.index(), /isn't available/);
    mock.state.modelsDown = false;
  });
});

test('3D models up to 20 MB are accepted (the largest real ones are just under 16 MB); bigger ones are not', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-models-cap-'));
  const glb = (bytes) => Buffer.concat([Buffer.from('glTF'), Buffer.alloc(bytes - 4)]);
  const sizes = { '1.glb': 16 * 1024 * 1024, '2.glb': 21 * 1024 * 1024 };
  const fetchImpl = async (url) => {
    if (url.endsWith('index.json')) {
      return new Response(JSON.stringify({ pokemon: [1, 2].map((id) => ({ id, forms: [{ name: `P${id}`, model: `https://m.test/models/opt/regular/${id}.glb` }] })) }));
    }
    return new Response(glb(sizes[url.split('/').pop()]));
  };
  const models = new Models3D({ dataDir: dir, indexUrl: 'https://m.test/index.json', assetPrefix: 'https://m.test/', backupUrl: '', fetchImpl });
  assert.ok(fs.existsSync(await models.file('regular', '1.glb')));
  assert.equal(models.has('regular', '1.glb'), true);
  await assert.rejects(models.file('regular', '2.glb'), /too large/);
  assert.equal(models.has('regular', '2.glb'), false);
  assert.equal(models.has('../x', '1.glb'), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('models made for this app (Spidops) are served from the app, with no network and no model list', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-models-made-'));
  const asked = [];
  const models = new Models3D({ dataDir, indexUrl: 'https://m.test/index.json', assetPrefix: 'https://m.test/', backupUrl: 'https://b.test/',
    fetchImpl: async (url) => { asked.push(String(url)); throw new Error('offline'); } });
  const local = await models.file('regular', '918.glb');
  assert.equal(local, path.resolve('public/assets/models3d/regular/918.glb'));
  assert.equal(models.has('regular', '918.glb'), true);
  assert.equal(models.isBundled(local), true);
  assert.equal(models.isBackup(local), false);
  assert.deepEqual(asked, []);
  assert.ok(fs.statSync(local).size < 2 * 1024 * 1024, 'small enough for a phone');
  // A copy from the Pokémon 3D API, if it ever has one, comes first.
  fs.mkdirSync(path.join(dataDir, 'models3d', 'regular'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'models3d', 'regular', '918.glb'), 'glTF');
  assert.equal(models.isBundled(models.localPath('regular', '918.glb')), false);
  const none = new Models3D({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-models-none-')), bundledDir: null, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(none.has('regular', '918.glb'), false);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the backup catalogue: off when MODELS3D_BACKUP_URL is empty, and only a page naming the same Pokédex number counts', async () => {
  const mock = await startMockSources();
  try {
    const off = new Models3D({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-backup-off-')), indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: '' });
    await assert.rejects(off.file('regular', '936.glb'), (err) => err.unavailable === true);
    assert.deepEqual(mock.state.backupRequests, [], 'never contacted');

    // A model list that calls #5 "Armarouge": the backup's Armarouge page is #936, so it isn't used.
    const index = { pokemon: [{ id: 5, forms: [{ name: 'Armarouge', model: `${mock.models3dAssetPrefix}assets/models/opt/regular/936.glb` }] }] };
    const fetchImpl = (url, init) => (String(url).endsWith('/list.json') ? Promise.resolve(new Response(JSON.stringify(index))) : fetch(url, init));
    const wrong = new Models3D({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-backup-dex-')), indexUrl: `${mock.models3dAssetPrefix}list.json`, assetPrefix: mock.models3dAssetPrefix,
      backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles, fetchImpl });
    await assert.rejects(wrong.file('regular', '936.glb'), (err) => err.unavailable === true);
    assert.ok(!mock.state.backupRequests.includes('Armarouge.glb'), 'the other Pokémon’s file isn’t downloaded');
  } finally {
    await mock.close();
  }
});

test('the backup catalogue’s list is asked for once, even by lookups at the same moment', async () => {
  const mock = await startMockSources();
  try {
    const models = new Models3D({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-backup-once-')), indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix,
      backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles });
    await models.index();
    const [armarouge, tarountula] = await Promise.allSettled([models.file('regular', '936.glb'), models.file('regular', '917.glb')]);
    assert.equal(armarouge.status, 'fulfilled');
    assert.equal(tarountula.reason?.unavailable, true);
    assert.equal(mock.state.backupRequests.filter((r) => r === 'sitemap').length, 1);
  } finally {
    await mock.close();
  }
});

test('backup page names: shiny, Mega and punctuation', async () => {
  const { backupSlug } = await import('../server/models3d.js');
  assert.equal(backupSlug('Shiny Pawmot'), 'pawmot-shiny');
  assert.equal(backupSlug('Mega Charizard X'), 'mega-charizard-x');
  assert.equal(backupSlug('Shiny Mr. Mime'), 'mr-mime-shiny');
  assert.equal(backupSlug('Farfetch’d'), 'farfetchd');
  assert.equal(backupSlug('Flabébé'), 'flabebe');
  assert.equal(backupSlug(''), '');
});
