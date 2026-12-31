// The rules still do what was recorded in contracts/golden: another client's rules are checked against
// the same files, so they can't drift apart unnoticed. If a rule was meant to change: npm run golden,
// and say so in the pull request (the C# rules must follow).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { difference, record, recorded } from '../scripts/golden.mjs';

describe('the rules match their recordings', () => {
  const now = record();
  for (const [name, data] of Object.entries(now)) {
    test(name, () => assert.equal(difference(data, recorded(name)), null, 'a rule changed; if that was the point: npm run golden'));
  }
  test('they cover every way of moving and every battle event that matters', () => {
    const modes = new Set(now['movement.json'].recordings.flatMap((r) => r.states.map((s) => s.mode)));
    for (const mode of ['walk', 'fall', 'glide', 'mantle', 'swim', 'skydive', 'paraglide', 'ride']) assert.ok(modes.has(mode), mode);
    const events = new Set(now['realtime-battles.json'].recordings.flatMap((r) => r.events.map((e) => e.type)));
    for (const type of ['hit', 'miss', 'evade', 'dodge', 'dodgeJump', 'airDash', 'boost', 'heal', 'weather', 'zone', 'ringout', 'ko', 'end']) assert.ok(events.has(type), type);
  });
  test('a difference is found and named', () => {
    assert.equal(difference({ a: [1, 2] }, { a: [1, 2 + 1e-9] }), null, 'the last digits may differ');
    assert.match(difference({ a: [1, 2] }, { a: [1, 3] }), /^a\.1: 2, recorded 3/);
    assert.match(difference({ a: 1, b: 2 }, { a: 1 }), /^b/);
    assert.match(difference({ a: null }, { a: 0 }), /^a/);
  });
});
