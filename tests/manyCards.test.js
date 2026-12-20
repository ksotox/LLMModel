// Many small cards on a table (the card finder's second look, vision.js MANY_CARDS): cutting outlines
// that hold two or three cards, fitting a card-sized rectangle, telling cards from bare table, and
// edges read across one direction only. All pure: no OpenCV.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { polygonArea } from '../public/js/vision/geometry.js';
import { fitCardSize, insideDetail, sideAcross, splitDoubles } from '../public/js/vision/detect.js';
import { MANY_CARDS, mayBeManyCards } from '../public/js/vision.js';

const rect = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const outline = (quad, label = 'edges') => ({ quad, area: polygonArea(quad), score: 1, support: 1, label });
// Six ordinary cards, 63 × 88, in a row with gaps.
const sixCards = () => Array.from({ length: 6 }, (_, i) => outline(rect(i * 80, 0, 63, 88)));
const asIs = (q) => ({ quad: q, support: 1 });
const near = (a, b, tol) => a.every((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) <= tol);

describe('cutting outlines that hold several cards', () => {
  test('two cards side by side, outlined as one, become two cards', () => {
    const pair = outline(rect(0, 200, 63 * 2 + 6, 88));
    const out = splitDoubles([...sixCards(), pair], asIs);
    assert.equal(out.length, 8);
    const pieces = out.filter((c) => c.split);
    assert.equal(pieces.length, 2);
    assert.ok(near(pieces[0].quad, rect(0, 200, 63, 88), 1.5));
    assert.ok(near(pieces[1].quad, rect(69, 200, 63, 88), 1.5));
  });

  test('three in a row become three, including the middle one', () => {
    const three = outline(rect(0, 200, 63 * 3 + 12, 88));
    const pieces = splitDoubles([...sixCards(), three], asIs).filter((c) => c.split);
    assert.equal(pieces.length, 3);
    assert.ok(near(pieces[1].quad, rect(69, 200, 63, 88), 1.5));
  });

  test('two cards stacked one above the other are cut across the other way', () => {
    const pair = outline(rect(0, 200, 63, 88 * 2 + 6));
    const pieces = splitDoubles([...sixCards(), pair], asIs).filter((c) => c.split);
    assert.equal(pieces.length, 2);
    assert.ok(near(pieces[1].quad, rect(0, 294, 63, 88), 1.5));
  });

  test('left alone: a few outlines only, an outline a little big, or one of the wrong shape', () => {
    const pair = outline(rect(0, 200, 132, 88));
    assert.equal(splitDoubles([...sixCards().slice(0, 3), pair], asIs).length, 4, 'too few cards to know the size');
    const big = outline(rect(0, 200, 70, 96)); // 1.2 × a card: its own card, outlined loosely
    assert.equal(splitDoubles([...sixCards(), big], asIs).filter((c) => c.split).length, 0);
    const square = outline(rect(0, 200, 105, 105)); // twice a card's area, but not two cards' shape
    assert.equal(splitDoubles([...sixCards(), square], asIs).filter((c) => c.split).length, 0);
  });

  test('a piece that does not come out card-shaped keeps the outline whole', () => {
    const pair = outline(rect(0, 200, 132, 88));
    const squash = (q) => ({ quad: rect(q[0].x, q[0].y, 63, 50), support: 1 });
    const out = splitDoubles([...sixCards(), pair], squash);
    assert.ok(out.includes(pair));
  });
});

describe('fitting a card of the usual size', () => {
  test('an outline a little off its card moves and turns onto it', () => {
    const card = rect(100, 100, 63, 88);
    const off = rect(108, 94, 63, 88).map((p) => {
      const a = (3 * Math.PI) / 180; // and turned 3°
      return { x: 139.5 + (p.x - 139.5) * Math.cos(a) - (p.y - 138) * Math.sin(a), y: 138 + (p.x - 139.5) * Math.sin(a) + (p.y - 138) * Math.cos(a) };
    });
    const closeness = (q) => -q.reduce((s, p, i) => s + Math.hypot(p.x - card[i].x, p.y - card[i].y), 0);
    const fit = fitCardSize(off, 63 * 88, closeness);
    assert.ok(near(fit.quad, card, 3), JSON.stringify(fit.quad));
  });

  test('a sideways outline gets a sideways card', () => {
    const fit = fitCardSize(rect(0, 0, 88, 63), 63 * 88, () => 0);
    const [tl, tr, , bl] = fit.quad;
    assert.ok(Math.hypot(tr.x - tl.x, tr.y - tl.y) > Math.hypot(bl.x - tl.x, bl.y - tl.y));
  });
});

describe('card or bare table, edges one way', () => {
  test('a busy card face has more detail inside than plain table', () => {
    const W = 200;
    const H = 100;
    const grad = new Float32Array(W * H);
    for (let y = 10; y < 90; y++) for (let x = 10; x < 70; x++) grad[y * W + x] = (x * 7 + y * 13) % 40; // a card's picture
    assert.ok(insideDetail(rect(10, 10, 60, 80), grad, W, H) > 10);
    assert.equal(insideDetail(rect(120, 10, 60, 80), grad, W, H), 0);
  });

  test('a side counts only the edge running along it', () => {
    const W = 100;
    const H = 100;
    const tensor = { xx: new Float32Array(W * H), yy: new Float32Array(W * H), xy: new Float32Array(W * H) };
    // A vertical edge at x = 50: the brightness changes left to right (gx strong, gy none).
    for (let y = 0; y < H; y++) tensor.xx[y * W + 50] = 100 * 100;
    const [top, right] = sideAcross(rect(20, 20, 30, 40), tensor, W, H);
    assert.ok(right > 90, `right side on the edge: ${right}`);
    assert.equal(top, 0); // the top side crosses the edge once, at its end, and doesn't count it
    // Turned 90°, the same edge strength read across a horizontal side is nothing.
    const crossing = sideAcross([{ x: 45, y: 50 }, { x: 55, y: 50 }, { x: 55, y: 60 }, { x: 45, y: 60 }], tensor, W, H);
    assert.ok(crossing[0] < 10, `a horizontal side crossing it: ${crossing[0]}`);
  });
});

describe('when to look again for many small cards', () => {
  const photo = (w, h) => ({ naturalWidth: w, naturalHeight: h });
  test('a big photo with a few cards (or none) found is looked at again; a small picture or a full binder page is not', () => {
    assert.equal(mayBeManyCards(photo(2576, 1932), []), true);
    assert.equal(mayBeManyCards(photo(2576, 1932), [rect(0, 0, 900, 1200)]), true);
    assert.equal(mayBeManyCards(photo(900, 700), []), false);
    assert.equal(mayBeManyCards(photo(1200, 1600), Array.from({ length: 9 }, () => rect(0, 0, 10, 10))), false);
    assert.deepEqual(MANY_CARDS, { minArea: 0.003, workEdge: 1600 });
  });
});
