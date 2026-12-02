// The zoom-in code reader's geometry (public/js/vision/codeStrip.js): where the code strip is in the
// photo, and how much to enlarge it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_STRIPS, cardHeight, squareToQuad, stripQuad, stripSize, uprightCorners, zoomFor } from '../public/js/vision/codeStrip.js';

const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
const upright = [{ x: 100, y: 50 }, { x: 730, y: 50 }, { x: 730, y: 930 }, { x: 100, y: 930 }]; // 630 × 880

test('the strip of an upright card, straight on, is that part of its rectangle', () => {
  const q = stripQuad(upright, [0, 0.9, 0.5, 1]);
  assert.ok(near(q[0].x, 100) && near(q[0].y, 50 + 880 * 0.9));
  assert.ok(near(q[2].x, 100 + 315) && near(q[2].y, 930));
});

test('a card lying sideways: the strip is at its bottom left as the card reads, not the photo\'s', () => {
  // The same card turned a quarter (top to the right): TL/TR/BR/BL in the photo.
  const sideways = [{ x: 50, y: 100 }, { x: 930, y: 100 }, { x: 930, y: 730 }, { x: 50, y: 730 }];
  assert.deepEqual(uprightCorners(sideways)[0], sideways[3], 'turned the way warpCard turns it');
  const [tl] = stripQuad(sideways, [0, 0.9, 0.5, 1]);
  // The card's bottom-left corner lands at the photo's top-left, its bottom edge along the left.
  assert.ok(near(tl.x, 50 + 880 * 0.9) && near(tl.y, 730), JSON.stringify(tl));
  assert.ok(near(cardHeight(sideways), 880));
});

test('upside down, the strip is at the photo\'s top right', () => {
  const [tl, , br] = stripQuad(upright, [0, 0.9, 0.5, 1], { flipped: true });
  assert.ok(near(tl.x, 730) && near(tl.y, 50 + 880 * 0.1));
  assert.ok(near(br.x, 730 - 315) && near(br.y, 50));
});

test('in perspective, the map is exact at the corners and keeps straight lines straight', () => {
  const tilted = [{ x: 120, y: 80 }, { x: 640, y: 60 }, { x: 700, y: 900 }, { x: 60, y: 860 }];
  const at = squareToQuad(tilted);
  for (const [u, v, i] of [[0, 0, 0], [1, 0, 1], [1, 1, 2], [0, 1, 3]]) assert.ok(near(at(u, v).x, tilted[i].x, 1e-6) && near(at(u, v).y, tilted[i].y, 1e-6));
  // The middle of the bottom edge is on the straight line between its corners.
  const m = at(0.5, 1);
  const cross = (tilted[2].x - tilted[3].x) * (m.y - tilted[3].y) - (tilted[2].y - tilted[3].y) * (m.x - tilted[3].x);
  assert.ok(Math.abs(cross) < 1e-6);
});

test('the enlargement aims at ~32 px capitals: more for a small card, never a shrink, capped', () => {
  // A card 880 px tall has capitals of ~18 px: about ×1.7.
  assert.ok(near(zoomFor(880), 32 / (880 * 0.021), 1e-9));
  assert.equal(zoomFor(4000), 1, 'big enough already: not shrunk');
  assert.equal(zoomFor(100), 6, 'a tiny card: capped (beyond that only blur grows)');
  const strip = stripQuad(upright, CODE_STRIPS.left);
  const { width, aspect } = stripSize(strip, 2);
  assert.ok(near(width, 630 * (CODE_STRIPS.left[2] - CODE_STRIPS.left[0]) * 2, 1));
  assert.ok(aspect > 2.5, 'a long thin strip');
});

test('the number is picked out of a code line\'s marks, past the boxed mark and set code', async () => {
  const { numberSpan } = await import('../public/js/vision/codeStrip.js');
  const glyph = (x, w = 14, h = 20, y = 26) => ({ x, y, w, h });
  const marks = [
    { x: 40, y: 8, w: 40, h: 46 }, // the regulation mark's box (too tall for print)
    glyph(52), // "G" inside it
    { x: 95, y: 6, w: 110, h: 48 }, // the set code's box
    glyph(105), glyph(121), glyph(137), glyph(160, 10, 14), glyph(172, 10, 14), // "PAL" and small "EN"
    // "066/193": 0, 6, 6, /, 1, 9, 3
    glyph(230), glyph(246), glyph(262), glyph(278, 10, 22, 25), glyph(292, 9), glyph(303), glyph(319),
  ];
  const span = numberSpan(marks, 32);
  assert.equal(span?.x0, 230);
  assert.equal(span.x1, 333);
  // Blur merged "066" into one mark: still one number, counted by its width.
  const merged = numberSpan([glyph(52), glyph(105), glyph(121), glyph(137), { x: 230, y: 26, w: 46, h: 20 }, glyph(278, 10, 22, 25), glyph(292, 9), glyph(303), glyph(319)], 32);
  assert.equal(merged?.x0, 230);
  assert.equal(numberSpan([glyph(10), glyph(28)], 32), null, 'no word wide enough to be a number');
});
