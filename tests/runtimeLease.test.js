// The Pokédex and the Windows game sharing one server: closing one must not stop it under the other,
// and neither may start it while the other is updating it (server/runtimeLease.js, desktop/launcher.mjs).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { claimStart, holdLease, untilAlone } from '../desktop/launcher.mjs';
import { createApp } from '../server/app.js';
import { createLeases, fromThisPc, LEASE_MS } from '../server/runtimeLease.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

describe('leases', () => {
  const A = 'aaaaaaaa-1';
  const B = 'bbbbbbbb-2';
  test('an app counts while it renews, and stops counting when it closes or crashes', () => {
    let t = 0;
    const leases = createLeases({ now: () => t });
    assert.ok(leases.hold({ id: A, app: 'pokedex' }));
    assert.ok(leases.hold({ id: B, app: 'game' }));
    assert.deepEqual(leases.apps(), ['pokedex', 'game']);
    leases.release(A);
    assert.deepEqual(leases.apps(), ['game']);
    t = LEASE_MS - 1;
    assert.ok(leases.hold({ id: B, app: 'game' }), 'renewed');
    t = LEASE_MS * 2 - 2;
    assert.deepEqual(leases.apps(), ['game']);
    t = LEASE_MS * 2;
    assert.deepEqual(leases.apps(), [], 'crashed: gone by itself');
  });
  test('nonsense is refused, and the list can’t grow without end', () => {
    const leases = createLeases();
    for (const bad of [undefined, {}, { id: 'x', app: 'game' }, { id: A, app: 'other' }, { id: { a: 1 }, app: 'game' }]) assert.equal(leases.hold(bad), false);
    for (let i = 0; i < 100; i++) leases.hold({ id: `lease-${1000 + i}`, app: 'game' });
    assert.equal(leases.apps().length, 32);
  });
  test('only programs on this PC count', () => {
    const from = (remoteAddress, headers = {}) => fromThisPc({ socket: { remoteAddress }, headers });
    assert.ok(from('127.0.0.1') && from('::1') && from('::ffff:127.0.0.1'));
    assert.ok(!from('192.168.1.20'));
    assert.ok(!from('127.0.0.1', { 'x-forwarded-for': '100.64.0.7' }), 'through tailscale serve');
  });
});

describe('sharing the server', () => {
  let mock;
  let dir;
  let base;
  let restarts = 0;
  const servers = [];
  const open = async (desktop) => {
    const app = createApp({ dataDir: fs.mkdtempSync(path.join(dir, 'data-')), catalog: mockCatalog(mock), desktop });
    const s = await new Promise((resolve) => { const x = app.listen(0, '127.0.0.1', () => resolve(x)); });
    servers.push({ s, app });
    return `http://127.0.0.1:${s.address().port}`;
  };
  const apps = async () => (await (await fetch(`${base}/api/desktop/lease`)).json()).apps;
  before(async () => {
    mock = await startMockSources();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-lease-'));
    base = await open({ update: null, version: () => null, restart: () => { restarts++; } });
  });
  after(async () => {
    for (const { s, app } of servers) { s.closeAllConnections(); await new Promise((r) => { s.close(r); }); app.locals.store.close(); }
    await mock.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('the Pokédex closes while the game is open: it waits, and stops the server only after the game', async () => {
    const pokedex = holdLease(base, 'pokedex');
    const game = holdLease(base, 'game');
    await Promise.all([pokedex.ready, game.ready]);
    assert.deepEqual((await apps()).sort(), ['game', 'pokedex'], 'no sign-in needed: the apps themselves ask');
    await pokedex.release();
    let alone = null;
    const waiting = untilAlone(base, { everyMs: 20, quietMs: 60 }).then((r) => { alone = r; });
    await wait(250);
    assert.equal(alone, null, 'still waiting for the game');
    await game.release();
    await waiting;
    assert.equal(alone, true);
  });
  test('nobody else: closing doesn’t wait; reopened meanwhile: the wait is called off', async () => {
    const t = Date.now();
    assert.equal(await untilAlone(base, { quietMs: 60000 }), true);
    assert.ok(Date.now() - t < 1500);
    const other = holdLease(base, 'pokedex');
    await other.ready;
    let back = false;
    setTimeout(() => { back = true; }, 80);
    assert.equal(await untilAlone(base, { everyMs: 20, cancelled: () => back }), false);
    await other.release();
  });
  test('an update asked for from the Pokédex is refused while the game is open', async () => {
    // (the restart needs a signed-in profile: make the owner's)
    const setup = await fetch(`${base}/api/auth/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'secret1' }) });
    const cookie = setup.headers.get('set-cookie').split(';')[0];
    const restart = () => fetch(`${base}/api/desktop/restart`, { method: 'POST', headers: { cookie } });
    const game = holdLease(base, 'game');
    await game.ready;
    const refused = await restart();
    assert.equal(refused.status, 409);
    assert.match((await refused.json()).error, /game is open/);
    await game.release();
    assert.equal((await restart()).status, 200);
    await wait(300);
    assert.equal(restarts, 1);
  });
  test('a server not run by a desktop app has no leases; asking it is harmless', async () => {
    const plain = await open(null);
    assert.equal((await fetch(`${plain}/api/desktop/lease`)).status, 404);
    const lease = holdLease(plain, 'game');
    await lease.ready;
    await lease.release();
    assert.equal(await untilAlone(plain), true);
  });
  test('the server stopped by itself: nothing left to wait for', async () => {
    assert.equal(await untilAlone('http://127.0.0.1:9', { everyMs: 10 }), true);
  });
});

describe('one app at a time starts the server', () => {
  let dir;
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-lock-')); });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = () => path.join(dir, 'starting.lock');

  test('the second waits for the first', async () => {
    const letGo = await claimStart(dir);
    let second = null;
    const waiting = claimStart(dir, { everyMs: 10 }).then((r) => { second = r; });
    await wait(80);
    assert.equal(second, null);
    letGo();
    await waiting;
    letGo(); // (letting go twice doesn't take the lock from the one who has it now)
    assert.ok(fs.existsSync(file()));
    second();
    assert.ok(!fs.existsSync(file()));
  });
  test('a lock left by a crash is taken over', async () => {
    const child = spawn(process.execPath, ['-e', '']);
    await new Promise((r) => { child.on('exit', r); });
    fs.writeFileSync(file(), JSON.stringify({ pid: child.pid, id: 'gone' }));
    (await claimStart(dir, { everyMs: 10 }))();
    fs.writeFileSync(file(), JSON.stringify({ pid: process.pid, id: 'very old' }));
    fs.utimesSync(file(), new Date(0), new Date(0));
    (await claimStart(dir, { everyMs: 10 }))();
    assert.ok(!fs.existsSync(file()));
  });
  test('a folder that can’t be written doesn’t stop the app', async () => {
    (await claimStart(path.join(dir, 'missing')))();
  });
});
