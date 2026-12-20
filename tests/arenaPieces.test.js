// Custom battle arenas (roadmap E2): the keep-clear rules, the pieces that become obstacles, and how a
// real-time battle (public/js/battle/realtime.js) treats them.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ARENA_BASES, arenaId, arenaObstacles, editableBase, keepClear } from '../public/js/battle/arenaPieces.js';
import { aiIntent, createRealtime, idle, STEP, step } from '../public/js/battle/realtime.js';
import { placeable } from '../public/js/sanctuary/mapEdits.js';

const models = placeable({ tree: ['CommonTree_1'], pine: ['Pine_1'], rock: ['Rock_Medium_1'], bush: ['Bush_Common'], stone: ['RockPath_Round_Wide'] });
const atk = (name, base, cost = 1) => ({ name, cost: Array(cost).fill('Colorless'), damage: { base, mod: null }, effect: '' });
const voltorb = { name: 'Voltorb', battle: { hp: 70, types: ['Lightning'], attacks: [atk('Rollout', 10, 1)], weaknesses: [] } };
const linoone = { name: 'Linoone', battle: { hp: 110, types: ['Colorless'], attacks: [atk('Headbutt', 20, 1)], weaknesses: [] } };
const walk = (x, z, extra = {}) => ({ ...idle(), move: { x, z }, ...extra });

describe('custom battle arenas', () => {
  test('the battle line and the camera’s view stay clear; elsewhere pieces may go', () => {
    assert.match(keepClear(0, 0), /battle line/, 'the middle of the field');
    assert.match(keepClear(-1.75, 1.75), /battle line/, 'where Player 1’s Pokémon starts');
    assert.match(keepClear(4.9, -4.9), /battle line/, 'where the opponent’s trainer stands');
    assert.match(keepClear(-7, 10), /camera/, 'between the camera and the field');
    assert.equal(keepClear(4, 4), null, 'beside the field');
    assert.equal(keepClear(-4, -4), null);
    assert.equal(keepClear(3, 0.5), null);
    assert.match(keepClear(3, 0.5, 0.8), /battle line/, 'a wide trunk reaches the line');
    assert.equal(editableBase('meadow'), true);
    assert.equal(editableBase('reef'), false, 'not under the sea (yet)');
    assert.ok(ARENA_BASES.floating.radius < 11.5, 'the floating deck ends at 11.5 m');
  });

  test('trunks and rocks in the field are obstacles; plants and stones and far trees are not', () => {
    const added = [
      { id: 'a1', model: 'CommonTree_1', x: 3, z: 3, scale: 1, turn: 0 },
      { id: 'a2', model: 'Rock_Medium_1', x: -3, z: -3, scale: 1.5, turn: 0 },
      { id: 'a3', model: 'Bush_Common', x: 2, z: 4, scale: 1, turn: 0 },
      { id: 'a4', model: 'RockPath_Round_Wide', x: -2, z: -4, scale: 1, turn: 0 },
      { id: 'a5', model: 'Pine_1', x: 20, z: 20, scale: 1, turn: 0 },
    ];
    const obs = arenaObstacles(added, models);
    assert.equal(obs.length, 2);
    assert.deepEqual(obs.map((o) => [o.x, o.z]), [[3, 3], [-3, -3]]);
    assert.equal(obs[0].h, Infinity, 'a tree stops everything');
    assert.ok(obs[1].h > 1 && obs[1].h < 1.5, 'a rock is low enough to jump');
    assert.ok(Math.abs(obs[1].r - 1.3 * 0.8 * 1.5) < 1e-9, 'sized by the piece');
    assert.equal(arenaObstacles(added, models, 'floating').length, 2);
  });

  test('ids come from the name', () => {
    assert.equal(arenaId('Rock Garden'), 'rock-garden');
    assert.equal(arenaId('Rock Garden', new Set(['rock-garden', 'rock-garden-2'])), 'rock-garden-3');
    assert.equal(arenaId('★★'), 'arena');
    assert.equal(arenaId('Évoli’s Wood'), 'evoli-s-wood');
  });

  test('a fighter walking into a trunk stops at it and slides round; without it, walks on', () => {
    const tree = { x: 0, z: 0, r: 0.5 };
    const s = createRealtime(voltorb, linoone, { seed: 3, mode: 'pvp', obstacles: [tree] });
    const [a] = s.fighters;
    for (let i = 0; i < 90; i++) step(s, [walk(Math.SQRT1_2, -Math.SQRT1_2), idle()]);
    assert.ok(Math.hypot(a.x, a.z) >= tree.r + a.radius - 1e-6, 'not inside the trunk');
    assert.ok(a.x < 0, 'still on its own side');
    const open = createRealtime(voltorb, linoone, { seed: 3, mode: 'pvp' });
    for (let i = 0; i < 90; i++) step(open, [walk(Math.SQRT1_2, -Math.SQRT1_2), idle()]);
    assert.ok(open.fighters[0].x > a.x + 0.5, 'nothing in the way: further on');
  });

  test('a shot stops on a trunk; a jump clears a rock', () => {
    const s = createRealtime(voltorb, linoone, { seed: 5, mode: 'pvp', obstacles: [{ x: 0, z: 0, r: 0.6 }] });
    const foe = s.fighters[1];
    const hp = foe.hp;
    const events = [];
    for (let i = 0; i < Math.round(2 / STEP); i++) events.push(...step(s, [i === 0 ? { ...idle(), use: 0 } : idle(), idle()]));
    assert.equal(foe.hp, hp, 'the trunk took the shot');
    assert.ok(events.some((e) => e.type === 'burst' && e.fizzle), 'it bursts on the trunk');

    const rock = { x: 0, z: 0, r: 0.4, h: 0.3 };
    const j = createRealtime(voltorb, linoone, { seed: 5, mode: 'pvp', obstacles: [rock] });
    const a = j.fighters[0];
    a.x = -0.7; a.z = 0; a.y = 1; a.vy = 2; // in the air over it
    step(j, [walk(1, 0), idle()]);
    assert.ok(Math.hypot(a.x, a.z) < rock.r + a.radius, 'over the rock, not pushed off it');
  });

  test('the computer goes round a trunk to reach its rival', () => {
    const s = createRealtime(voltorb, linoone, { seed: 11, obstacles: [{ x: 0, z: 0, r: 0.9 }], difficulty: 'hard' });
    const [me, cpu] = s.fighters;
    const start = Math.hypot(cpu.x - me.x, cpu.z - me.z);
    let closest = start;
    for (let i = 0; i < Math.round(8 / STEP) && !s.over; i++) {
      step(s, [idle(), null]);
      closest = Math.min(closest, Math.hypot(cpu.x - me.x, cpu.z - me.z));
    }
    assert.ok(closest < start - 1, `it came closer (from ${start.toFixed(1)} m to ${closest.toFixed(1)} m)`);
    assert.equal(typeof aiIntent, 'function');
  });

  test('bad obstacles are ignored', () => {
    const s = createRealtime(voltorb, linoone, { obstacles: [{ x: NaN, z: 0, r: 1 }, { x: 1, z: 1, r: 0 }, { x: 2, z: 2, r: 0.5 }] });
    assert.deepEqual(s.obstacles, [{ x: 2, z: 2, r: 0.5, h: Infinity }]);
  });
});
