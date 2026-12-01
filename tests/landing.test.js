// Coming down on purpose: the descend and land controls, riding a flying Pokémon and on the paraglider.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayer, FLY, PARA, stepFlyer, stepPlayer } from '../public/js/sanctuary/player.js';
import { ACTIONS, DEFAULTS } from '../public/js/game/settings.js';

const flat = { heightAt: () => 0, waterAt: () => null, radius: 290, airRadius: 300 };
const STEP = 1 / 60;
const glider = (y) => Object.assign(createPlayer(), { y, mode: 'paraglide', vy: -1, bank: 0, facing: 0 });
const fly = (p, input, ground = flat, seconds = 30) => {
  let t = 0;
  let lowest = Infinity;
  while (p.mode === 'paraglide' && t < seconds) { stepPlayer(p, { steer: { f: 0, r: 0 }, ...input }, STEP, ground); t += STEP; lowest = Math.min(lowest, p.y); }
  return { t, lowest };
};

test('on the paraglider, descend sinks fast and still touches down softly', () => {
  const p = glider(30);
  for (let i = 0; i < 120; i++) stepPlayer(p, { steer: { f: 0, r: 0 }, down: true }, STEP, flat);
  assert.ok(-p.vy >= 4, `sinking at ${(-p.vy).toFixed(1)} m/s`);
  let touch = null;
  while (p.mode === 'paraglide') { const vy = p.vy; stepPlayer(p, { steer: { f: 0, r: 0 }, down: true }, STEP, flat); if (p.mode !== 'paraglide') touch = -vy; }
  assert.equal(p.mode, 'walk');
  assert.ok(touch < 2.5, `touchdown at ${touch.toFixed(2)} m/s`);
});

test('on the paraglider, land brings you down far sooner than gliding', () => {
  const glide = fly(glider(40), {});
  const land = fly(glider(40), { land: true });
  assert.ok(land.t < glide.t / 3, `${land.t.toFixed(1)} s against ${glide.t.toFixed(1)} s`);
  assert.ok(land.lowest >= 0);
});

const rider = (y) => Object.assign(createPlayer(), { y, mode: 'ride', air: true, throttle: 1, vx: 0, vz: FLY.fast, vy: 0, bank: 0, facing: 0 });
const ride = (p, input, ground = flat, seconds = 20) => {
  let t = 0;
  while (p.air && t < seconds) {
    stepFlyer(p, { steer: { f: 0, r: 0 }, ...input(t) }, STEP, ground);
    assert.ok(p.y >= ground.heightAt(p.x, p.z) - 1e-9, 'never into the ground');
    t += STEP;
  }
  return t;
};

test('riding: land, from 40 m at full throttle, is down within 12 s', () => {
  const p = rider(40);
  const t = ride(p, () => ({ land: true }));
  assert.equal(p.air, false);
  assert.ok(t < 12, `${t.toFixed(1)} s`);
});

test('riding: land doesn\'t set down on the lake (it waits over the water), and Space calls it off', () => {
  const lake = { ...flat, waterAt: () => 0.5 };
  const p = rider(30);
  ride(p, () => ({ land: true }), lake, 15);
  assert.equal(p.air, true, 'still flying over water');
  assert.equal(p.overWater, true);
  const q = rider(30);
  ride(q, (t) => (t < 1 ? { land: true } : { jumpHeld: true }), flat, 3);
  assert.equal(q.air, true);
  assert.equal(q.landing, false);
});

test('the land key has a default of its own', () => {
  assert.ok(ACTIONS.some((a) => a.id === 'land'));
  const all = Object.values(DEFAULTS.bindings).flat();
  assert.equal(new Set(all).size, all.length, 'no key does two things');
  assert.ok(PARA.land > PARA.descend && PARA.descend > PARA.sink);
});
