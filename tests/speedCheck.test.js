import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkAt, checkReport, LENGTH, PARTS, SETTLE, VIEWS } from '../public/js/sanctuary/speedCheck.js';
import { frameStats } from '../public/js/game/frameStats.js';
import { inLakeWater, pathDistance } from '../public/js/sanctuary/terrain.js';

describe('the speed check (F8)', () => {
  test('goes through every part once, in order, and ends', () => {
    const seen = [];
    for (let t = 0; t < LENGTH; t += 0.1) { const { part } = checkAt(t); if (seen.at(-1) !== part) seen.push(part); }
    assert.deepEqual(seen, PARTS.map((_, i) => i));
    assert.equal(checkAt(LENGTH), null);
    assert.equal(checkAt(-1), null);
  });
  test('measures a view only after it has settled', () => {
    assert.equal(checkAt(SETTLE - 0.01).measuring, false);
    assert.equal(checkAt(SETTLE + 0.01).measuring, true);
  });
  test('no view stands in the lake, and the plaza view is clear of the paths’ signs', () => {
    for (const v of VIEWS) assert.equal(inLakeWater(v.from[0], v.from[1]), false, v.id);
    assert.ok(pathDistance(...VIEWS[0].from) < 20);
  });
  test('the report holds the numbers and the pictures, with names made safe', () => {
    const page = checkReport({ game: 'A <b>', screen: '1 × 1', level: 'high', card: 'x' }, [{ name: 'Here', stats: frameStats([10, 10, 20]), picture: 'data:,x' }, { name: 'There', stats: frameStats([]), picture: null }]);
    assert.match(page, /A &lt;b&gt;/);
    assert.match(page, /<td>Here<\/td><td>75<\/td><td>50<\/td>/);
    assert.equal(page.match(/<img /g).length, 1);
  });
});
