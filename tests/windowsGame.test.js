// The Windows game's own logic (apps/windows/lib), without Electron: finding the Pokédex, sharing or
// starting its server, the window's place, and where its pages may go.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { codeFor, findPokedex, FOLDER, OWN_PORT } from '../apps/windows/lib/find.js';
import { connect } from '../apps/windows/lib/server.js';
import { EventEmitter } from 'node:events';
import { watchUpdates } from '../apps/windows/lib/updates.js';
import { runtimePackages, wanted } from '../apps/windows/build/stage.mjs';
import { MIN, placeWindow, whereTo, windowKey } from '../apps/windows/lib/window.js';
import { claimStart, holdLease, isUp, startServer, waitUntilUp } from '../desktop/launcher.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

describe('finding your Pokédex', () => {
  const defaults = { appDir: '/home/me/LLMModel-main', port: 3000 };
  const find = (files) => findPokedex({ local: '/local', defaults, read: (f) => files[f.replaceAll('\\', '/')] ?? null, join: path.posix.join });
  const config = '/local/Pokedex/config.json';

  test('installed: its folder, data and port, from the launcher’s settings', () => {
    assert.deepEqual(find({ [config]: '\uFEFF{"appDir":"/apps/pokedex","port":3100}', '/apps/pokedex/package.json': '{}' }),
      { kind: 'installed', appDir: '/apps/pokedex', dataDir: '/apps/pokedex/data', port: 3100, launcherDir: '/local/Pokedex' });
    const usual = find({ [config]: 'not json', '/home/me/LLMModel-main/package.json': '{}' });
    assert.equal(usual.appDir, defaults.appDir, 'damaged settings: the launcher’s defaults, as it does itself');
    assert.equal(usual.port, 3000);
  });
  test('running elsewhere: that one', () => {
    assert.deepEqual(find({ [config]: '{"remoteUrl":"https://pokedex.tail1.ts.net/"}' }), { kind: 'remote', url: 'https://pokedex.tail1.ts.net' });
  });
  test('none: a collection of the game’s own, apart from any Pokédex installed later', () => {
    const own = { kind: 'own', dataDir: `/local/${FOLDER}/data`, port: OWN_PORT };
    assert.deepEqual(find({}), own);
    assert.deepEqual(find({ [config]: '{"appDir":"/gone"}' }), own, 'uninstalled: its settings alone don’t count');
    assert.notEqual(OWN_PORT, defaults.port);
  });
  test('the installed Pokédex’s own code runs on its data, unless it’s from before the game', () => {
    const target = { kind: 'installed', appDir: '/app' };
    const has = (...files) => (f) => files.includes(f);
    const run = (exists, t = target) => codeFor(t, { ownCode: '/game', exists, join: path.posix.join });
    assert.equal(run(has('/app/public/game.html', '/app/node_modules/express/package.json')), '/app');
    assert.equal(run(has('/app/node_modules/express/package.json')), '/game');
    assert.equal(run(has('/app/public/game.html')), '/game');
    assert.equal(run(() => true, { kind: 'own' }), '/game');
  });
});

describe('the server, shared', () => {
  let dir;
  const log = () => {};
  const target = async () => {
    const launcherDir = fs.mkdtempSync(path.join(dir, 'launcher-'));
    // (This project stands in for the installed app; the data goes to a folder of the test's.)
    return { kind: 'installed', appDir: ROOT, dataDir: fs.mkdtempSync(path.join(dir, 'data-')), port: await freePort(), launcherDir };
  };
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-game-')); });
  after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

  test('starts it on your collection, this PC only; closing the game stops it', { timeout: 60000 }, async () => {
    const t = await target();
    const link = await connect(t, { log });
    assert.ok(link.started);
    assert.ok((await fetch(`${link.url}/game.html`)).ok);
    assert.ok(fs.existsSync(path.join(t.dataDir, 'collection.db')));
    const lan = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal);
    if (lan) assert.equal(await isUp(`http://${lan.address}:${t.port}`, { timeoutMs: 1500 }), false, 'not on the network');
    assert.equal(await link.leave(), true);
    assert.equal(await isUp(link.url), false);
    assert.ok(!fs.existsSync(path.join(t.launcherDir, 'starting.lock')));
  });

  test('the Pokédex opened meanwhile: the game closes, the server stays until the Pokédex closes too', { timeout: 60000 }, async () => {
    const t = await target();
    const link = await connect(t, { log, alone: { everyMs: 30, quietMs: 60 } });
    const pokedex = holdLease(link.url, 'pokedex');
    await pokedex.ready;
    let left = null;
    const leaving = link.leave().then((r) => { left = r; });
    await wait(300);
    assert.equal(left, null);
    assert.ok(await isUp(link.url));
    await pokedex.release();
    await leaving;
    assert.equal(left, true);
    assert.equal(await isUp(link.url), false);
  });

  test('already running: shares it, leaves it running, and notices when it goes', { timeout: 60000 }, async () => {
    const t = await target();
    const first = await connect(t, { log }); // (as the Pokédex would have started it)
    let lost = 0;
    const second = await connect(t, { log, watchMs: 50, onLost: () => { lost++; } });
    assert.equal(second.started, false);
    const third = await connect(t, { log });
    await third.leave();
    assert.ok(await isUp(first.url), 'closing the game left it running');
    await first.stop();
    for (let i = 0; i < 100 && !lost; i++) await wait(50);
    assert.equal(lost, 1);
    const again = await connect(t, { log });
    assert.ok(again.started, 'so it can be started again');
    await again.stop();
  });

  test('waits while the Pokédex is starting or updating', { timeout: 60000 }, async () => {
    const t = await target();
    const letGo = await claimStart(t.launcherDir);
    let link = null;
    const connecting = connect(t, { log }).then((l) => { link = l; });
    await wait(700);
    assert.equal(link, null);
    assert.ok(!fs.existsSync(path.join(t.dataDir, 'collection.db')), 'the collection isn’t touched');
    letGo();
    await connecting;
    await link.stop();
  });

  test('the app that started the server crashed: it stops by itself, once nobody else uses it', { timeout: 60000 }, async () => {
    const t = await target();
    const log = () => {};
    const child = startServer({ appDir: ROOT, port: t.port, log, env: { DATA_DIR: t.dataDir, HOST: '127.0.0.1' } });
    const url = `http://127.0.0.1:${t.port}`;
    assert.ok(await waitUntilUp(url, { child }));
    const other = holdLease(url, 'pokedex');
    await other.ready;
    child.disconnect(); // (what the server sees when its app is gone)
    await wait(2500);
    assert.ok(await isUp(url), 'the Pokédex still uses it');
    await other.release();
    await new Promise((r) => { child.once('exit', r); });
    assert.equal(child.exitCode, 0);
  });

  test('says what’s wrong when it can’t', { timeout: 60000 }, async () => {
    const t = await target();
    const other = net.createServer((s) => s.destroy()).listen(t.port, '127.0.0.1');
    await assert.rejects(connect(t, { log }), /another program may be using port/i);
    other.close();
    await assert.rejects(connect({ kind: 'remote', url: 'http://127.0.0.1:9' }, { log }), /isn’t answering/);
  });
});

describe('the installed game', () => {
  test('a new version downloads quietly and waits for the game to close', async () => {
    const updater = Object.assign(new EventEmitter(), { asked: 0, checkForUpdates: async () => { updater.asked++; } });
    const said = [];
    const ready = [];
    const updates = watchUpdates(updater, { log: (t) => said.push(t), onReady: (v) => ready.push(v), everyMs: 20 });
    assert.ok(updater.autoDownload && updater.autoInstallOnAppQuit);
    updater.emit('error', new Error('no connection\nlots of detail')); // (an unheard error would end the game)
    assert.deepEqual(said, ['couldn\'t look for a new version: no connection']);
    await wait(60);
    assert.ok(updater.asked > 1, 'asks again later');
    updater.emit('update-downloaded', { version: '1.2.0' });
    assert.equal(updates.ready, '1.2.0');
    assert.deepEqual(ready, ['1.2.0']);
    const { asked } = updater;
    await wait(60);
    assert.equal(updater.asked, asked, 'nothing more to look for');
    updates.stop();
  });

  test('ships what the server and the pages load, not everything the packages bring', () => {
    const names = runtimePackages(JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')));
    assert.ok(names.includes('node_modules/express') && names.includes('node_modules/three'));
    assert.ok(!names.some((n) => /playwright|sharp|gltf-transform/.test(n)));
    for (const file of ['three/build/three.module.js', 'three/build/three.core.js', 'three/build/three.cjs', 'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm',
      'onnxruntime-web/dist/ort.webgpu.min.mjs', 'onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'express/index.js']) assert.ok(wanted(file), file);
    for (const file of ['three/src/Three.js', 'three/build/three.webgpu.js', 'onnxruntime-web/dist/ort.all.js', 'onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm', 'x/y.js.map', 'tesseract.js-core/tesseract-core.wasm']) assert.ok(!wanted(file), file);
  });
});

describe('the window', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }, { workArea: { x: 1920, y: 0, width: 2560, height: 1400 } }];
  test('opens full screen the first time, then as you left it', () => {
    assert.deepEqual(placeWindow(null, displays), { width: 1280, height: 800, maximized: false, fullScreen: true });
    const left = { x: 2000, y: 40, width: 1600, height: 900, maximized: true, fullScreen: false };
    assert.deepEqual(placeWindow(left, displays), left);
  });
  test('never on a monitor that’s gone, nor too small', () => {
    const p = placeWindow({ x: 2000, y: 40, width: 100, height: 100 }, [displays[0]]);
    assert.equal(p.x, undefined);
    assert.deepEqual([p.width, p.height], [MIN.width, MIN.height]);
    assert.equal(placeWindow({ x: 'a', y: null, width: NaN }, displays).width, 1280);
  });
  test('pages stay on the game’s server', () => {
    const home = 'http://127.0.0.1:3417';
    assert.equal(whereTo(`${home}/#/add`, home), 'stay');
    assert.equal(whereTo('https://www.tcgplayer.com/x', home), 'browser');
    for (const bad of ['http://127.0.0.1:3000/', 'file:///C:/Windows', 'javascript:alert(1)', 'ms-settings:', 'nonsense', `${home}.evil.com/`]) assert.equal(whereTo(bad, home), 'refuse', bad);
  });
  test('F11 and Alt+Enter: full screen', () => {
    const key = (key, more = {}) => windowKey({ type: 'keyDown', key, alt: false, control: false, meta: false, isAutoRepeat: false, ...more });
    assert.equal(key('F11'), 'fullscreen');
    assert.equal(key('Enter', { alt: true }), 'fullscreen');
    assert.equal(key('Enter'), null);
    assert.equal(key('F11', { isAutoRepeat: true }), null);
    assert.equal(key('F11', { type: 'keyUp' }), null);
  });
});
