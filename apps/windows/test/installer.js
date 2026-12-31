// Installs the real installer on this Windows PC (quietly, in a temporary folder), plays the installed
// game from start to finish (run.js), lets it update itself to a made-up newer version, uninstalls it, and
// checks that the collection is still there.
//
//   npm run dist, then npm run test:installer      (CI does; it won't run where the game is already in use)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_NAME } from '../../../public/js/game/name.js';
import { FOLDER } from '../lib/find.js';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'));
const step = (text) => console.log(`■ ${text}`);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

if (process.platform !== 'win32') throw new Error('The installer is for Windows.');
const home = path.join(process.env.LOCALAPPDATA, FOLDER);
if (fs.existsSync(home)) throw new Error(`${home} exists: the game is used on this PC, and this test would touch it.`);
const setup = path.join(HERE, 'out', `Anthropomorphic-Setup-${version}.exe`);
const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'game-installed-')), 'Anthropomorphic');
const exe = path.join(dir, 'Anthropomorphic.exe');
const shortcut = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${GAME_NAME}.lnk`);

/** Windows' own list of installed programs, for this user. */
function listed() {
  const out = spawnSync('powershell', ['-NoProfile', '-Command',
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Where-Object { $_.UninstallString -like '*Anthrop*' } | ForEach-Object { $_.DisplayName + '|' + $_.DisplayVersion }"], { encoding: 'utf8' });
  return out.stdout.trim();
}

const t0 = Date.now();
// (/D must come last and unquoted, however long the path: NSIS reads the rest of the line.)
const installed = spawnSync(`"${setup}" /S /currentuser /D=${dir}`, { shell: true, stdio: 'inherit' });
assert.equal(installed.status, 0, 'the installer finished');
assert.ok(fs.existsSync(exe), `${exe} is there`);
assert.ok(fs.existsSync(shortcut), 'it is in the Start menu');
assert.equal(listed(), `${GAME_NAME}|${version}`, 'Windows lists it among the installed apps');
step(`installed in ${((Date.now() - t0) / 1000).toFixed(0)} s (${(fs.statSync(setup).size / 1e6).toFixed(0)} MB installer)`);

const played = spawnSync(process.execPath, [path.join(HERE, 'test', 'run.js')], { stdio: 'inherit', env: { ...process.env, GAME_EXE: exe } });
assert.equal(played.status, 0, 'the installed game plays');

// A newer version, offered by a server of our own the way GitHub offers a release.
const NEXT = '99.0.0';
const next = path.join(HERE, 'out', 'next');
const built = spawnSync('npx', ['electron-builder', '--config', 'builder.config.mjs', '--win', '--publish', 'never', `-c.extraMetadata.version=${NEXT}`, '-c.directories.output=out/next'], { cwd: HERE, shell: true, stdio: 'inherit' });
assert.equal(built.status, 0, 'a newer version was built');
const shop = http.createServer((req, res) => {
  const file = path.join(next, path.basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-length': fs.statSync(file).size });
  return fs.createReadStream(file).pipe(res);
});
await new Promise((r) => { shop.listen(0, '127.0.0.1', r); });
const { _electron } = createRequire(new URL('../../../package.json', import.meta.url))('playwright');
const local = fs.mkdtempSync(path.join(os.tmpdir(), 'game-update-'));
const app = await _electron.launch({ executablePath: exe, args: ['--enable-unsafe-swiftshader'], env: { ...process.env, POKEDEX_LOCAL: local, GAME_UPDATES: `http://127.0.0.1:${shop.address().port}` }, timeout: 60000 });
const gameLog = () => { try { return fs.readFileSync(path.join(local, FOLDER, 'game.log'), 'utf8'); } catch { return ''; } };
for (let i = 0; i < 240 && !gameLog().includes(`version ${NEXT} is ready`); i++) await wait(500);
assert.ok(gameLog().includes(`version ${NEXT} is ready`), `the update downloaded:\n${gameLog()}`);
assert.equal(listed(), `${GAME_NAME}|${version}`, 'nothing is installed while the game is open');
const page = await app.firstWindow();
await page.waitForFunction(() => Boolean(window.gameWindow), null, { timeout: 60000 });
await page.evaluate(() => window.gameWindow.quit()).catch(() => {}); // (the window may be gone before it answers)
for (let i = 0; i < 240 && listed() !== `${GAME_NAME}|${NEXT}`; i++) await wait(500);
assert.equal(listed(), `${GAME_NAME}|${NEXT}`, `it installed when the game closed:\n${gameLog()}`);
for (let i = 0; i < 60 && !(fs.existsSync(exe) && fs.existsSync(shortcut)); i++) await wait(500);
assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'resources', 'app', 'package.json'), 'utf8')).version, NEXT, 'in the same folder');
assert.ok(fs.existsSync(shortcut), 'its shortcut is still there');
shop.closeAllConnections();
shop.close();
step(`updated itself from ${version} to ${NEXT} when it closed`);

fs.mkdirSync(path.join(home, 'data'), { recursive: true });
fs.writeFileSync(path.join(home, 'data', 'collection.db'), 'your cards');
const uninstaller = fs.readdirSync(dir).find((f) => /^uninstall.*\.exe$/i.test(f));
assert.ok(uninstaller, 'it comes with an uninstaller');
spawnSync(path.join(dir, uninstaller), ['/S', '/currentuser'], { stdio: 'inherit' });
// (It goes on from a copy of itself, so it can delete its own file.)
for (let i = 0; i < 120 && (fs.existsSync(exe) || fs.existsSync(shortcut) || listed()); i++) await wait(500);
assert.ok(!fs.existsSync(exe), 'the game is gone');
assert.ok(!fs.existsSync(shortcut), 'its shortcut too');
assert.equal(listed(), '');
assert.equal(fs.readFileSync(path.join(home, 'data', 'collection.db'), 'utf8'), 'your cards');
step('uninstalled: the collection is untouched');
fs.rmSync(home, { recursive: true, force: true });
console.log('\nInstaller test passed');
process.exit();
