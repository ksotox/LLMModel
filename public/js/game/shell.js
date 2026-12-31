// The game's own screens round the Sanctuary, the Reef and PokéBattles: the title, the loading screen and
// the pause menu (public/game.html). The pages themselves are the Pokédex's, unchanged. It runs in the
// Windows game's window (apps/windows, which adds `window.gameWindow`) and in any browser at /game.html.

import { api } from '../api.js';
import { applyTheme, renderLogin, renderSetup } from '../account.js';
import { chosenQuality, preferredQuality, saveQuality } from '../battle/quality.js';
import { clear, h } from '../ui.js';
import { GAME_NAME } from './name.js';
import { LOADING, screenFor } from './routes.js';
import { framesDrawn, graphicsLevel, isPaused, isPlaying, isReady, onPause, pauseGame, resumeGame, setTesting, settingsOpener } from './session.js';
import { keyLabel, loadSettings } from './settings.js';
import { createSettingsMenu } from './settingsMenu.js';
import { shouldTest, speedTest } from './speedTest.js';

const view = document.getElementById('view');
const loading = document.getElementById('loading');
const pause = document.getElementById('pause');
/** The Windows app's own controls (apps/windows/preload.cjs), or null in a browser. */
const native = window.gameWindow ?? null;

let user = null;
let loginRequired = true;
let signup = false;
let seq = 0;
let titleMenu = null; // the title's ⚙ settings

const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
const go = (hash) => { location.hash = hash; };

// ---------------------------------------------------------------------------
// Screens

const PAGES = {
  sanctuary: async (root) => (await import('../sanctuary/sanctuary.js')).renderSanctuary(root),
  reef: async (root) => (await import('../sanctuary/reefSanctuary.js')).renderReef(root),
  battles: async (root) => (await import('../battles.js')).renderBattles(root),
  arena: async (root, id) => (await import('../battle/arenaEditor.js')).renderArenaEditor(root, id),
};

async function show() {
  if (loginRequired && !user) return;
  const mine = ++seq;
  const { screen, id } = screenFor(location.hash);
  titleMenu?.dispose();
  titleMenu = null;
  document.body.dataset.screen = screen;
  window.scrollTo(0, 0);
  const root = h('div.page');
  if (screen === 'title') {
    hideLoading();
    view.replaceChildren(root);
    return title(root);
  }
  if (screen === 'pokedex') {
    hideLoading();
    view.replaceChildren(root);
    clear(root, h('div.empty.game-elsewhere', h('h2', 'That’s in your Pokédex'),
      h('p.muted', 'Cards, packs and your profile are looked after there.'),
      h('div.btn-row', h('a.btn.primary', { href: `/${location.hash}`, target: '_blank' }, 'Open it there'), h('a.btn', { href: '#/' }, 'Back to the title'))));
    return;
  }
  if (LOADING[screen]) {
    showLoading(LOADING[screen]);
    await nextFrame(); // (drawn before the world is built, which keeps the page busy)
    if (mine !== seq) return;
  }
  view.replaceChildren(root);
  if (screen === 'battles') document.body.append(backToTitle);
  else backToTitle.remove();
  try {
    await PAGES[screen](root, id);
  } catch (err) {
    if (mine !== seq) return;
    clear(root, h('div.empty', h('h2', 'Something went wrong'), h('p.muted', err.message), h('a.btn', { href: '#/' }, 'Back to the title')));
  }
  if (LOADING[screen]) await settle(() => mine !== seq || !isPlaying());
  if (mine === seq) hideLoading();
}

/**
 * The loading screen stays until the world is on the screen, and then (a while at most: some of it comes
 * from the internet) until its scenery and the nearest Pokémon are too, so nothing pops up or stalls the
 * first steps. `stopped()`: the page was left, or there turned out to be nothing to draw.
 */
async function settle(stopped) {
  const wait = async (done, ms) => {
    for (const until = performance.now() + ms; !stopped() && !done() && performance.now() < until;) await nextFrame();
  };
  await wait(() => framesDrawn() >= 3, 60_000);
  await wait(isReady, 15_000);
  const level = graphicsLevel();
  if (stopped() || !level || level.get() === 'basic' || !shouldTest(localStorage, chosenQuality())) return;
  loading.querySelector('p').textContent = 'Finding the best graphics for this PC (only this once)…';
  setTesting(true);
  try {
    const frame = () => new Promise((r) => { requestAnimationFrame(r); });
    const best = await speedTest({ level: level.get(), setLevel: level.set, nextFrame: frame, storage: localStorage, stopped: () => stopped() || document.hidden });
    if (best) saveQuality(best);
  } finally {
    setTesting(false);
  }
}

const backToTitle = h('a.btn.small.game-back', { href: '#/' }, '☰ Title');

// The Windows game's version, and the newer one waiting (it installs when the game closes).
const news = h('p.game-news', { 'aria-live': 'polite', hidden: true });
let about = { version: '', update: null };
const showNews = () => {
  news.hidden = !about.version;
  news.textContent = about.update ? `Version ${about.update} is ready. It installs when you close the game.` : `Version ${about.version}`;
};
native?.about?.().then((a) => { about = a; showNews(); }).catch(() => {});
native?.onUpdate?.((version) => { about = { ...about, update: version }; showNews(); });

// The graphics card's driver restarted: nothing can be drawn any more, so the page starts over where it
// was. (Capture: the canvas tells only itself.) Twice within a few minutes: one graphics level lower.
document.addEventListener('webglcontextlost', () => {
  if (!isPlaying()) return;
  const LOST = 'pokedex.graphicsLost';
  try {
    if (Date.now() - Number(sessionStorage.getItem(LOST) ?? 0) < 5 * 60_000) saveQuality(graphicsLevel()?.get() === 'high' ? 'standard' : 'basic');
    sessionStorage.setItem(LOST, String(Date.now()));
  } catch { /* storage unavailable */ }
  showLoading('Starting the graphics again');
  setTimeout(() => location.reload(), 1500);
}, true);

function title(root) {
  backToTitle.remove();
  const count = h('p.game-count', { 'aria-live': 'polite' });
  showNews();
  const item = (label, about, props) => h(props.href ? 'a.game-item' : 'button.game-item', { ...(props.href ? {} : { type: 'button' }), ...props }, h('strong', label), h('small', about));
  const host = h('div.game-title',
    h('div.game-title-inner',
      h('h1', GAME_NAME),
      count,
      h('nav.game-menu', { 'aria-label': 'Main menu' },
        item('Sanctuary', 'Walk, ride and fly among your Pokémon', { href: '#/sanctuary' }),
        item('PokéBattles', 'Send them out against a rival', { href: '#/battles' }),
        item('The Reef', 'Dive with your Water types', { href: '#/sanctuary/reef' }),
        item('Settings', 'Keys, mouse and graphics', { onclick: () => titleMenu.open() }),
        item('My Pokédex', 'Add and look after your cards', { href: '/', target: '_blank' }),
        native && item('Quit', 'Back to Windows', { onclick: () => native.quit() }))),
    news,
    loginRequired && user && h('p.game-who', `Playing as ${user.display_name || user.username} · `,
      h('button.link', { type: 'button', onclick: async () => { await api.logout().catch(() => {}); signedOut(); } }, 'Sign out')));
  clear(root, host);
  titleMenu = createSettingsMenu(host, { quality: titleQuality() });
  host.querySelector('.game-item')?.focus({ preventScroll: true });
  const mine = seq;
  api.meta().then(({ stats }) => {
    if (mine !== seq) return;
    const n = stats?.unique_cards ?? 0;
    clear(count, n ? `${n} different card${n === 1 ? '' : 's'} in your Pokédex` : ['Your Pokédex is empty. ', h('a', { href: '/#/add', target: '_blank' }, 'Add some cards'), ' and they will live here.']);
  }).catch((err) => { if (mine === seq) count.textContent = err.message; });
  // Fetch the 3D code while the title shows, so the first visit opens sooner.
  setTimeout(() => { if (mine === seq) import('../sanctuary/sanctuary.js').then(() => import('../battle/world.js')).catch(() => {}); }, 400);
}

/** The graphics level before any world is drawn: the saved one, or what this PC would start with. */
function titleQuality() {
  let level = null;
  const guess = () => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const q = preferredQuality({ getContext: () => gl });
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return q;
  };
  return { get: () => (level ??= guess()), set: (q) => { level = q; saveQuality(q); } };
}

// ---------------------------------------------------------------------------
// Loading

/** Something worth knowing while you wait, with your own keys. */
function tip(name) {
  const { bindings } = loadSettings();
  const key = (action) => keyLabel(bindings[action]?.[0]);
  const tips = name === LOADING.reef
    ? [`${key('sprint')} swims faster.`, 'Swim up to the surface to go back to the lake.']
    : [`Hold ${key('jump')} in the air to open your paraglider.`, `${key('sprint')} sprints.`, 'Keys 1–8 take you straight to a habitat.',
      'Dive in the middle of the lake to reach the Reef.', 'The ski lift goes up to the highest peak: jump off and glide back.', `${key('skyDrop')} drops you in from the sky.`];
  return tips[Math.floor(Math.random() * tips.length)];
}

function showLoading(name) {
  clear(loading, h('div.game-loading-inner', h('span.game-spinner', { 'aria-hidden': 'true' }), h('h2', name), h('p', tip(name))));
  loading.hidden = false;
}
function hideLoading() { loading.hidden = true; }

// ---------------------------------------------------------------------------
// Pausing: Esc, losing the mouse to Esc, or the window going to the back.

function drawPause(on) {
  pause.hidden = !on;
  if (!on) return clear(pause);
  const settings = settingsOpener();
  clear(pause, h('div.game-pause-card',
    h('h2', 'Paused'),
    h('button.btn.primary.block', { type: 'button', onclick: resumeGame }, 'Resume'),
    settings && h('button.btn.block', { type: 'button', onclick: () => { resumeGame(); settings(); } }, 'Settings'),
    h('button.btn.block', { type: 'button', onclick: () => go('#/') }, 'Back to the title'),
    native && h('button.btn.block', { type: 'button', onclick: () => native.quit() }, 'Quit')));
  pause.querySelector('button').focus();
}
onPause(drawPause);

/** Keys that walk through a menu: the arrows (Tab and Enter work by themselves). */
function moveFocus(host, by) {
  const items = [...host.querySelectorAll('button, a[href]')];
  const i = items.indexOf(document.activeElement);
  items[(i + by + items.length) % items.length]?.focus();
}
const ARROWS = { ArrowDown: 1, ArrowUp: -1 };

let mouseLostAt = -Infinity;
window.addEventListener('keydown', (e) => {
  if (isPaused()) {
    // The page behind hears nothing (key releases still reach it, so no key stays held).
    e.stopImmediatePropagation();
    // (The Esc that let the mouse go may arrive here a moment after it paused the game.)
    if (e.code === 'Escape' && !e.repeat) { e.preventDefault(); if (performance.now() - mouseLostAt > 300) resumeGame(); }
    if (ARROWS[e.code]) { e.preventDefault(); moveFocus(pause, ARROWS[e.code]); }
    return;
  }
  if (e.code === 'Escape' && !e.repeat && !e.defaultPrevented) {
    if (!loading.hidden) return;
    if (pauseGame()) { e.preventDefault(); e.stopImmediatePropagation(); }
    else if (document.body.dataset.screen === 'battles' && !isPlaying() && !document.querySelector('dialog[open]')) go('#/');
    return;
  }
  const menu = document.body.dataset.screen === 'title' && !titleMenu?.isOpen() && view.querySelector('.game-menu');
  if (menu && ARROWS[e.code]) { e.preventDefault(); moveFocus(menu, ARROWS[e.code]); }
}, true);
// While the mouse is held by the game, the browser keeps Esc for letting it go: that pauses too. (Not
// when a page lets go to show a dialog of its own: pauseGame refuses then.)
let hadMouse = false;
document.addEventListener('pointerlockchange', () => {
  const has = Boolean(document.pointerLockElement);
  if (hadMouse && !has && loading.hidden && pauseGame()) mouseLostAt = performance.now();
  hadMouse = has;
});
window.addEventListener('blur', () => { if (loading.hidden) pauseGame(); });

// ---------------------------------------------------------------------------
// Signing in

function signedIn(u) {
  user = u;
  window.currentUser = u;
  document.body.classList.remove('signed-out');
  applyTheme(u?.settings?.theme);
  show();
}
function signedOut() {
  user = null;
  seq++;
  resumeGame();
  hideLoading();
  document.body.classList.add('signed-out');
  document.body.dataset.screen = 'sign-in';
  backToTitle.remove();
  if (screenFor(location.hash).screen !== 'title') history.replaceState(null, '', '#/');
  renderLogin(view, signedIn, { signup });
}
window.addEventListener('signin-needed', () => { if (user) signedOut(); });
window.addEventListener('hashchange', show);

document.title = GAME_NAME;
(async () => {
  const state = await api.authState().catch(() => ({ requireLogin: false, user: null }));
  loginRequired = state.requireLogin;
  signup = Boolean(state.signup);
  if (state.setupNeeded) {
    document.body.classList.add('signed-out');
    document.body.dataset.screen = 'sign-in';
    renderSetup(view, signedIn, { needCode: Boolean(state.setupCode) });
  } else if (loginRequired && !state.user) signedOut();
  else signedIn(state.user);
})();
