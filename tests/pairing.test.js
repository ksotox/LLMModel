import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPairing, PAIRING, pairingCode } from '../server/pairing.js';

const make = () => {
  const clock = { now: 0 };
  const made = [];
  return { clock, made, pairing: createPairing({ now: () => clock.now, makeKey: (who) => { made.push(who); return 'the-key'; } }) };
};

test('a code is read however it was typed', () => {
  assert.equal(pairingCode(' abcd 2345 '), 'ABCD-2345');
  assert.equal(pairingCode('ABCD-2345'), 'ABCD-2345');
  const { code } = make().pairing.ask('x', 'a');
  assert.match(code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
});

test('no key is made before someone says yes, nor after the code ran out', () => {
  const { clock, made, pairing } = make();
  const first = pairing.ask('Game', 'a');
  clock.now = PAIRING.minutes * 60_000;
  assert.throws(() => pairing.answer(first.code, { allow: true, userId: 1 }), { status: 404 });
  assert.deepEqual(pairing.collect(first.secret), { state: 'gone' });
  const second = pairing.ask('Game', 'a');
  pairing.answer(second.code, { allow: true, userId: 7, canEdit: true });
  assert.deepEqual(made, []);
  assert.deepEqual(pairing.collect(second.secret), { state: 'ready', key: 'the-key' });
  assert.deepEqual(made, [{ userId: 7, canEdit: true, name: 'Game' }]);
});

test('asking is limited: a few per address, and the oldest makes room', () => {
  const { pairing } = make();
  for (let i = 0; i < PAIRING.perAddress; i++) pairing.ask('Game', 'a');
  assert.throws(() => pairing.ask('Game', 'a'), { status: 429 });
  const first = pairing.ask('Mine', 'b');
  for (let i = 0; i < PAIRING.most; i++) pairing.ask('Game', `c${i}`);
  assert.deepEqual(pairing.collect(first.secret), { state: 'gone' });
  assert.equal(pairing.ask('<b>\u0000x</b>'.padEnd(200, 'y'), 'd').code.length, 9);
});
