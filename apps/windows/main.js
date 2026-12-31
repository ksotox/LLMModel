// The Windows game: the Sanctuary, the Reef and PokéBattles in a window of their own. It finds your
// Pokédex (lib/find.js), connects to its server or starts it (lib/server.js), and shows /game.html.
//
//   npm install, npm start; npm run dist: the installer
//   For the tests: POKEDEX_LOCAL=<folder>, another %LOCALAPPDATA% (and no looking for new versions);
//   GAME_UPDATES=http://127.0.0.1:<port>, new versions from there instead of GitHub (this PC only)

import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, makeLogger } from '../../desktop/launcher.mjs';
import { GAME_NAME } from '../../public/js/game/name.js';
import { APP_ID, FOLDER, findPokedex } from './lib/find.js';
import { connect, logFile } from './lib/server.js';
import { watchUpdates } from './lib/updates.js';
import { MIN, placeWindow, whereTo, windowKey } from './lib/window.js';

const local = process.env.POKEDEX_LOCAL || process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
const home = path.join(local, FOLDER);
fs.mkdirSync(home, { recursive: true });
const log = makeLogger(logFile(home));
const stateFile = path.join(home, 'window.json');
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

app.setName(GAME_NAME);
app.setAppUserModelId(APP_ID); // (the same as its shortcuts': one taskbar button)
// PCs with two graphics chips: the fast one.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.setPath('userData', path.join(home, 'window'));
Menu.setApplicationMenu(null);

let win = null;
let link = null; // the server (lib/server.js connect)
let url = 'http://127.0.0.1'; // its address, kept when it goes away for a moment
let opening = false;
let updates = null; // new versions (lib/updates.js), when installed
let closing = null; // waiting for the Pokédex to be done with our server

function pageSettings() {
  return {
    preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
    sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
    backgroundThrottling: true, spellcheck: false,
  };
}

/** Pages stay on the game's server; other https links open in your browser; anything else is refused. */
function guard(contents) {
  const elsewhere = (address) => { if (whereTo(address, url) === 'browser') shell.openExternal(address); };
  contents.on('will-navigate', (e) => {
    if (whereTo(e.url, url) === 'stay') return;
    e.preventDefault();
    elsewhere(e.url);
  });
  contents.setWindowOpenHandler(({ url: address }) => {
    if (whereTo(address, url) !== 'stay') {
      elsewhere(address);
      return { action: 'deny' };
    }
    // "My Pokédex": your cards, in a window beside the game.
    return { action: 'allow', overrideBrowserWindowOptions: { width: 1280, height: 900, title: 'My Pokédex', fullscreen: false, autoHideMenuBar: true, webPreferences: { ...pageSettings(), preload: undefined } } };
  });
}
app.on('web-contents-created', (_e, contents) => guard(contents));

function saveWindow() {
  if (!win || win.isDestroyed()) return;
  const state = { ...win.getNormalBounds(), maximized: win.isMaximized(), fullScreen: win.isFullScreen() };
  try { fs.writeFileSync(stateFile, JSON.stringify(state)); } catch (err) { log(`couldn't remember the window: ${err.message}`); }
}

function openWindow() {
  let saved = null;
  try { saved = JSON.parse(read(stateFile)); } catch { /* first time */ }
  const { maximized, fullScreen, ...bounds } = placeWindow(saved, screen.getAllDisplays());
  win = new BrowserWindow({
    ...bounds, minWidth: MIN.width, minHeight: MIN.height, show: false, backgroundColor: '#0b1a24', title: GAME_NAME, fullscreen: fullScreen,
    icon: fileURLToPath(new URL(`./build/icon.${process.platform === 'win32' ? 'ico' : 'png'}`, import.meta.url)),
    webPreferences: pageSettings(),
  });
  if (maximized && !fullScreen) win.maximize();
  win.once('ready-to-show', () => win?.show());
  win.webContents.on('before-input-event', (e, input) => {
    if (windowKey(input) !== 'fullscreen') return;
    e.preventDefault();
    win.setFullScreen(!win.isFullScreen());
  });
  win.webContents.on('render-process-gone', (_e, { reason }) => {
    log(`the game's page stopped: ${reason}`);
    if (reason !== 'clean-exit' && win && !win.isDestroyed()) showGame();
  });
  win.on('close', saveWindow);
  win.on('closed', () => { win = null; });
  win.loadFile(fileURLToPath(new URL('./starting.html', import.meta.url))).catch(() => {}); // (until the server answers)
}
const showGame = () => win?.loadURL(`${url}/game.html`).catch((err) => log(`the page didn't load: ${err.message}`));

async function open() {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
    return;
  }
  if (opening) return;
  opening = true;
  try {
    openWindow();
    // Opened again while our server was waiting for the Pokédex to finish: carry on with it.
    if (closing) { closing.cancelled = true; await closing.done; }
    if (!link) await start();
    if (win) showGame();
    else await leave(); // (closed again before it was ready)
  } catch (err) {
    log(`FAILED ${err.stack ?? err}`);
    dialog.showErrorBox(GAME_NAME, `${err.message}\n\nDetails are in ${logFile(home)}`);
    app.quit();
  } finally {
    opening = false;
  }
}

async function start() {
  const target = findPokedex({ local, read, defaults: DEFAULTS });
  log(`starting (${target.kind}${target.appDir ? `, ${target.appDir}` : ''})`);
  link = await connect(target, { log, onLost: lost });
  ({ url } = link);
}

/** The server went away under the game (the Pokédex that ran it was ended): start it again at the same address. */
async function lost() {
  link = null;
  if (!win || opening) return;
  opening = true;
  try {
    await start();
    log('connected again');
    if (!win) await leave();
  } catch (err) {
    log(`FAILED ${err.stack ?? err}`);
    dialog.showErrorBox(GAME_NAME, err.message);
    app.quit();
  } finally {
    opening = false;
  }
}

/** The last window closed: let go of the server (it may have to wait for the Pokédex), then end. */
async function leave() {
  if (closing) return;
  if (link) {
    const wait = { cancelled: false };
    closing = wait;
    wait.done = link.leave({ cancelled: () => wait.cancelled }).then((left) => { if (left) link = null; }).finally(() => { closing = null; });
    await wait.done;
    if (wait.cancelled) return;
  }
  log('closed');
  app.quit();
}

const testFeed = /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(process.env.GAME_UPDATES ?? '') ? process.env.GAME_UPDATES : null;
async function lookForUpdates() {
  try {
    const { default: { autoUpdater } } = await import('electron-updater');
    if (testFeed) autoUpdater.setFeedURL({ provider: 'generic', url: testFeed });
    updates = watchUpdates(autoUpdater, { log, onReady: (version) => win?.webContents.send('update-ready', version) });
  } catch (err) { log(`no updates: ${err.message}`); }
}

// One game at a time: starting it again shows the one that's open.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', open);
  // (The driver restarting shows here; the page then starts its graphics again: shell.js.)
  app.on('child-process-gone', (_e, { type, reason }) => { if (reason !== 'clean-exit') log(`${type} process stopped: ${reason}`); });
  ipcMain.handle('about', () => ({ version: app.getVersion(), update: updates?.ready ?? null }));
  ipcMain.on('quit', () => { for (const w of BrowserWindow.getAllWindows()) w.close(); });
  app.whenReady().then(() => {
    // The game asks for nothing but the mouse and the whole screen (the Pokédex's scanner: the camera).
    const allowed = new Set(['pointerLock', 'fullscreen', 'media', 'clipboard-sanitized-write']);
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => {
      answer(allowed.has(permission) && whereTo(contents.getURL(), url) === 'stay');
    });
    if (app.isPackaged && (testFeed || !process.env.POKEDEX_LOCAL)) lookForUpdates();
    return open();
  });
  app.on('window-all-closed', () => { if (!opening) leave(); }); // (while opening, open() sees that it closed)
}
