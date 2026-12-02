// Touching cards split apart (public/js/vision/split.js), on drawn gradient images.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitInTwo, splitMultiples } from '../public/js/vision/split.js';

const W = 700;
const H = 400;
const canvas = () => new Float32Array(W * H);
/** A straight edge from (x0, y0) to (x1, y1), 2 px wide, of strength g. */
function line(grad, x0, y0, x1, y1, g = 100) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / n);
    const y = Math.round(y0 + ((y1 - y0) * i) / n);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) if (x + dx < W && y + dy < H) grad[(y + dy) * W + x + dx] = g;
  }
}
const rect = (grad, x0, y0, x1, y1, g) => { line(grad, x0, y0, x1, y0, g); line(grad, x1, y0, x1, y1, g); line(grad, x1, y1, x0, y1, g); line(grad, x0, y1, x0, y0, g); };
/** An upright card at (x, y), w wide: its edge and its border's inner line (4% in). */
function card(grad, x, y, w) {
  const h = w / (63 / 88);
  rect(grad, x, y, x + w, y + h, 120);
  const b = w * 0.04;
  rect(grad, x + b, y + b, x + w - b, y + h - b, 80);
}
const quad = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

test('two cards touching side by side are split at their seam', () => {
  const grad = canvas();
  const w = 200;
  const h = w / (63 / 88);
  card(grad, 100, 50, w);
  card(grad, 300, 50, w);
  const pieces = splitMultiples(quad(100, 50, 500, 50 + h), grad, W, H);
  assert.equal(pieces?.length, 2);
  assert.ok(Math.abs(pieces[0][1].x - 300) < 4 && Math.abs(pieces[1][0].x - 300) < 4, `cut at ${pieces[0][1].x.toFixed(1)}`);
});

test('one card lying sideways is not split, though its picture\'s frame crosses its middle', () => {
  const grad = canvas();
  // 88 × 63 lying down: 400 × 286.
  const x0 = 100;
  const y0 = 50;
  const L = 400;
  const S = L * (63 / 88);
  rect(grad, x0, y0, x0 + L, y0 + S, 120);
  const b = S * 0.04;
  rect(grad, x0 + b, y0 + b, x0 + L - b, y0 + S - b, 80);
  // The picture's frame: across the card at half its length, from 7% to 93% of its width (not to the border).
  line(grad, x0 + L * 0.5, y0 + S * 0.07, x0 + L * 0.5, y0 + S * 0.93, 110);
  line(grad, x0 + L * 0.1, y0 + S * 0.07, x0 + L * 0.1, y0 + S * 0.93, 110);
  assert.equal(splitMultiples(quad(x0, y0, x0 + L, y0 + S), grad, W, H), null);
});

test('an upright card is not split across its picture\'s frame (double lines, stopping short of the border)', () => {
  const grad = canvas();
  const w = 230;
  const h = w / (63 / 88);
  card(grad, 200, 40, w);
  for (const dy of [-5, 0, 5]) line(grad, 200 + w * 0.07, 40 + h * 0.5 + dy, 200 + w * 0.93, 40 + h * 0.5 + dy, 110);
  assert.equal(splitMultiples(quad(200, 40, 200 + w, 40 + h), grad, W, H), null);
});

test('three in a row are split in three; a lone card of the right size makes a fainter seam enough', () => {
  const grad = canvas();
  const w = 150;
  const h = w / (63 / 88);
  for (const x of [50, 200, 350]) card(grad, x, 60, w);
  const pieces = splitMultiples(quad(50, 60, 500, 60 + h), grad, W, H);
  assert.equal(pieces?.length, 3);
  // A pair whose border lines are faint (a full-art card) and whose seam is broken in the middle (glare):
  // split only with a card of that size found nearby.
  const g2 = canvas();
  const ww = 180;
  const hh = ww / (63 / 88);
  rect(g2, 60, 40, 60 + ww * 2, 40 + hh, 120);
  line(g2, 60 + ww, 40, 60 + ww, 40 + hh * 0.45, 120); // the seam, with a gap
  line(g2, 60 + ww, 40 + hh * 0.53, 60 + ww, 40 + hh, 120);
  line(g2, 60 + ww - 7, 40 + hh * 0.3, 60 + ww - 7, 40 + hh * 0.7, 80); // faint, partial borders
  line(g2, 60 + ww + 7, 40 + hh * 0.3, 60 + ww + 7, 40 + hh * 0.7, 80);
  const pair = quad(60, 40, 60 + ww * 2, 40 + hh);
  assert.equal(splitMultiples(pair, g2, W, H), null, 'no evidence of a second card');
  assert.equal(splitMultiples(pair, g2, W, H, { peers: [quad(500, 40, 500 + ww, 40 + hh)] })?.length, 2, 'Silvally beside them is the size of one piece');
});

test('a clean seam right through both ends is enough on its own; an outline that ran on is not stretched over', () => {
  const grad = canvas();
  const w = 180;
  const h = w / (63 / 88);
  rect(grad, 80, 40, 80 + w * 2, 40 + h, 120);
  line(grad, 80 + w, 40, 80 + w, 40 + h, 120); // the seam; no border lines at all
  // The outline runs 30 px on past the right-hand card (into the next one).
  const pieces = splitMultiples(quad(80, 40, 80 + w * 2 + 30, 40 + h), grad, W, H);
  assert.equal(pieces?.length, 2);
  assert.ok(Math.abs(pieces[1][1].x - (80 + w * 2)) < 6, `right piece ends at ${pieces[1][1].x.toFixed(1)}`);
});

test('the cropper\'s Split cuts an outline across its long sides, either way round', () => {
  const [a, b] = splitInTwo(quad(0, 0, 200, 140));
  assert.deepEqual([a[1].x, b[0].x], [100, 100]);
  const halves = splitInTwo(quad(0, 0, 140, 200)).map((q) => [Math.min(...q.map((p) => p.y)), Math.max(...q.map((p) => p.y))]).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(halves, [[0, 100], [100, 200]]);
});

test('half of a card is not split into quarters when whole cards are found beside it', () => {
  const grad = canvas();
  const w = 200;
  const h = w / (63 / 88);
  // The lower half of an upright card (card-shaped, lying sideways) with a clean line down its middle.
  const top = 50 + h / 2;
  rect(grad, 100, top, 100 + w, 50 + h, 120);
  line(grad, 100 + w / 2, top, 100 + w / 2, 50 + h, 120);
  const half = quad(100, top, 100 + w, 50 + h);
  assert.equal(splitMultiples(half, grad, W, H, { peers: [quad(400, 50, 400 + w, 50 + h)] }), null);
});
