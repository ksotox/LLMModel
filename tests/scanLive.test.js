// The live scanner's sums (public/js/scan/live.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectionSize, heldStill, toPicture, zoomRect } from '../public/js/scan/live.js';

const card = (x, y, w = 200) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + w * 1.4 }, { x, y: y + w * 1.4 }];

test('the finder works on a small copy of the camera picture, the same shape', () => {
  assert.deepEqual(detectionSize(3840, 2160), { width: 1024, height: 576 });
  assert.deepEqual(detectionSize(2160, 3840), { width: 576, height: 1024 }, 'an iPhone held upright');
  assert.deepEqual(detectionSize(640, 480), { width: 640, height: 480 }, 'never enlarged');
});

test('a digital zoom keeps the middle of the picture', () => {
  assert.deepEqual(zoomRect(4000, 3000, 2), { x: 1000, y: 750, width: 2000, height: 1500 });
  assert.deepEqual(zoomRect(4000, 3000, 1), { x: 0, y: 0, width: 4000, height: 3000 });
  const q = toPicture([card(10, 20, 100)], 2, { x: 1000, y: 750 });
  assert.deepEqual(q[0][0], { x: 1020, y: 790 });
});

test('cards held still: matched by nearest, not by the order the finder lists them', () => {
  const a = card(100, 100);
  const b = card(500, 100);
  assert.ok(heldStill([a, b], [b, a]), 'the same two cards, listed the other way round');
  assert.ok(heldStill([a, b], [card(105, 104), card(497, 98)]), 'a hand-held wobble of a few pixels');
  assert.ok(!heldStill([a, b], [card(140, 100), b]), 'one card moved a fifth of its width');
  assert.ok(heldStill([a, b, card(900, 100)], [a, b]), 'one card at the edge dropped out of view');
  assert.ok(!heldStill([a], [a, b]), 'a new card came into view: not yet');
  assert.ok(!heldStill([], [a]));
});
