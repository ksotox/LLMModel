// The game's own screens (public/js/game): which screen an address shows, and pausing.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { screenFor } from '../public/js/game/routes.js';
import { lockMouse } from '../public/js/game/mouse.js';
import { framesDrawn, isPaused, isPlaying, isReady, onPause, pauseGame, resumeGame, settingsOpener, startPlaying } from '../public/js/game/session.js';
import { levelAfter, shouldTest, speedTest } from '../public/js/game/speedTest.js';

describe('the game’s screens', () => {
  test('the same addresses as in the Pokédex; its other pages open there', () => {
    const at = (hash) => screenFor(hash).screen;
    for (const hash of ['', '#', '#/', undefined]) assert.equal(at(hash), 'title');
    assert.equal(at('#/sanctuary'), 'sanctuary');
    assert.equal(at('#/sanctuary/reef?debug'), 'reef');
    assert.equal(at('#/battles'), 'battles');
    assert.deepEqual(screenFor('#/battles/arena/my%20arena'), { screen: 'arena', id: 'my arena' });
    assert.equal(at('#/battles/arena/%'), 'battles');
    for (const hash of ['#/add', '#/cards/12', '#/profile']) assert.equal(at(hash), 'pokedex');
  });
});

describe('pausing', () => {
  test('only while something is played, and not over a dialog of its own', () => {
    assert.equal(pauseGame(), false, 'nothing to pause on the title');
    let dialog = true;
    const menu = () => {};
    const page = startPlaying({ canPause: () => !dialog, openSettings: menu });
    assert.equal(pauseGame(), false, 'Esc closes the dialog first');
    dialog = false;
    const heard = [];
    const stop = onPause((on) => heard.push(on));
    assert.equal(pauseGame(), true);
    assert.equal(pauseGame(), false, 'already');
    assert.ok(isPaused());
    assert.equal(settingsOpener(), menu);
    resumeGame();
    assert.ok(!isPaused());
    stop();
    pauseGame();
    assert.deepEqual(heard, [true, false]);
    page.end();
    assert.ok(!isPaused() && !isPlaying(), 'leaving a paused page un-pauses');
  });
  test('the next page isn’t ended by the last one leaving late', () => {
    let loaded = false;
    const first = startPlaying({ ready: () => loaded });
    assert.ok(!isReady());
    loaded = true;
    assert.ok(isReady());
    first.drawn();
    assert.equal(framesDrawn(), 1);
    const second = startPlaying();
    assert.equal(framesDrawn(), 0, 'the new page hasn’t drawn yet');
    first.end();
    assert.ok(isPlaying());
    second.end();
    assert.ok(!isPlaying());
  });
});

describe('the first start’s speed test', () => {
  const storage = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }; };
  /** A PC that takes `cost[level]` ms a frame. */
  const run = async (cost, level = 'high', stopped = () => false) => {
    let now = level;
    let t = 0;
    const kept = storage();
    const best = await speedTest({ level, setLevel: (q) => { now = q; }, nextFrame: async () => (t += cost[now]), storage: kept, stopped });
    return { best, now, tested: !shouldTest(kept, null), took: t };
  };

  test('keeps the level that stays smooth, stepping down until one does', async () => {
    assert.deepEqual(await run({ high: 16.7 }), { best: 'high', now: 'high', tested: true, took: (await run({ high: 16.7 })).took });
    assert.equal((await run({ high: 28, standard: 16.7 })).best, 'standard');
    assert.equal((await run({ high: 40, standard: 30 })).best, 'basic');
    assert.equal((await run({ high: 90, standard: 60 })).best, 'basic');
    assert.ok((await run({ high: 45, standard: 30 })).took < 7000, 'over in seconds, even on a slow PC');
  });
  test('one hiccup changes nothing; leaving meanwhile tests again next time', async () => {
    assert.equal(levelAfter('high', [16, 16, 400, 17, 16]), 'high');
    const left = await run({ high: 16.7 }, 'high', () => true);
    assert.equal(left.best, null);
    assert.equal(left.tested, false);
  });
  test('a level chosen by hand is never tested away', () => assert.equal(shouldTest(storage(), 'high'), false));
});

describe('holding the mouse', () => {
  const canvas = (refuse) => {
    const asked = [];
    return { asked, requestPointerLock: async (o) => { asked.push(o ?? null); const name = refuse?.(o); if (name) throw Object.assign(new Error(name), { name }); } };
  };
  test('raw movement, unless switched off or not to be had', async () => {
    const plain = canvas();
    await lockMouse(plain);
    await lockMouse(plain, { raw: false });
    assert.deepEqual(plain.asked, [{ unadjustedMovement: true }, null]);
    const old = canvas((o) => (o ? 'NotSupportedError' : null));
    await lockMouse(old);
    assert.equal(old.asked.length, 2);
    const busy = canvas(() => 'SecurityError');
    await lockMouse(busy);
    assert.equal(busy.asked.length, 1, 'refused for now: not asked again');
    await lockMouse({});
  });
});
