// /api/v1/game against its contract (contracts/openapi.yaml): every real answer must fit its schema and
// have nothing the contract doesn't name. And the keys that open it: one profile, reading only, until disconnected.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import YAML from 'yaml';
import { createApp } from '../server/app.js';
import { CONTRACT_VERSION, createWorlds } from '../server/gameApi.js';
import { Models3D } from '../server/models3d.js';
import { BRUSHES } from '../public/js/sanctuary/landEdits.js';
import { natureModels, natureRoles } from '../server/maps.js';
import { emptyMap } from '../public/js/sanctuary/mapEdits.js';
import { sanctuaryWorld } from '../public/js/sanctuary/worldPlan.js';
import { inLakeWater, meshHeight } from '../public/js/sanctuary/terrain.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

const API = '/api/v1/game';
const spec = YAML.parse(fs.readFileSync(new URL('../contracts/openapi.yaml', import.meta.url), 'utf8'));

/** The contract lets clients meet new fields; here an answer with a field it doesn't name is a mistake. */
const strict = (node) => {
  if (Array.isArray(node)) return node.map(strict);
  if (!node || typeof node !== 'object') return node;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, strict(v)]));
  return node.type === 'object' && node.properties ? { ...out, additionalProperties: false } : out;
};
const ajv = new Ajv({ strict: false, allErrors: false });
ajv.addSchema({ $id: 'https://contract/', components: { schemas: strict(spec.components.schemas) } });
const fits = (name, value) => {
  const check = ajv.getSchema(`https://contract/#/components/schemas/${name}`);
  assert.ok(check, `the contract has ${name}`);
  assert.ok(check(value), `${name}: ${ajv.errorsText(check.errors)}`);
};

describe('the game API and its contract', () => {
  let mock;
  let dataDir;
  let app;
  let server;
  let base;
  let cookie = '';
  const get = async (p, headers = {}, method = 'GET') => {
    const res = await fetch(base + p, { method, headers });
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, body: /json/.test(type) ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  const send = (method, p, body, headers = { cookie }) => fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const signIn = async (p, body) => (await send('POST', p, body, {})).headers.get('set-cookie').split(';')[0];
  const connect = async (name, as = cookie) => (await send('POST', '/api/devices', { name }, { cookie: as })).json();
  const bearer = (key) => ({ authorization: `Bearer ${key}` });
  let key;
  let ids;

  before(async () => {
    mock = await startMockSources();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-gameapi-'));
    app = createApp({
      dataDir, catalog: mockCatalog(mock),
      models3d: new Models3D({ dataDir, indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles }),
    });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
    cookie = await signIn('/api/auth/setup', { username: 'owner', password: 'secret-1' });
    const { store } = app.locals;
    fs.writeFileSync(path.join(dataDir, 'official', 'test.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const add = (card) => store.insertCard({ user_id: 1, category: 'Pokemon', ...card });
    ids = {
      full: add({ tcg_id: 'sv02-066', name: 'Voltorb', types: 'Lightning', hp: '70', set_name: 'Paldea Evolved', official_image_path: 'official/test.png', purchase_price: 12.5, notes: 'from Kim', storage_location: 'Binder 2' }),
      plain: add({ name: 'Linoone' }),
      unknown: add({ name: 'Nobody Knows This' }),
      trainer: add({ name: 'Punk Helmet', category: 'Trainer' }),
    };
    ids = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, v?.id ?? v]));
    key = (await connect('Test client')).key;
  });
  after(async () => {
    await new Promise((r) => { server.close(r); server.closeAllConnections(); });
    app.locals.store.close();
    await mock.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('the contract’s version is the server’s, and every address in it is one the server has', async () => {
    assert.equal(spec.info.version, CONTRACT_VERSION);
    const { status, body } = await get(API, bearer(key));
    assert.equal(status, 200);
    fits('Game', body);
    assert.equal(body.contract, CONTRACT_VERSION);
    for (const link of Object.values(body.links)) assert.ok(spec.paths[link], `${link} is in the contract`);
    for (const [p, methods] of Object.entries(spec.paths)) {
      for (const method of ['post', 'put']) {
        if (!methods[method] || p === `${API}/connect`) continue; // (asking to connect always works: tested below)
        const res = await send(method.toUpperCase(), p.replace('{version}', '999999').replace('{id}', 'none'), {}); // (nothing to save in it: refused, by a route of its own)
        const answer = await res.json();
        assert.ok([400, 404, 409].includes(res.status) && answer.error !== 'Not found', `${method} ${p}: ${res.status}`);
        fits('Error', answer);
      }
      if (!methods.get) continue;
      const res = await get(p.replace('{id}', '999999').replace('{form}', 'regular').replace('{file}', 'none.glb'), p.startsWith(`${API}/maps`) ? { cookie } : bearer(key));
      if (/\{/.test(p)) { assert.equal(res.status, 404, p); fits('Error', res.body); assert.notEqual(res.body.error, 'Not found', `${p} has a route of its own`); } else assert.equal(res.status, 200, p);
    }
  });

  test('the roster: Pokémon only, and nothing private', async () => {
    const { body } = await get(`${API}/roster`, bearer(key));
    fits('Roster', body);
    assert.deepEqual(body.cards.map((c) => c.name), ['Linoone', 'Nobody Knows This', 'Voltorb']);
    const [, unknown, voltorb] = body.cards;
    assert.equal(unknown.species, null);
    assert.deepEqual([voltorb.habitat, voltorb.species.heightM, voltorb.hp], ['plain', 0.5, 70]);
    assert.doesNotMatch(JSON.stringify(body), /12\.5|from Kim|Binder/, 'price paid, notes and storage stay home');
    const picture = await get(voltorb.picture, bearer(key));
    assert.equal(picture.headers.get('content-type'), 'image/png');
    assert.equal((await get(`${voltorb.picture}?pictures=png`, bearer(key))).headers.get('content-type'), 'image/png');
    assert.equal(unknown.picture, null);
    assert.equal((await get(`${API}/cards/${ids.plain}/picture`, bearer(key))).status, 404);
  });

  test('a card ready to battle, and its model', async () => {
    for (const id of [ids.full, ids.plain, ids.unknown]) fits('BattleCard', (await get(`${API}/cards/${id}/battle`, bearer(key))).body);
    const { body } = await get(`${API}/cards/${ids.full}/battle`, bearer(key));
    assert.equal(body.battle.fromCard, true);
    assert.doesNotMatch(JSON.stringify(body), /12\.5|from Kim|Binder|\/api\/battles/);
    const model = body.models.forms.find((f) => f.form === body.models.default);
    const file = await get(model.url, bearer(key));
    assert.equal(file.body.toString('latin1', 0, 4), 'glTF');
    const trainer = await get(`${API}/cards/${ids.trainer}/battle`, bearer(key));
    assert.equal(trainer.status, 400);
    fits('Error', trainer.body);
  });

  test('the Sanctuary: the ground, water, paths and nature the game draws, again after an edit', async () => {
    const { body, headers } = await get(`${API}/world/sanctuary`, bearer(key));
    fits('SanctuaryWorld', body);
    assert.deepEqual([body.mapVersion, body.changes, body.waters.length], [0, 0, 1]);
    const { heights } = body.ground;
    const file = await get(heights.url, bearer(key));
    assert.equal(file.body.length, heights.bytes);
    assert.equal(crypto.createHash('sha256').update(file.body).digest('hex'), heights.sha256);
    const at = (i, j) => file.body.readFloatLE((j * body.ground.points + i) * 4);
    const spacing = body.ground.size / (body.ground.points - 1);
    for (const [i, j] of [[0, 0], [170, 170], [200, 120], [340, 7], [12, 333]]) {
      const [x, z] = [i * spacing - body.ground.size / 2, j * spacing - body.ground.size / 2];
      assert.ok(Math.abs(at(i, j) - meshHeight(x, z)) < 1e-4, `the ground at ${x}, ${z}`);
    }
    // (Plain http: Node's fetch adds "Cache-Control: no-cache", which asks for the whole answer.)
    for (const [p, etag] of [['world/sanctuary', headers.get('etag')], ['world/sanctuary/heights', file.headers.get('etag')]]) {
      const again = await new Promise((resolve) => { http.get(`${base}${API}/${p}`, { headers: { ...bearer(key), 'if-none-match': etag } }, (res) => { res.resume(); resolve(res.statusCode); }); });
      assert.equal(again, 304, `${p}: unchanged, not sent again`);
    }

    const models = new Set(Object.values(natureRoles()).flat());
    for (const p of Object.values(body.nature).flat()) assert.ok(models.has(p.model), `${p.model} is in the nature pack`);

    // The owner moves the lake, digs a pond, plants a tree and draws a path.
    const gone = body.nature.trees[0];
    const edit = { baseVersion: 0, removed: [{ model: gone.model, x: gone.x, z: gone.z }], added: [{ id: 'a1', model: 'Pine_1', x: 12, z: 60, scale: 1.5, turn: 1 }], land: {}, paths: [{ id: 'p1', points: [[0, 40], [10, 60], [0, 80]] }], lake: { x: -60, z: 60, r: 13 }, ponds: [{ id: 'w1', x: 60, z: 60, r: 5 }] };
    assert.equal((await send('PUT', '/api/maps/sanctuary', edit)).status, 200);
    const next = (await get(`${API}/world/sanctuary`, bearer(key))).body;
    fits('SanctuaryWorld', next);
    assert.deepEqual([next.mapVersion, next.changes > 0], [1, true]);
    assert.deepEqual(next.waters.map((w) => [w.id, w.x, w.z, w.radius]), [['lake', -60, 60, 13], ['w1', 60, 60, 5]]);
    assert.notEqual(next.ground.heights.sha256, heights.sha256, 'the ground changed with the water');
    assert.ok(next.nature.trees.some((t) => t.id === 'a1'));
    assert.ok(!next.nature.trees.some((t) => t.x === gone.x && t.z === gone.z));
    assert.ok(next.paths.lines.some((l) => l.id === 'p1'));
    for (const t of next.nature.trees) assert.ok(next.waters.every((w) => Math.hypot(t.x - w.x, t.z - w.z) > w.radius), 'no tree stands in water');
    assert.ok(Math.hypot(next.props.find((p) => p.kind === 'pier').x + 60, next.props.find((p) => p.kind === 'pier').z - 60) < 13, 'the pier went with the lake');
  });

  test('arenas: the built-in ones and the owner’s, with what fighters bump into', async () => {
    const arena = { baseVersion: 0, name: 'Rock Garden', base: 'meadow', added: [{ id: 'a1', model: 'Rock_Medium_1', x: 4, z: 4, scale: 0.6, turn: 0 }, { id: 'a2', model: 'Pine_1', x: -4, z: -4.5, scale: 1.2, turn: 1 }] };
    const saved = await send('PUT', '/api/maps/arenas/rock-garden', arena);
    assert.equal(saved.status, 200, JSON.stringify(await saved.json()));
    const list = (await get(`${API}/arenas`, bearer(key))).body;
    fits('ArenaList', list);
    assert.deepEqual([list.builtIn.length, list.custom.length], [6, 1]);
    assert.equal(list.builtIn.find((a) => a.id === 'floating').rules.wall, false);
    const one = (await get(list.custom[0].url, bearer(key))).body;
    fits('Arena', one);
    assert.deepEqual(one.obstacles.map((o) => o.height === null).sort(), [false, true], 'a rock can be jumped, a trunk can’t');
  });

  test('maps: a key made for it edits the owner’s map and arenas; any other only looks', async () => {
    const edit = (body, k = editor) => send('POST', `${API}/maps/sanctuary/edit`, body, bearer(k));
    const { key: editor } = await (await send('POST', '/api/devices', { name: 'Editor', can_edit: true })).json();
    const kit = (await get(`${API}/maps`, bearer(editor))).body;
    fits('MapKit', kit);
    assert.equal(kit.canEdit, true);
    assert.deepEqual(kit.brushes.map((b) => b.id), BRUSHES);
    const models = new Set(natureModels().keys());
    assert.deepEqual(new Set(kit.palette.flatMap((p) => p.pieces.map((x) => x.model))), models, 'every model that may be placed is in the palette');
    assert.equal((await get(`${API}/maps`, bearer(key))).body.canEdit, false);
    assert.equal((await get(API, bearer(editor))).body.canEdit, true);
    assert.equal((await get(`${API}/maps/sanctuary`, bearer(key))).status, 403, 'a key made without it can’t');
    assert.equal((await edit({ map: {}, edit: {} }, key)).status, 403);

    const world = (await get(`${API}/world/sanctuary`, bearer(editor))).body;
    const { body: state } = await get(`${API}/maps/sanctuary`, bearer(editor));
    fits('MapState', state);
    const no = await (await edit({ map: state.map, edit: { kind: 'place', model: 'Pine_1', x: 0, z: 400, scale: 1, turn: 0 } })).json();
    fits('MapAnswer', no);
    assert.deepEqual(no, { problem: 'Outside the map' });

    const pine = { kind: 'place', model: 'Pine_1', x: 30, z: -45, scale: 1, turn: 0 };
    assert.deepEqual(await (await edit({ map: state.map, edit: pine, check: true })).json(), { problem: null }, 'asked only whether it can be');

    // A pond, then back again: the changes lead from one world to the other and back.
    const dug = await (await edit({ map: state.map, edit: { kind: 'water', id: 'new', x: 100, z: 30, radius: 8 } })).json();
    fits('MapAnswer', dug);
    assert.equal(dug.changes.waters.length, world.waters.length + 1);
    assert.equal(Buffer.from(dug.changes.ground.heights, 'base64').length, dug.changes.ground.width * dug.changes.ground.depth * 4);
    const back = await (await edit({ map: dug.map, to: state.map })).json();
    assert.deepEqual(back.map, state.map);
    assert.deepEqual(back.changes.nature.came.trees.map((t) => [t.model, t.x, t.z]), dug.changes.nature.gone.trees.map((t) => [t.model, t.x, t.z]));

    // Saved, it is the world everyone gets; the save it started from being old, a second one is refused.
    const saved = await send('PUT', `${API}/maps/sanctuary`, { map: dug.map }, bearer(editor));
    assert.equal(saved.status, 200);
    const after = await saved.json();
    fits('MapState', after);
    assert.equal(after.map.version, state.map.version + 1);
    assert.deepEqual((await get(`${API}/world/sanctuary`, bearer(key))).body.waters, dug.changes.waters);
    assert.equal((await send('PUT', `${API}/maps/sanctuary`, { map: dug.map }, bearer(editor))).status, 409);
    const versions = (await get(`${API}/maps/sanctuary/versions`, bearer(editor))).body;
    fits('MapVersions', versions);
    const restored = await (await send('POST', `${API}/maps/sanctuary/restore/${state.map.version}`, null, bearer(editor))).json();
    assert.deepEqual(restored.map.ponds, state.map.ponds);

    // An arena: made, changed and saved.
    let arena = { name: 'From the game', base: 'night', version: 0, pieces: [] };
    const change = async (what) => { const a = await (await send('POST', `${API}/maps/arenas/edit`, { arena, edit: what }, bearer(editor))).json(); fits('ArenaAnswer', a); return a; };
    assert.match((await change({ kind: 'place', model: 'Pine_1', x: 0, z: 0, scale: 1, turn: 0 })).problem, /battle line/);
    arena = (await change({ kind: 'place', model: 'Pine_1', x: 9, z: 9, scale: 1, turn: 0 })).arena;
    const made = await send('POST', `${API}/maps/arenas`, { arena }, bearer(editor));
    assert.equal(made.status, 201);
    ({ arena } = await made.json());
    assert.deepEqual([arena.id, arena.version, arena.pieces.length], ['from-the-game', 1, 1]);
    arena = (await change({ kind: 'rename', name: 'Renamed' })).arena;
    const again = await send('PUT', `${API}/maps/arenas/${arena.id}`, { arena }, bearer(editor));
    fits('ArenaSaved', await again.json());
    assert.equal((await get(`${API}/arenas/from-the-game`, bearer(key))).body.name, 'Renamed');
    await send('DELETE', '/api/maps/arenas/from-the-game');
    for (const d of (await (await send('GET', '/api/devices')).json()).devices) if (d.can_edit) await send('DELETE', `/api/devices/${d.id}`);
  });

  test('assets: each file as it is served, with its licence', async () => {
    const { assets } = (await get(`${API}/assets`, bearer(key))).body;
    fits('AssetList', { assets });
    assert.equal(new Set(assets.map((a) => a.url)).size, assets.length);
    for (const kind of ['nature-models', 'sky', 'texture', 'trainer']) assert.ok(assets.some((a) => a.kind === kind), kind);
    for (const a of assets) assert.equal(a.fanContent, !/^CC0/.test(a.licence), `${a.id}: only CC0 files may be reused elsewhere`);
    const nature = assets.find((a) => a.kind === 'nature-models');
    const file = await get(nature.url);
    assert.deepEqual([file.body.length, crypto.createHash('sha256').update(file.body).digest('hex')], [nature.bytes, nature.sha256]);
  });

  test('trainers: the app’s and the profile’s own, whose model a key may fetch; another profile’s are not there', async () => {
    const json = Buffer.from('{"asset":{"version":"2.0"}} ');
    const head = Buffer.alloc(20);
    head.write('glTF');
    [2, 20 + json.length, json.length, 0x4e4f534a].forEach((v, i) => head.writeUInt32LE(v, 4 + i * 4));
    const glb = Buffer.concat([head, json]);
    const form = new FormData();
    form.append('model', new Blob([glb]), 'Zoey.glb');
    const { id } = await (await fetch(`${base}/api/trainers`, { method: 'POST', headers: { cookie }, body: form })).json();
    const { body } = await get(`${API}/trainers`, bearer(key));
    fits('TrainerList', body);
    assert.deepEqual(body.trainers.map((t) => t.name), ['Ash', 'Iris', 'May', 'Zoey']);
    for (const t of body.trainers) assert.equal((await get(t.url, bearer(key))).status, 200, t.name);
    assert.deepEqual((await get(body.trainers[3].url, bearer(key))).body, glb);
    assert.equal((await get(body.trainers[3].url)).status, 401);
    assert.equal((await get(`${API}/trainers/..%2F${id}/model`, bearer(key))).status, 404);
    await fetch(`${base}/api/trainers/${id}`, { method: 'DELETE', headers: { cookie } });
    assert.equal((await get(body.trainers[3].url, bearer(key))).status, 404);
  });

  test('a key opens the game API for its own profile, to read, and nothing else', async () => {
    assert.match(key, /^pdx_[\w-]{43}$/);
    for (const p of ['/api/cards', '/api/auth/me', '/api/devices', '/api/maps/sanctuary', '/api/battles/fighters', '/media/official/test.png', '/API/V1/GAME/roster']) {
      assert.equal((await get(p, bearer(key))).status, 401, `${p} needs the browser’s sign-in`);
    }
    assert.equal((await get(`${API}/maps/arenas/rock-garden`, { cookie }, 'DELETE')).status, 405, 'arenas are deleted in the web app only');
    for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await get(`${API}/roster`, bearer(key), method)).status, 405);
    for (const bad of [{}, bearer('pdx_wrong'), bearer('x'), { ...bearer('pdx_wrong'), cookie }]) {
      const res = await get(`${API}/roster`, bad);
      assert.equal(res.status, 401, 'a wrong key isn’t saved by a cookie');
      fits('Error', res.body);
    }
    assert.equal((await get(`${API}/roster`, { cookie })).status, 200, 'the web app’s own sign-in works too');
    assert.ok(!fs.readFileSync(path.join(dataDir, 'collection.db')).includes(key), 'the key itself is never stored');
  });

  test('another profile’s key sees its own cards only, and can’t be disconnected by someone else', async () => {
    await send('POST', '/api/users', { username: 'friend', password: 'secret-2' });
    const friend = await signIn('/api/auth/login', { username: 'friend', password: 'secret-2' });
    const theirs = await connect('Their client', friend);
    assert.deepEqual((await get(`${API}/roster`, bearer(theirs.key))).body.cards, []);
    for (const p of [`cards/${ids.full}/battle`, `cards/${ids.full}/picture`]) assert.equal((await get(`${API}/${p}`, bearer(theirs.key))).status, 404);
    assert.equal((await send('DELETE', `/api/devices/${theirs.device.id}`)).status, 404, 'not mine to disconnect');
    assert.deepEqual((await (await send('GET', '/api/devices')).json()).devices.map((d) => d.name), ['Test client']);
    // Changing the password disconnects everything.
    await send('PATCH', '/api/auth/me', { current_password: 'secret-2', new_password: 'secret-3' }, { cookie: friend });
    assert.equal((await get(API, bearer(theirs.key))).status, 401);
    const again = await connect('Their client', friend);
    const { users } = await (await send('GET', '/api/users')).json();
    await send('DELETE', `/api/users/${users.find((u) => u.username === 'friend').id}`);
    assert.equal((await get(API, bearer(again.key))).status, 401, 'gone with its profile');
  });

  test('a game asks to connect, the signed-in profile allows it, and its key is given once', async () => {
    const ask = async (name) => { const res = await send('POST', `${API}/connect`, { name }, {}); return { status: res.status, ...(await res.json()) }; };
    const answer = async (secret) => (await send('POST', `${API}/connect/answer`, { secret }, {})).json();
    const asked = await ask('  My\ngame  ');
    assert.equal(asked.status, 201);
    fits('ConnectRequest', { code: asked.code, secret: asked.secret, seconds: asked.seconds });
    assert.deepEqual(await answer(asked.secret), { state: 'waiting' });
    assert.deepEqual(await answer('a guess'), { state: 'gone' });
    const page = `/api/devices/pairing/${asked.code}`;
    assert.equal((await get(page)).status, 401, 'only someone signed in may say yes');
    assert.equal((await send('POST', page, { allow: true }, {})).status, 401);
    assert.equal((await send('POST', page, { allow: true }, { cookie, origin: 'http://elsewhere.example' })).status, 403, 'not another website');
    assert.deepEqual((await get(page, { cookie })).body, { name: 'My game', code: asked.code }, 'the secret stays with the game');
    assert.equal((await send('POST', page, { allow: true, can_edit: true })).status, 204);
    assert.equal((await send('POST', page, { allow: true })).status, 404, 'answered once');
    const got = await answer(asked.secret);
    fits('ConnectAnswer', got);
    assert.equal(got.state, 'ready');
    assert.deepEqual(await answer(asked.secret), { state: 'gone' }, 'given once');
    assert.equal((await get(API, bearer(got.key))).body.canEdit, true);
    const made = (await get('/api/devices', { cookie })).body.devices.find((d) => d.name === 'My game');
    await send('DELETE', `/api/devices/${made.id}`);

    const no = await ask('Another');
    await send('POST', `/api/devices/pairing/${no.code}`, { allow: false });
    assert.deepEqual(await answer(no.secret), { state: 'refused' });
    assert.equal((await get('/api/devices', { cookie })).body.devices.some((d) => d.name === 'Another'), false);
  });

  test('disconnecting a program ends its key at once; at most 20; each has a name', async () => {
    const extra = await connect('Second client');
    assert.equal((await get(API, bearer(extra.key))).status, 200);
    const { devices } = await (await send('GET', '/api/devices')).json();
    assert.ok(devices.every((d) => d.last_used_at && !('key_hash' in d)));
    assert.equal((await send('DELETE', `/api/devices/${extra.device.id}`)).status, 204);
    assert.equal((await get(API, bearer(extra.key))).status, 401);
    assert.equal((await send('POST', '/api/devices', { name: '  ' })).status, 400);
    for (let i = 0; i < 19; i++) await connect(`Client ${i}`);
    assert.equal((await send('POST', '/api/devices', { name: 'One too many' })).status, 400);
  });
});

describe('building the Sanctuary’s world', () => {
  test('once per saved map, shared by everyone who asks meanwhile; a failure is tried again', async () => {
    let builds = 0;
    let fail = true;
    const worlds = createWorlds({ build: async (map) => { builds++; if (fail) throw new Error('no memory'); return map.version; } });
    await assert.rejects(worlds({ version: 1, savedAt: 'x' }), /no memory/);
    fail = false;
    assert.deepEqual(await Promise.all([1, 2, 3].map(() => worlds({ version: 1, savedAt: 'x' }))), [1, 1, 1]);
    assert.equal(builds, 2);
    assert.equal(await worlds({ version: 2, savedAt: 'y' }), 2);
  });
  test('raised ground lifts what stands on it, and the lake’s own place is dry once it moved', () => {
    const land = { '3,-6': Array(256).fill(200) };
    const roles = natureRoles();
    const flat = sanctuaryWorld(emptyMap(), roles);
    const raised = sanctuaryWorld({ ...emptyMap(), version: 1, land, lake: { x: -60, z: 60, r: 13 } }, roles);
    const at = ({ heights }, x, z) => heights[Math.round((z + 400) / (800 / 340)) * 341 + Math.round((x + 400) / (800 / 340))];
    const lifted = raised.world.nature.trees.filter((t) => { const was = flat.world.nature.trees.find((o) => o.x === t.x && o.z === t.z); return was && t.y - was.y > 1; });
    assert.ok(lifted.length > 0, 'trees rose with the ground');
    for (const t of lifted.slice(0, 20)) assert.ok(Math.abs(t.y + 0.2 - at(raised, t.x, t.z)) < 2.5, 'and still stand on it');
    assert.ok(inLakeWater(27, -21) && at(flat, 27, -21) < -2 && at(raised, 27, -21) > at(flat, 27, -21) + 1.5);
  });
});
