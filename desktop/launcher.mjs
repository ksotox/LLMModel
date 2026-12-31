// Pokédex desktop launcher, started by Pokedex.exe (see desktop/install.ps1). Each time it opens:
//  1. It asks GitHub for the newest commit on the branch. If the app folder holds an older version
//     (or none), it downloads that commit, unpacks it next to the app folder, installs its packages
//     (or reuses the old ones when package-lock.json didn't change), moves the collection (data/)
//     across and swaps the folders. The code it replaced is kept as "<folder>.previous".
//  2. It starts the server and waits until it answers. A new version that doesn't start is rolled
//     back to the previous one, collection included.
//  3. It opens the app in its own window (Edge or Chrome "app" mode); closing the window stops
//     the server.
//  4. While the app is open it checks GitHub every 30 minutes and tells the app about a new
//     version, which offers "Restart to update".
//  5. If the optional pre-grading service has been set up (scripts/grading-setup.ps1), it starts
//     it too, on 127.0.0.1 only, and stops it with the app. Without Python nothing changes: the
//     app shows pre-grading as offline. Its setup (.venv-grading, third_party/viridian) is carried
//     across updates like the collection.
//  6. The Windows game (apps/windows) can use the same server. Each app holds a "lease" on it while
//     it's open (/api/desktop/lease), so closing one never stops the server under the other. A lock
//     file here (starting.lock) keeps the game from starting the server in the middle of an update.
// Everything is logged to launcher.log next to this file.
//
// Two other ways to run it (both set in config.json):
//  - "remoteUrl": the desktop app opens your Pokédex running elsewhere (the free cloud server, see
//    scripts/cloud-setup.sh) instead of starting one on this PC. Nothing is downloaded or started.
//  - --server (or "mode": "server"): no window, for an always-on Linux server. Updates are installed
//    as soon as they're found (with the same backup and rollback), the server is restarted if it
//    stops, and the collection gets a nightly backup in <app folder>.backups/.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USER_AGENT = 'pokedex-collection-desktop/1.0 (+https://github.com/ksotox/LLMModel)';
const VERSION_FILE = '.pokedex-version';

export const DEFAULTS = {
  repo: 'ksotox/LLMModel',
  branch: 'main',
  appDir: path.join(process.env.USERPROFILE ?? process.env.HOME ?? HERE, 'LLMModel-main'),
  port: 3000,
  git: 'https://github.com',
  api: 'https://api.github.com',
  codeload: 'https://codeload.github.com',
  checkEveryMinutes: 30,
  startGrading: true, // start the pre-grading service when it's set up ("startGrading": false in config.json to stop that)
  gradingPort: 8765,
};

// Folders inside the app folder that aren't part of the code and must survive an update: the
// optional pre-grading setup. (The collection, data/, is handled separately and more carefully.)
export const KEEP_ACROSS_UPDATES = ['.venv-grading', path.join('third_party', 'viridian')];

export function loadConfig(dir = HERE) {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8').replace(/^\uFEFF/, '')) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function makeLogger(file) {
  try {
    if (fs.statSync(file).size > 1024 * 1024) fs.rmSync(file); // keep the log small
  } catch { /* no log yet */ }
  return (...parts) => {
    const line = `${new Date().toISOString()} ${parts.join(' ')}\n`;
    try { fs.appendFileSync(file, line); } catch { /* logging must never stop the app */ }
    if (process.stdout.isTTY) process.stdout.write(line);
  };
}

// ---------------------------------------------------------------------------
// GitHub

/**
 * The newest commit on the branch: { sha, message, date }. The commit id comes from the same
 * address `git` uses (no API rate limit); the API, limited to 60 requests an hour per address,
 * only adds the commit message for the update banner, so its failure doesn't matter.
 */
export async function latestCommit({ git, api, repo, branch }) {
  const res = await fetch(`${git}/${repo}.git/info/refs?service=git-upload-pack`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const escaped = branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sha = (await res.text()).match(new RegExp(`([0-9a-f]{40}) refs/heads/${escaped}(?![\\w/.-])`))?.[1];
  if (!sha) throw new Error(`GitHub has no branch "${branch}"`);
  try {
    const info = await fetch(`${api}/repos/${repo}/commits/${sha}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10000),
    });
    const body = info.ok ? await info.json() : null;
    return { sha, message: String(body?.commit?.message ?? '').split('\n')[0], date: body?.commit?.committer?.date ?? null };
  } catch {
    return { sha, message: '', date: null };
  }
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// ---------------------------------------------------------------------------
// Unpacking GitHub's zip (stored or deflated entries), without the top folder it adds.

export function unzip(zip, destDir) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });
  let files = 0;
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('damaged zip file');
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    const rel = name.split('/').slice(1).join('/'); // drop "LLMModel-<sha>/"
    if (!rel) continue;
    const target = path.resolve(root, rel);
    if (!target.startsWith(root + path.sep)) throw new Error(`unsafe path in zip: ${name}`);
    if (name.endsWith('/')) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + size);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error(`unsupported zip compression ${method} for ${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    files++;
  }
  return files;
}

// ---------------------------------------------------------------------------
// Installing a version

export function installedVersion(appDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(appDir, VERSION_FILE), 'utf8'));
  } catch {
    return null;
  }
}

const fileHash = (file) => {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
};

function run(cmd, args, cwd, log) {
  return new Promise((resolve, reject) => {
    const win = process.platform === 'win32';
    const child = spawn(win ? `${cmd}.cmd` : cmd, args, { cwd, shell: win, windowsHide: true });
    child.stdout.on('data', (d) => log(String(d).trimEnd()));
    child.stderr.on('data', (d) => log(String(d).trimEnd()));
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} failed (exit ${code})`))));
  });
}

/** Packages for the new version: the old ones when the lock file is the same, else a clean install. */
async function installPackages(newDir, oldDir, log, { npm = run } = {}) {
  const same = oldDir && fileHash(path.join(newDir, 'package-lock.json')) === fileHash(path.join(oldDir, 'package-lock.json'));
  if (same && fs.existsSync(path.join(oldDir, 'node_modules'))) {
    // Copied, not moved, so the previous version still works if this one has to be rolled back.
    log('packages unchanged: copying them from the current version');
    fs.cpSync(path.join(oldDir, 'node_modules'), path.join(newDir, 'node_modules'), { recursive: true });
    return 'copied';
  }
  log('installing packages (npm ci)…');
  await npm('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], newDir, log);
  return 'installed';
}

/** A folder whose packages are missing (e.g. copied by hand) gets them installed before it starts. */
export async function ensurePackages(appDir, log, { npm = run } = {}) {
  if (fs.existsSync(path.join(appDir, 'node_modules', 'express'))) return false;
  log('packages missing: installing them (npm ci)…');
  await npm('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], appDir, log);
  return true;
}

const rmrf = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/**
 * Bring the app folder up to `latest`. Returns { updated, from, to } (updated: false when it was
 * already current). Throws, leaving the current folder untouched, when anything before the swap fails.
 */
export async function update({ appDir, repo, codeload, latest, log, selfDir = null, npm }) {
  const current = installedVersion(appDir);
  if (current?.sha === latest.sha && fs.existsSync(path.join(appDir, 'package.json'))) return { updated: false, to: latest.sha };
  log(`updating ${current?.sha?.slice(0, 7) ?? '(unversioned)'} → ${latest.sha.slice(0, 7)}: ${latest.message}`);

  const staging = `${appDir}.new`;
  rmrf(staging);
  const zip = await download(`${codeload}/${repo}/zip/${latest.sha}`);
  const files = unzip(zip, staging);
  if (!fs.existsSync(path.join(staging, 'package.json'))) throw new Error('the download has no package.json');
  log(`unpacked ${files} files`);
  const hadApp = fs.existsSync(path.join(appDir, 'package.json'));
  await installPackages(staging, hadApp ? appDir : null, log, { npm });
  fs.writeFileSync(path.join(staging, VERSION_FILE), JSON.stringify({ ...latest, installedAt: new Date().toISOString() }, null, 2));

  // Swap: the current folder becomes .previous, its collection moves into the new one.
  const previous = `${appDir}.previous`;
  backupCollection(appDir, log);
  if (fs.existsSync(appDir)) {
    setAsideCollection(previous, log); // never delete a collection along with old code
    rmrf(previous);
    fs.renameSync(appDir, previous);
  }
  try {
    fs.renameSync(staging, appDir);
  } catch (err) {
    if (fs.existsSync(previous) && !fs.existsSync(appDir)) fs.renameSync(previous, appDir);
    throw new Error(`could not replace ${appDir} (is it open in another program?): ${err.message}`);
  }
  if (fs.existsSync(path.join(previous, 'data'))) {
    try {
      await renameWithRetry(path.join(previous, 'data'), path.join(appDir, 'data'));
    } catch (err) {
      // The collection couldn't move (a file is locked): put the old version back, untouched.
      rmrf(staging);
      fs.renameSync(appDir, staging);
      fs.renameSync(previous, appDir);
      throw new Error(`could not move the collection into the new version, kept the current one: ${err.message}`);
    }
  }

  carryOver(previous, appDir, log);

  // The launcher updates itself too, from the next start.
  const nextLauncher = path.join(appDir, 'desktop', 'launcher.mjs');
  if (selfDir && fs.existsSync(nextLauncher)) fs.copyFileSync(nextLauncher, path.join(selfDir, 'launcher.mjs'));
  log(`updated to ${latest.sha.slice(0, 7)}`);
  return { updated: true, from: current?.sha ?? null, to: latest.sha };
}

/** Move the optional pre-grading setup from one app folder to another. Never fatal: it can be set up again. */
function carryOver(from, to, log) {
  for (const rel of KEEP_ACROSS_UPDATES) {
    const src = path.join(from, rel);
    const dest = path.join(to, rel);
    if (!fs.existsSync(src) || fs.existsSync(dest)) continue;
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(src, dest);
    } catch (err) {
      log(`couldn't keep ${rel} (run scripts\\grading-setup.ps1 again to restore pre-grading): ${err.message}`);
    }
  }
}

/** Windows can lock a file for a moment (antivirus scans): retry a rename for a few seconds. */
async function renameWithRetry(from, to, { tries = 10, delayMs = 500 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (i >= tries || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

/** A collection found in an old .previous folder is moved to a "rescued" folder, never deleted. */
function setAsideCollection(previous, log) {
  const data = path.join(previous, 'data');
  if (!fs.existsSync(data)) return;
  const rescued = `${previous.replace(/\.previous$/, '')}.rescued-data-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.renameSync(data, rescued);
  log(`found a collection left in ${previous}: kept it in ${rescued}`);
}

/** Before each update, a copy of the collection database (the last 10 are kept). */
export function backupCollection(appDir, log, { keep = 10 } = {}) {
  const db = path.join(appDir, 'data', 'collection.db');
  if (!fs.existsSync(db)) return null;
  const dir = `${appDir}.backups`;
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(db + ext)) fs.copyFileSync(db + ext, path.join(dir, `collection-${stamp}.db${ext}`));
  }
  const old = fs.readdirSync(dir).filter((f) => /^collection-.*\.db$/.test(f)).sort().reverse().slice(keep);
  for (const f of old) for (const ext of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, f + ext), { force: true });
  log(`backed up the collection to ${dir}`);
  return path.join(dir, `collection-${stamp}.db`);
}

/** Put the previous version back (with the collection) after a failed update. */
export function rollback({ appDir, log }) {
  const previous = `${appDir}.previous`;
  if (!fs.existsSync(path.join(previous, 'package.json'))) return false;
  const failed = `${appDir}.failed`;
  rmrf(failed);
  fs.renameSync(appDir, failed);
  if (fs.existsSync(path.join(failed, 'data'))) fs.renameSync(path.join(failed, 'data'), path.join(previous, 'data'));
  carryOver(failed, previous, log);
  fs.renameSync(previous, appDir);
  log(`rolled back to ${installedVersion(appDir)?.sha?.slice(0, 7) ?? 'the previous version'}; the failed one is in ${failed}`);
  return true;
}

// ---------------------------------------------------------------------------
// Server and window

export async function isUp(url, { timeoutMs = 3000 } = {}) {
  try {
    const res = await fetch(`${url}/api/meta`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function waitUntilUp(url, { timeoutMs = 60000, child = null } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (child && child.exitCode != null) return false;
    if (await isUp(url)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/** Start the server in `appDir`. `env`: more settings for it (the Windows game adds its own). */
export function startServer({ appDir, port, log, env = {} }) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), POKEDEX_DESKTOP: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  child.stdout.on('data', (d) => log('[server]', String(d).trimEnd()));
  child.stderr.on('data', (d) => log('[server]', String(d).trimEnd()));
  child.on('exit', (code) => log(`server stopped (exit ${code})`));
  return child;
}

export function stopServer(child, { timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    if (!child || child.exitCode != null) return resolve();
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try {
      child.send({ type: 'shutdown' }); // lets the server close the database cleanly
    } catch {
      child.kill();
    }
  });
}

// ---------------------------------------------------------------------------
// Sharing the server with the Windows game (also used by apps/windows)

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // (there, but not ours)
  }
};

/**
 * Wait for your turn to start (or update) the server, then hold it: only one app at a time may. Returns
 * a function that lets go. A lock left by an app that is gone, or older than `staleMs`, is taken over.
 */
export async function claimStart(dir, { staleMs = 20 * 60 * 1000, everyMs = 300, pid = process.pid } = {}) {
  const file = path.join(dir, 'starting.lock');
  const mine = JSON.stringify({ pid, id: crypto.randomUUID() });
  for (;;) {
    try {
      fs.writeFileSync(file, mine, { flag: 'wx' });
      return () => {
        try { if (fs.readFileSync(file, 'utf8') === mine) fs.rmSync(file); } catch { /* already gone */ }
      };
    } catch (err) {
      if (err.code !== 'EEXIST') return () => {}; // (a folder that can't be written: carry on as before)
    }
    try {
      const age = Date.now() - fs.statSync(file).mtimeMs;
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(file, 'utf8')).pid; } catch { /* being written this moment */ }
      if (age > staleMs || (holder ? !running(holder) : age > 5000)) {
        fs.rmSync(file, { force: true });
        continue;
      }
    } catch { continue; /* let go meanwhile */ }
    await pause(everyMs);
  }
}

const leaseCall = async (url, method, body) => {
  const res = await fetch(`${url}/api/desktop/lease`, {
    method, signal: AbortSignal.timeout(4000), ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw Object.assign(new Error(`lease: ${res.status}`), { status: res.status });
  return res.status === 204 ? null : res.json();
};

/** Tell the server this app ('pokedex' or 'game') is open, until release(). A server without leases is fine. */
export function holdLease(url, app, { everyMs = 10000 } = {}) {
  const id = crypto.randomUUID();
  const beat = () => leaseCall(url, 'POST', { id, app }).catch(() => {});
  const ready = beat();
  const timer = setInterval(beat, everyMs);
  timer.unref?.();
  return {
    ready,
    async release() {
      clearInterval(timer);
      await ready;
      await leaseCall(url, 'DELETE', { id }).catch(() => {});
    },
  };
}

/**
 * Resolves when no other app uses the server: at once if none does, else once they have been gone for
 * `quietMs` (after the PC sleeps, an open app needs a moment to renew). Also when the server is gone.
 * `cancelled()`: stop waiting. Returns false when cancelled.
 */
export async function untilAlone(url, { everyMs = 2000, quietMs = 12000, cancelled = () => false } = {}) {
  let shared = false;
  let quietSince = null;
  let misses = 0;
  for (;;) {
    if (cancelled()) return false;
    let apps = [];
    try {
      ({ apps } = await leaseCall(url, 'GET'));
      misses = 0;
    } catch (err) {
      if (err.status || ++misses >= 3) return true; // (an older server without leases, or it stopped)
      await pause(everyMs);
      continue;
    }
    if (apps.length) { shared = true; quietSince = null; }
    else {
      quietSince ??= Date.now();
      if (!shared || Date.now() - quietSince >= quietMs) return true;
    }
    await pause(everyMs);
  }
}

/** The pre-grading service's Python, if it has been set up in the app folder. */
export function gradingPython(appDir, platform = process.platform) {
  const python = platform === 'win32'
    ? path.join(appDir, '.venv-grading', 'Scripts', 'python.exe')
    : path.join(appDir, '.venv-grading', 'bin', 'python');
  const ready = [python, path.join(appDir, 'services', 'grading', 'app.py'), path.join(appDir, 'third_party', 'viridian', 'src', 'grading.py')]
    .every((f) => fs.existsSync(f));
  return ready ? python : null;
}

/**
 * Start the optional pre-grading service (local only). Returns the process, or null when it isn't
 * set up or already running (e.g. started by hand). Never throws: the app works without it.
 */
export async function startGrading({ appDir, gradingPort = 8765, log, python = gradingPython(appDir) }) {
  if (!python) {
    log('pre-grading not set up (optional): skipping');
    return null;
  }
  try {
    const res = await fetch(`http://127.0.0.1:${gradingPort}/health`, { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      log('pre-grading service already running');
      return null;
    }
  } catch { /* not running: start it */ }
  try {
    const child = spawn(python, ['-m', 'uvicorn', 'services.grading.app:app', '--host', '127.0.0.1', '--port', String(gradingPort)], {
      cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    child.stdout.on('data', (d) => log('[grading]', String(d).trimEnd()));
    child.stderr.on('data', (d) => log('[grading]', String(d).trimEnd()));
    child.on('error', (err) => log(`pre-grading service couldn't start: ${err.message}`));
    child.on('exit', (code) => log(`pre-grading service stopped (exit ${code})`));
    log(`pre-grading service starting on 127.0.0.1:${gradingPort}`);
    return child;
  } catch (err) {
    log(`pre-grading service couldn't start: ${err.message}`);
    return null;
  }
}

/** Stop the pre-grading service (it holds files in the app folder open, which would block an update). */
export function stopGrading(child, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve) => {
    if (!child || child.exitCode != null || child.signalCode != null) return resolve();
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } resolve(); }, timeoutMs);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill(); } catch { clearTimeout(timer); resolve(); }
  });
}

function findAppBrowser() {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = roots.flatMap((r) => [
    path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]);
  return process.env.POKEDEX_BROWSER || candidates.find((c) => fs.existsSync(c)) || null;
}

/** The app in its own window. Returns the browser process (it ends when the window is closed), or null. */
export function openWindow(url, profileDir, log) {
  const browser = findAppBrowser();
  if (!browser) {
    log('no Edge or Chrome found: opening the default browser');
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' });
    return null;
  }
  // Its own profile folder makes it a separate browser process, so we know when the window closes.
  return spawn(browser, [`--app=${url}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--window-size=1280,900'], { stdio: 'ignore' });
}

// ---------------------------------------------------------------------------
// The cloud server: nightly backups, and the desktop app opening it.

/** A consistent copy of the collection database, taken while the server keeps using it (SQLite VACUUM INTO). */
export async function snapshotCollection(appDir, destFile) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(appDir, 'data', 'collection.db'), { readOnly: true });
  try {
    db.prepare('VACUUM INTO ?').run(destFile);
  } finally {
    db.close();
  }
}

/** Copy new and changed files from `src` into `dest` (nothing is ever deleted from the copy). Returns how many were copied. */
export function mirrorFiles(src, dest, { skip = null } = {}) {
  let copied = 0;
  if (!fs.existsSync(src)) return 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip?.test(entry.name)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copied += mirrorFiles(from, to);
      continue;
    }
    if (!entry.isFile()) continue;
    const st = fs.statSync(from);
    try {
      const old = fs.statSync(to);
      if (old.size === st.size && Math.trunc(old.mtimeMs / 1000) === Math.trunc(st.mtimeMs / 1000)) continue;
    } catch { /* not copied yet */ }
    fs.mkdirSync(dest, { recursive: true });
    fs.copyFileSync(from, to);
    fs.utimesSync(to, st.atime, st.mtime);
    copied++;
  }
  return copied;
}

/**
 * Once a day: a snapshot of the collection database in <app>.backups/nightly/ (the last `keep` days
 * are kept) and the collection's other files (photos, pictures) copied into <app>.backups/files/.
 * Returns the snapshot's path, or null when today's is already there or there's no collection yet.
 */
export async function nightlyBackup({ appDir, log, keep = 14, now = new Date() }) {
  if (!fs.existsSync(path.join(appDir, 'data', 'collection.db'))) return null;
  const root = `${appDir}.backups`;
  const dir = path.join(root, 'nightly');
  const file = path.join(dir, `collection-${now.toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(file)) return null;
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  fs.rmSync(tmp, { force: true });
  await snapshotCollection(appDir, tmp);
  fs.renameSync(tmp, file);
  const old = fs.readdirSync(dir).filter((f) => /^collection-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  const copied = mirrorFiles(path.join(appDir, 'data'), path.join(root, 'files'), { skip: /^collection\.db(-wal|-shm|-journal)?$/ });
  log(`nightly backup: ${file} (+ ${copied} new or changed files in ${path.join(root, 'files')})`);
  return file;
}

/** The desktop app with "remoteUrl" set: open that Pokédex in the app window, if it answers. */
export async function openRemote(remoteUrl, log, { open = openWindow, up = isUp, profileDir = path.join(HERE, 'window') } = {}) {
  const url = String(remoteUrl).replace(/\/+$/, '');
  if (!(await up(url, { timeoutMs: 10000 }))) {
    throw new Error(`Your cloud Pokédex at ${url} isn't answering. Check that Tailscale is connected on this PC and that the server is running ("Run it in the cloud" in the README).`);
  }
  log(`opening the cloud Pokédex at ${url}`);
  return open(url, profileDir, log);
}

// ---------------------------------------------------------------------------

async function main() {
  const config = loadConfig();
  const serverMode = process.argv.includes('--server') || config.mode === 'server';
  const log = makeLogger(path.join(HERE, 'launcher.log'));
  const url = `http://localhost:${config.port}`;
  const latestOrNull = () => latestCommit(config).catch((err) => { log(`update check failed: ${err.message}`); return null; });

  if (!serverMode && config.remoteUrl) {
    await openRemote(config.remoteUrl, log);
    return;
  }
  log(`starting${serverMode ? ' as a server' : ''} (app folder ${config.appDir})`);

  // The game may be starting the server this moment: wait for it, then share it.
  const letGo = serverMode ? () => {} : await claimStart(HERE);
  if (await isUp(url)) {
    letGo();
    if (serverMode) throw new Error(`Something already answers on port ${config.port}: stop it first.`);
    // Already running (opened twice): just show another window.
    log('already running: opening a window');
    const shown = openWindow(url, path.join(HERE, 'window'), log);
    if (shown) { // (the game started the server: it stays up while this window is open)
      const lease = holdLease(url, 'pokedex');
      shown.on('exit', () => lease.release());
    }
    return;
  }

  let server = null;
  let grading = null;
  let pending = null; // newest version known to be waiting
  let restarting = false;
  let win = null;
  let failedSha = null; // a version that had to be rolled back: not installed again by itself

  const bringUp = async () => {
    await stopGrading(grading); // its files must not be in use while the folder is swapped
    grading = null;
    const latest = await latestOrNull();
    let result = { updated: false };
    if (latest) {
      try {
        result = await update({ ...config, latest, log, selfDir: HERE });
      } catch (err) {
        log(`update failed, keeping the current version: ${err.message}`);
      }
    }
    if (!fs.existsSync(path.join(config.appDir, 'package.json'))) throw new Error(`The app isn't installed in ${config.appDir} and couldn't be downloaded (are you online?).`);
    await ensurePackages(config.appDir, log);
    server = startServer({ ...config, log });
    if (await waitUntilUp(url, { child: server })) {
      log(`server is up (${installedVersion(config.appDir)?.sha?.slice(0, 7) ?? 'unversioned'})`);
      if (config.startGrading) grading = await startGrading({ ...config, log });
      return;
    }
    if (result.updated) {
      failedSha = result.to;
      log('the new version did not start: rolling back');
      await stopServer(server);
      if (rollback({ ...config, log })) {
        server = startServer({ ...config, log });
        if (await waitUntilUp(url, { child: server })) {
          log(`server is up again (${installedVersion(config.appDir)?.sha?.slice(0, 7) ?? 'unversioned'})`);
          if (config.startGrading) grading = await startGrading({ ...config, log });
          return;
        }
      }
    }
    throw new Error(`The server didn't start. Details are in ${path.join(HERE, 'launcher.log')}.`);
  };

  // Stop the server, install the newest version and start it again (one at a time).
  const restart = async (why) => {
    if (restarting) return;
    restarting = true;
    log(why);
    const done = serverMode ? () => {} : await claimStart(HERE); // (the game mustn't start it halfway)
    await stopServer(server);
    try {
      await bringUp();
      pending = null;
      listen();
    } catch (err) {
      log(err.message);
      process.exit(1);
    } finally {
      done();
      restarting = false;
    }
  };

  const listen = () => {
    server.on('message', (msg) => {
      if (msg?.type === 'restart') restart('restart requested from the app');
    });
    // Without a window, the server is the app: if it stops on its own, stop too (a server is then
    // restarted by its service manager).
    server.once('exit', () => {
      if (!restarting && (serverMode || !win)) process.exit(serverMode ? 1 : 0);
    });
    if (pending) server.send({ type: 'update-available', ...pending });
  };

  try {
    await bringUp();
  } finally {
    letGo();
  }
  listen();

  // A newer merged version: the app offers to restart; a server installs it straight away.
  const timer = setInterval(async () => {
    const latest = await latestOrNull();
    if (!latest || latest.sha === installedVersion(config.appDir)?.sha || restarting) return;
    if (serverMode && latest.sha === failedSha) return; // waits for a newer fix (or a restart of the service)
    pending = latest;
    log(`update available: ${latest.sha.slice(0, 7)} ${latest.message}`);
    if (serverMode) return restart('installing the update');
    try { server.send({ type: 'update-available', ...latest }); } catch { /* restarting */ }
  }, config.checkEveryMinutes * 60 * 1000);

  let backups = null;
  let lease = null;
  if (serverMode) {
    const backup = () => nightlyBackup({ ...config, log }).catch((err) => log(`nightly backup failed: ${err.message}`));
    backup();
    backups = setInterval(backup, 60 * 60 * 1000);
  } else {
    win = openWindow(url, path.join(HERE, 'window'), log);
    if (win) lease = holdLease(url, 'pokedex');
  }
  const quit = async () => {
    clearInterval(timer);
    clearInterval(backups);
    restarting = true; // the server stopping now is expected
    await Promise.all([stopServer(server), stopGrading(grading)]);
    log('closed');
    process.exit(0);
  };
  if (win) {
    win.on('exit', async () => {
      await lease.release();
      await untilAlone(url); // the game, or another Pokédex window, may still be using the server
      quit();
    });
  }
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    try { fs.appendFileSync(path.join(HERE, 'launcher.log'), `${new Date().toISOString()} FAILED ${err.stack ?? err}\n`); } catch { /* ignore */ }
    console.error(err.message);
    process.exit(1);
  });
}
