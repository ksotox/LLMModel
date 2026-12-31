// Drives the real Windows game, start to finish: a first start without a Pokédex (its own collection),
// signing in, the Sanctuary, pausing, a battle, full screen, a second start, quitting, coming back, and
// closing while the Pokédex still uses its server. The online sources are the tests' stand-ins.
//
//   npm test   (in apps/windows, after npm ci there and in the project's main folder; Linux needs xvfb-run)
//   SHOTS=<folder> keeps screenshots; GAME_EXE=<file> plays the installed game (test/installer.js)

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { holdLease, isUp } from '../../../desktop/launcher.mjs';
import { startMockSources } from '../../../tests/helpers/mock-sources.js';
import { FOLDER, OWN_PORT } from '../lib/find.js';

const require = createRequire(import.meta.url);
const { _electron } = createRequire(new URL('../../../package.json', import.meta.url))('playwright');
const electronPath = process.env.GAME_EXE || require('electron');
// (Without a slash at the end: on Windows Playwright quotes it for a command line, where \" isn't the end.)
const APP = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const url = `http://127.0.0.1:${OWN_PORT}`;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const step = (text) => console.log(`• ${text}`);
const until = async (what, check, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await check()) return;
  throw new Error(`Timed out: ${what}`);
};
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }); };

assert.equal(await isUp(url), false, `something already answers on port ${OWN_PORT}`);
const local = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-windows-'));
const mock = await startMockSources();
const env = {
  ...process.env, POKEDEX_LOCAL: local,
  TCGDEX_URL: mock.tcgdexUrl, TCGDEX_JA_URL: mock.tcgdexJaUrl, PTCG_DATA_URL: mock.ptcgUrl, TCGCSV_URL: mock.tcgcsvUrl, FX_URL: mock.fxUrl,
  MODELS3D_INDEX_URL: mock.models3dIndexUrl, MODELS3D_ASSET_PREFIX: mock.models3dAssetPrefix, MODELS3D_BACKUP_URL: mock.models3dBackupUrl, MODELS3D_BACKUP_FILES: mock.models3dBackupFiles,
};
// (The test machines have no graphics card: Chromium draws in software when told it may. And Linux's
// Chromium refuses to run as root with its sandbox, which is how containers run it.)
const args = [...(process.env.GAME_EXE ? [] : [APP]), '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.platform === 'linux' ? ['--no-sandbox', '--use-angle=swiftshader'] : [])];
const errors = [];
const launch = async () => {
  const app = await _electron.launch({ executablePath: electronPath, args, env, timeout: 60000 });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForURL(`${url}/game.html*`, { timeout: 60000 });
  return { app, page, gone: new Promise((r) => { app.process().once('exit', r); }) };
};
const frames = (page) => page.evaluate(async () => (await import('/js/game/session.js')).framesDrawn());

let game;
try {
  const t0 = Date.now();
  game = await launch();
  let { app, page } = game;
  step(`first start: its own collection, server up and page loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  assert.ok(fs.existsSync(path.join(local, FOLDER, 'data', 'collection.db')));

  assert.deepEqual(await page.evaluate(() => ({ node: typeof require + typeof process + typeof module, bridge: Object.keys(window.gameWindow) })),
    { node: 'undefinedundefinedundefined', bridge: ['quit', 'about', 'onUpdate'] });
  const popups = await page.evaluate(() => [window.open('file:///etc/passwd'), window.open('http://127.0.0.1:1/')].map(Boolean));
  assert.deepEqual(popups, [false, false]);
  step('the page is sandboxed, and can’t open files or other servers');

  await page.getByLabel('Username').fill('ash');
  await page.getByLabel(/^Password/).fill('pikachu1');
  await page.getByRole('button', { name: 'Create my profile' }).click();
  await page.getByRole('link', { name: /Sanctuary/ }).first().waitFor();
  await page.getByText('Your Pokédex is empty').waitFor();
  await page.evaluate(async () => {
    const form = new FormData();
    form.append('cards', JSON.stringify(['Pikachu', 'Voltorb', 'Snorlax'].map((name) => ({ name }))));
    const res = await fetch('/api/cards', { method: 'POST', body: form });
    if (!res.ok) throw new Error(await res.text());
  });
  await page.reload();
  await page.getByText('3 different cards').waitFor();
  await page.getByText(`Version ${JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version}`).waitFor();
  await shot(page, 'title');
  step('profile made, three cards added, the title shows them');

  await page.getByRole('link', { name: /^Sanctuary/ }).click();
  await page.locator('#loading').waitFor({ state: 'visible' });
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 180000 });
  assert.ok(await frames(page) >= 3, 'the world is on the screen when the loading screen goes');
  await page.keyboard.press('Escape');
  await page.locator('#pause').waitFor({ state: 'visible' });
  await wait(300);
  const still = await frames(page);
  await wait(1500);
  assert.equal(await frames(page), still, 'nothing is drawn while paused');
  await shot(page, 'paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  await until('drawing again', async () => (await frames(page)) > still, 60000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back to the title' }).click();
  await page.getByRole('link', { name: /PokéBattles/ }).waitFor();
  step('the Sanctuary: loading screen, pause (nothing drawn), resume, back to the title');

  // What a graphics driver restarting does to the page.
  await page.getByRole('link', { name: /^Sanctuary/ }).click();
  await until('the Sanctuary again', async () => (await frames(page)) >= 3 && !(await page.locator('#loading').isVisible()), 180000);
  await Promise.all([
    page.waitForEvent('load', { timeout: 60000 }),
    page.evaluate(() => document.querySelector('.sanc canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()),
  ]);
  await until('the Sanctuary after the graphics restarted', async () => (await frames(page)) >= 3 && !(await page.locator('#loading').isVisible()), 180000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back to the title' }).click();
  step('the graphics card gives up: the Sanctuary comes back by itself');

  await page.getByRole('link', { name: /PokéBattles/ }).click();
  await page.locator('.bt-tile', { hasText: 'Pikachu' }).click();
  await page.locator('.bt-tile', { hasText: 'Voltorb' }).click();
  await page.getByRole('button', { name: '⚔ Battle!' }).click({ timeout: 30000 });
  await page.locator('.bt-arena canvas').first().waitFor({ timeout: 120000 });
  await until('the battle’s first frame', async () => (await frames(page)) > 0, 120000);
  await page.keyboard.press('Escape');
  await page.locator('#pause').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Back to the title' }).click();
  await page.getByRole('link', { name: /PokéBattles/ }).waitFor();
  step('a battle starts, pauses and is left');

  const full = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
  if (process.platform === 'win32') { // (a virtual Linux screen has no window manager to do it)
    const before = await full();
    // (A key the window itself handles: sent as the system would, not to the page.)
    const f11 = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' }));
    await f11();
    await until('F11', async () => (await full()) !== before);
    await f11();
    await until('F11 again', async () => (await full()) === before);
    step(`F11 switches full screen (it opened ${before ? 'full screen' : 'in a window'})`);
  }

  const second = spawn(electronPath, args, { env, stdio: 'ignore' });
  await new Promise((r) => { second.once('exit', r); });
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  step('started a second time: the one that’s open comes forward');

  await page.getByRole('button', { name: /^Quit/ }).click();
  await game.gone;
  assert.equal(await isUp(url), false);
  step('Quit: the window and its server are gone');

  game = await launch();
  ({ app, page } = game);
  await page.getByText('3 different cards').waitFor();
  step('opened again: still signed in, the cards are there');
  const pokedex = holdLease(url, 'pokedex'); // (the Pokédex, opened beside it, uses the same server)
  await pokedex.ready;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
  await wait(4000);
  assert.ok(await isUp(url), 'the Pokédex still has its server');
  await pokedex.release();
  await until('the server to stop', async () => !(await isUp(url)), 40000);
  await game.gone;
  step('closed while the Pokédex was open: its server stayed until it closed too');

  assert.deepEqual(errors, []);
  console.log('\nWindows game walkthrough passed');
} catch (err) {
  console.error(err);
  const page = game?.app.windows()[0];
  if (page && process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'failure.png') }).catch(() => {});
  try { console.error(`--- game.log\n${fs.readFileSync(path.join(local, FOLDER, 'game.log'), 'utf8').slice(-4000)}`); } catch { /* no log */ }
  console.error('page errors:', errors);
  game?.app.process().kill();
  process.exitCode = 1;
} finally {
  await mock.close();
  await wait(500);
  fs.rmSync(local, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
process.exit();
