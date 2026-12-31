// The game's own screens (public/js/game): which screen an address shows, and pausing.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { screenFor } from '../public/js/game/routes.js';
import { framesDrawn, isPaused, isPlaying, onPause, pauseGame, resumeGame, settingsOpener, startPlaying } from '../public/js/game/session.js';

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
    const first = startPlaying();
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
