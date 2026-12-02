// Cards that touch: two (or three) cards laid edge to edge make one outline the finder can take for a
// single card. Two side by side are 126 × 88 mm (long:short 1.43); one card lying sideways is 88 × 63
// (1.40): the shape alone can't tell them apart, and a sideways card even has a straight line across its
// middle (the bottom of its picture's frame). So an outline is split only on two pieces of evidence:
//   1. a seam: a straight edge across the whole outline near where the cards would meet, all the way
//      from one side to the other, right into both ends (a picture's frame stops short of the card's
//      plain border: that is what tells an upright card's picture frame from a seam);
//   2. the seam is clean all the way through; or both pieces have their own border line beside it (each
//      card's frame, a few % in from its edge); or a card found elsewhere in the photo is one piece's size.
// Pure: it reads the gradient image the finder already made (tested in Node).

import { CARD_ASPECT, dist, lerp, orderCorners, polygonArea } from './geometry.js';

const sampler = (grad, W, H) => (x, y) => {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H) return -1;
  return grad[yi * W + xi];
};

/** Mean gradient along a-b (the middle 80% of it), the strongest within `band` px either side. */
function strength(sample, a, b, { samples = 48, band = 1, from = 0.1, to = 0.9 } = {}) {
  const len = dist(a, b) || 1;
  const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  let sum = 0;
  let inside = 0;
  for (let k = 0; k < samples; k++) {
    const p = lerp(a, b, from + ((to - from) * k) / (samples - 1));
    let g = sample(p.x, p.y);
    for (let d = 1; d <= band; d++) g = Math.max(g, sample(p.x + n.x * d, p.y + n.y * d), sample(p.x - n.x * d, p.y - n.y * d));
    if (g >= 0) { sum += g; inside++; }
  }
  return inside > samples * 0.5 ? sum / inside : 0;
}

/**
 * How much of the line a-b is a clear edge: the share of points along it (end to end) where the gradient
 * is at least `level`. A seam between cards runs the whole way; a picture's frame stops short of the border.
 */
export function coverage(sample, a, b, level, { samples = 60, band = 1, from = 0.02, to = 0.98 } = {}) {
  const len = dist(a, b) || 1;
  const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  let hit = 0;
  for (let k = 0; k < samples; k++) {
    const p = lerp(a, b, from + ((to - from) * k) / (samples - 1));
    let g = sample(p.x, p.y);
    for (let d = 1; d <= band; d++) g = Math.max(g, sample(p.x + n.x * d, p.y + n.y * d), sample(p.x - n.x * d, p.y - n.y * d));
    if (g >= level) hit++;
  }
  return hit / samples;
}

/**
 * Split `quad` (TL, TR, BR, BL) into the k touching cards it may hold, or return null. `peers`: quads of
 * other cards found in the same photo (their size backs a split). Returns the pieces' quads.
 */
export function splitMultiples(quad, grad, W, H, { peers = [], seam = 0.8, frame = 0.55, report = null } = {}) {
  const sample = sampler(grad, W, H);
  let [tl, tr, br, bl] = quad;
  // Work with the long sides as "top" (tl→tr) and "bottom" (bl→br).
  const across = (dist(tl, tr) + dist(bl, br)) / 2;
  const down = (dist(tl, bl) + dist(tr, br)) / 2;
  if (down > across) [tl, tr, br, bl] = [bl, tl, tr, br];
  const long = Math.max(across, down);
  const short = Math.min(across, down);
  const sides = [[tl, tr], [tr, br], [br, bl], [bl, tl]].map(([a, b]) => strength(sample, a, b));
  const typical = [...sides].sort((a, b) => a - b)[1] || 1; // (the second weakest: one side may touch something)
  const level = typical * 0.45;
  report?.({ ratio: long / short });
  // An outline the size of a card found elsewhere, with none found the size of a piece, is one card.
  const whole = polygonArea(quad);
  const like = (k) => peers.some((p) => { const a = polygonArea(p); return a > (whole / k) * 0.75 && a < (whole / k) * 1.33; });
  if (like(1) && !like(2) && !like(3)) return null;
  // Nor are pieces much smaller than the cards found elsewhere (half a card is card-shaped too).
  const areas = peers.map(polygonArea).sort((a, b) => a - b);
  const cardArea = areas.length ? areas[Math.floor(areas.length / 2)] : 0;
  const cardShare = (short * CARD_ASPECT) / long; // one card's width, as a share of the long sides
  for (const k of [2, 3]) {
    // (Longer allowed than shorter: an outline that ran on past the cards is common, one cut short isn't.)
    const off = long / short - k * CARD_ASPECT;
    if (off < -0.1 || off > 0.15) continue;
    if (whole / k < cardArea * 0.6) continue;
    const cuts = [];
    for (let i = 1; i < k; i++) {
      // Where the seam is: the clearest full-length line near i/k (it may lean a little against the outline).
      let best = null;
      for (let t = i / k - 0.07; t <= i / k + 0.07 + 1e-9; t += 0.005) {
        for (let lean = -0.02; lean <= 0.02 + 1e-9; lean += 0.005) {
          const cov = coverage(sample, lerp(tl, tr, t), lerp(bl, br, t + lean), level);
          if (!best || cov > best.cov) best = { top: t, bottom: t + lean, cov };
        }
      }
      report?.({ k, seam: best });
      if (best.cov < seam) return null;
      // Then onto the middle of the edge (the coarse search only knows a line is on the edge, not where
      // its middle is): the strongest line nearby that is still as complete.
      let mid = { ...best, g: strength(sample, lerp(tl, tr, best.top), lerp(bl, br, best.bottom), { band: 0, from: 0.02, to: 0.98 }) };
      for (let dt = -0.01; dt <= 0.01 + 1e-9; dt += 0.0025) {
        for (let dl = -0.01; dl <= 0.01 + 1e-9; dl += 0.0025) {
          const a = lerp(tl, tr, best.top + dt);
          const b = lerp(bl, br, best.bottom + dt + dl);
          const g = strength(sample, a, b, { band: 0, from: 0.02, to: 0.98 });
          if (g > mid.g && coverage(sample, a, b, level) >= best.cov - 0.05) mid = { top: best.top + dt, bottom: best.bottom + dt + dl, cov: best.cov, g };
        }
      }
      best = { top: mid.top, bottom: mid.bottom, cov: mid.cov };
      // A seam reaches right to both ends, across the cards' plain borders (3–8% of the way in: past the
      // rounded corners, which leave a notch); a picture's frame (an upright card's, say, at half its
      // height) stops short, inside the border.
      const a = lerp(tl, tr, best.top);
      const b = lerp(bl, br, best.bottom);
      const ends = Math.min(coverage(sample, a, b, level, { samples: 12, from: 0.03, to: 0.08 }), coverage(sample, a, b, level, { samples: 12, from: 0.92, to: 0.97 }));
      report?.({ k, ends });
      if (ends < 0.6) return null;
      // Each card's own border line beside the seam (a few % of a card's width in from its edge), on both sides.
      const borderAt = (dir) => {
        let most = 0;
        for (let off = 0.02; off <= 0.08 + 1e-9; off += 0.005) {
          const d = dir * off * cardShare;
          most = Math.max(most, coverage(sample, lerp(tl, tr, best.top + d), lerp(bl, br, best.bottom + d), level, { from: 0.06, to: 0.94 }));
        }
        return most;
      };
      cuts.push({ ...best, ends, borders: Math.min(borderAt(-1), borderAt(1)) });
    }
    // A card found elsewhere the size of one piece.
    const sized = like(k);
    report?.({ k, cuts, sized });
    // Enough: a clean seam right through both ends; or a seam with each card's border beside it; or a
    // fainter one with a card of that size found elsewhere in the photo.
    const enough = (c) => (c.cov >= 0.95 && c.ends >= 0.85) || c.borders >= frame || (sized && c.borders >= frame * 0.5);
    if (!cuts.every(enough)) continue;
    // The pieces: between the seams, and a card's width beyond the first and last (an outline that ran on
    // past the cards, into the table or the next card, or stopped short of the last one's edge, doesn't
    // change the cards' size).
    const edges = [
      { top: cuts[0].top - cardShare, bottom: cuts[0].bottom - cardShare },
      ...cuts,
      { top: cuts.at(-1).top + cardShare, bottom: cuts.at(-1).bottom + cardShare },
    ];
    const pieces = [];
    for (let i = 0; i < k; i++) {
      const a = lerp(tl, tr, edges[i].top);
      const b = lerp(tl, tr, edges[i + 1].top);
      const c = lerp(bl, br, edges[i + 1].bottom);
      const d = lerp(bl, br, edges[i].bottom);
      pieces.push(orderCorners([a, b, c, d])); // (TL, TR, BR, BL in the photo)
    }
    return pieces;
  }
  return null;
}

/** Cut an outline in two across its long sides at `t` (0–1; the middle by default): the cropper's "Split". */
export function splitInTwo(quad, t = 0.5) {
  let [tl, tr, br, bl] = quad;
  if ((dist(tl, bl) + dist(tr, br)) > (dist(tl, tr) + dist(bl, br))) [tl, tr, br, bl] = [bl, tl, tr, br];
  const m1 = lerp(tl, tr, t);
  const m2 = lerp(bl, br, t);
  return [orderCorners([tl, m1, m2, bl]), orderCorners([m1, tr, br, m2])];
}
