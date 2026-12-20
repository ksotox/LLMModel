// The card finder's pipeline: every strategy proposes outlines, the best non-overlapping ones are
// kept, then each is snapped onto the card's real edges. Works on raw RGBA pixels with the OpenCV
// module passed in, so it runs in the page, in a Web Worker, and in Node.

import { CARD_ASPECT, bbox, dist, lerp, overlap, polygonArea, readingOrder, sides } from './geometry.js';
import { collectCandidates } from './contours.js';
import { completePart, edgeSupport, runsOn, snapToEdges } from './snap.js';
import { brightness } from './strategies/brightness.js';
import { edges } from './strategies/edges.js';
import { background, tableDistance } from './strategies/background.js';
import { peelSleeve } from './sleeve.js';
import { lines, straightEdges } from './strategies/lines.js';
import { fitSidesToLines } from './lines.js';
import { splitMultiples } from './split.js';

export const STRATEGIES = { brightness, edges, background, lines };
const DEFAULT_STRATEGIES = ['brightness', 'edges', 'background', 'lines'];

/**
 * Gradient strength, as a Float32Array (row-major, W × H). With a Lab image it is the combined
 * strength over lightness and colour, so a silver border on brown wood (similar in grey) counts.
 */
function gradient(cv, image, tensor = null) {
  const smooth = new cv.Mat();
  cv.GaussianBlur(image, smooth, new cv.Size(3, 3), 0);
  const channels = new cv.MatVector();
  cv.split(smooth, channels);
  const grad = new Float32Array(image.cols * image.rows);
  // (With `tensor`, also the sums of gx², gy² and gx·gy over the channels: the strength across any
  // one direction can then be read back, see sideAcross.)
  if (tensor) for (const k of ['xx', 'yy', 'xy']) tensor[k] = new Float32Array(grad.length);
  const gx = new cv.Mat();
  const gy = new cv.Mat();
  for (let c = 0; c < channels.size(); c++) {
    const ch = channels.get(c);
    cv.Sobel(ch, gx, cv.CV_32F, 1, 0, 3);
    cv.Sobel(ch, gy, cv.CV_32F, 0, 1, 3);
    const dx = gx.data32F; // (a getter that makes a new view each time: read it once)
    const dy = gy.data32F;
    for (let i = 0; i < grad.length; i++) grad[i] += dx[i] * dx[i] + dy[i] * dy[i];
    if (tensor) {
      const { xx, yy, xy } = tensor;
      for (let i = 0; i < grad.length; i++) { xx[i] += dx[i] * dx[i]; yy[i] += dy[i] * dy[i]; xy[i] += dx[i] * dy[i]; }
    }
    ch.delete();
  }
  for (let i = 0; i < grad.length; i++) grad[i] = Math.sqrt(grad[i]);
  for (const m of [smooth, channels, gx, gy]) m.delete();
  return grad;
}

/**
 * Each side's mean edge strength across the side only (the gradient along its normal, from the
 * structure `tensor`), taking the strongest within `band` pixels; -1 for a side mostly off the photo.
 * A card's border runs along the side; the lines of a holo pattern or picture mostly cross it at
 * other angles, so they count for little here.
 */
export function sideAcross(quad, tensor, W, H, { band = 1, samples = 32 } = {}) {
  const { xx, yy, xy } = tensor;
  return quad.map((a, i) => {
    const b = quad[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const at = (x, y) => {
      const xi = Math.round(x);
      const yi = Math.round(y);
      if (xi < 1 || yi < 1 || xi >= W - 1 || yi >= H - 1) return -1;
      const j = yi * W + xi;
      return Math.sqrt(Math.max(0, nx * nx * xx[j] + 2 * nx * ny * xy[j] + ny * ny * yy[j]));
    };
    let sum = 0;
    let inside = 0;
    for (let k = 0; k < samples; k++) {
      const pt = lerp(a, b, 0.12 + (0.76 * k) / (samples - 1));
      let g = at(pt.x, pt.y);
      for (let d = 1; d <= band; d++) g = Math.max(g, at(pt.x + nx * d, pt.y + ny * d), at(pt.x - nx * d, pt.y - ny * d));
      if (g >= 0) { sum += g; inside++; }
    }
    return inside > samples * 0.5 ? sum / inside : -1;
  });
}

/** How far an outline's width:height is from a card's 63:88 (either way round). */
function aspectOff(quad) {
  const { w, h } = sides(quad);
  return Math.abs(Math.min(w, h) / Math.max(w, h) - CARD_ASPECT);
}

/** Distance from point p to the line through a and b. */
const lineDist = (p, a, b) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / (dist(a, b) || 1);

/** How many of `small`'s sides lie along a side of `big` (both ends within `tol` of that side's line). */
export function sharedSides(small, big, tol) {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const [p, q] = [small[i], small[(i + 1) % 4]];
    if (big.some((a, j) => lineDist(p, a, big[(j + 1) % 4]) < tol && lineDist(q, a, big[(j + 1) % 4]) < tol)) n++;
  }
  return n;
}

/**
 * Outlines that are groups of cards or parts of one:
 * - a group holds two or more separate smaller card outlines (each at most 40% of its size): a 2×2
 *   block of binder pockets has a card's shape;
 * - a part lies inside a bigger outline at 30–80% of its size and shares three of its sides: a
 *   card's top half (down to its picture's frame) has a card's shape turned sideways.
 * Near-equal pairs (a card's inner frame, a sleeve around it) are left for the ranking to decide.
 */
export function dropGroupsAndParts(candidates) {
  const inside = (small, big) => small.area < big.area && overlap(small.quad, big.quad) > 0.85;
  const groups = new Set(candidates.filter((big) => {
    const small = candidates.filter((c) => c.area <= big.area * 0.4 && inside(c, big)).sort((x, y) => y.rank - x.rank);
    const separate = [];
    for (const c of small) if (!separate.some((d) => overlap(d.quad, c.quad) > 0.3)) separate.push(c);
    return separate.length >= 2;
  }));
  // (A piece cut from touching cards at their seam is part of a bigger outline on purpose.)
  const isPart = (c) => !c.split && candidates.some((big) => !groups.has(big) && big !== c
    && c.area >= big.area * 0.3 && c.area <= big.area * 0.8 && inside(c, big) && big.rank >= c.rank * 0.5
    && sharedSides(c.quad, big.quad, Math.sqrt(big.area) * 0.025) >= 3);
  return candidates.filter((c) => !groups.has(c) && !isPart(c));
}

/**
 * Many cards of one size: moves and turns a rectangle of exactly the usual card's size (`area`) around
 * the outline (up to `reach` of a card each way, `turns` degrees) and returns the pose whose four sides
 * lie on the strongest edges, by `score(quad)` (higher is better). A card's art frame is smaller than
 * the card, so a fixed-size rectangle settles on the card's own border. Returns { quad, score }.
 */
export function fitCardSize(quad, area, score, { reach = 0.18, step = 0.03, turns = [-6, -4, -2, 0, 2, 4, 6] } = {}) {
  const mid = { x: (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4, y: (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4 };
  const { w, h } = sides(quad);
  const portrait = h >= w;
  const cw = Math.sqrt(area * CARD_ASPECT);
  const ch = Math.sqrt(area / CARD_ASPECT);
  const [bw, bh] = portrait ? [cw, ch] : [ch, cw];
  // The outline's own angle, from its top and bottom sides.
  const ang = (Math.atan2(quad[1].y - quad[0].y, quad[1].x - quad[0].x) + Math.atan2(quad[2].y - quad[3].y, quad[2].x - quad[3].x)) / 2;
  let best = null;
  for (const deg of turns) {
    const a = ang + (deg * Math.PI) / 180;
    const ux = { x: Math.cos(a), y: Math.sin(a) };
    const uy = { x: -Math.sin(a), y: Math.cos(a) };
    for (let i = -reach; i <= reach + 1e-9; i += step) {
      for (let j = -reach; j <= reach + 1e-9; j += step) {
        const c = { x: mid.x + ux.x * i * bw + uy.x * j * bh, y: mid.y + ux.y * i * bw + uy.y * j * bh };
        const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: c.x + (ux.x * sx * bw + uy.x * sy * bh) / 2, y: c.y + (ux.y * sx * bw + uy.y * sy * bh) / 2 }));
        const v = score(q);
        if (!best || v > best.score) best = { quad: q, score: v };
      }
    }
  }
  return best;
}

/** Mean gradient over a grid of points inside the quad (a card's face is busy; bare table is calm). */
export function insideDetail(quad, grad, W, H, n = 9) {
  let sum = 0;
  let count = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= n; j++) {
      const u = i / (n + 1);
      const v = j / (n + 1);
      const p = lerp(lerp(quad[0], quad[1], u), lerp(quad[3], quad[2], u), v);
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      sum += grad[y * W + x];
      count++;
    }
  }
  return count ? sum / count : 0;
}

const NEIGHBOUR_STEPS = [1.02, 1.08, 1.14, 1.2, 1.27, 1.34];
const NEIGHBOUR_TURNS = [0, -3, 3];

/** The quad turned by `deg` degrees about its centre. */
function turn(q, deg) {
  if (!deg) return q;
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  const cos = Math.cos((deg * Math.PI) / 180);
  const sin = Math.sin((deg * Math.PI) / 180);
  return q.map((p) => ({ x: cx + (p.x - cx) * cos - (p.y - cy) * sin, y: cy + (p.x - cx) * sin + (p.y - cy) * cos }));
}

/**
 * Many cards of one size (a table or a page full of them): an outline about two or three cards' size
 * is cards laid edge to edge (or overlapping), outlined as one: a faint seam between two shiny borders
 * doesn't split them. It's cut along its long side into card-sized pieces from each end (and the
 * middle, for three), each fitted to the edges by `refit(quad) → { quad, support }`; kept only when
 * every piece is a card of the usual size.
 */
export function splitDoubles(kept, refit) {
  if (kept.length < 6) return kept;
  const areas = kept.map((c) => polygonArea(c.quad)).sort((a, b) => a - b);
  const med = areas[areas.length >> 1];
  // (Only when most outlines agree on a card's size.)
  if (areas.filter((a) => a > med * 0.75 && a < med * 1.33).length < kept.length * 0.5) return kept;
  const out = [];
  for (const c of kept) {
    const area = polygonArea(c.quad);
    const n = area >= med * 1.3 && area <= med * 2.6 ? 2 : area > med * 2.6 && area <= med * 3.8 ? 3 : 1;
    if (n === 1) { out.push(c); continue; }
    const [tl, tr, br, bl] = c.quad;
    const { w, h } = sides(c.quad);
    // Card-sized pieces from each end (and the middle for three): the outline also holds the gaps.
    // Side by side, the outline's short side is a card's height; one above the other, its width.
    const fits = (x) => x * n >= 0.76 && x * n <= 1.25;
    const t = [(Math.min(w, h) * CARD_ASPECT) / Math.max(w, h), Math.min(w, h) / CARD_ASPECT / Math.max(w, h)].find(fits);
    if (!t) { out.push(c); continue; }
    const starts = n === 2 ? [0, 1 - t] : [0, (1 - t) / 2, 1 - t];
    const strips = starts.map((s0) => (w >= h
      ? [lerp(tl, tr, s0), lerp(tl, tr, s0 + t), lerp(bl, br, s0 + t), lerp(bl, br, s0)]
      : [lerp(tl, bl, s0), lerp(tr, br, s0), lerp(tr, br, s0 + t), lerp(tl, bl, s0 + t)]));
    const pieces = strips.map((q) => {
      const { quad, support } = refit(q);
      const a = polygonArea(quad);
      return { quad, area: a, score: c.score, label: `${c.label}/split${n}`, support, part: false, split: true, rank: c.score * Math.sqrt(a) * support };
    });
    if (pieces.every((p) => aspectOff(p.quad) <= 0.08 && p.area > med * 0.7 && p.area < med * 1.4)) out.push(...pieces);
    else out.push(c);
  }
  return out;
}

/**
 * Find the cards in an image ({ data: RGBA bytes, width, height }, already downscaled for speed).
 * Returns quads in that image's pixels (TL/TR/BR/BL), in reading order. Empty when nothing
 * card-shaped was found. `strategies` names the ways of finding outlines to use.
 */
export function detectQuads(cv, image, { strategies = DEFAULT_STRATEGIES, colourEdges = true, fitLines = true, sleeves = true, neighbours = true, minArea = 0.03, debug = null } = {}) {
  const W = image.width;
  const H = image.height;
  const pad = 12;
  const src = cv.matFromImageData(image);
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  const rgb = new cv.Mat();
  cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
  const lab = new cv.Mat();
  cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
  rgb.delete();
  const padded = new cv.Mat();
  // A dark frame around the photo gives cards that touch the photo's edge a closed outline.
  cv.copyMakeBorder(gray, padded, pad, pad, pad, pad, cv.BORDER_CONSTANT, new cv.Scalar(0));
  const blurred = new cv.Mat();
  cv.GaussianBlur(padded, blurred, new cv.Size(5, 5), 0);
  // Many small cards laid out on a table (findCards' second look, MANY_CARDS): the steps that lean on a
  // grid of same-size cards only run then, so the usual one-card photos work exactly as before.
  const many = minArea <= 0.005;
  // The smallest card looked for, in pixels a side (about). With many small cards, gaps are closed at
  // the card's scale, not the photo's, so cards don't merge across the gaps between them.
  const cardSide = Math.sqrt(W * H * minArea);
  const k = Math.max(3, Math.round(many ? Math.min(Math.min(W, H) * 0.012, cardSide * 0.06) : Math.min(W, H) * 0.012)) | 1;
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(k, k));

  let candidates = [];
  // (minArea: the smallest card, as a share of the photo; a live camera frame with several cards in view passes less.)
  const limits = { offset: pad, minArea: W * H * minArea, maxArea: (W + 2 * pad) * (H + 2 * pad) * 0.995 };
  const prep = {
    cv, src, gray, lab, padded, blurred, kernel, pad, W, H,
    collect: (binary, label) => collectCandidates(cv, binary, { ...limits, label }, candidates),
    add: (candidate) => candidates.push(candidate),
  };
  let straight = null;
  prep.straight = () => (straight ??= straightEdges(prep));
  let table = null;
  prep.table = () => (table ??= tableDistance(lab.data, W, H));
  let grad;
  const tensor = {};
  // How well a quad's four sides lie along edges running their way (many-cards mode only).
  const cardFit = (q) => {
    const v = sideAcross(q, tensor, W, H).filter((x) => x >= 0);
    return v.length ? (Math.min(...v) + v.reduce((t, x) => t + x, 0) / v.length) / 2 : 0;
  };
  let light = null;
  try {
    for (const name of strategies) STRATEGIES[name](prep);
    grad = gradient(cv, colourEdges ? lab : gray, many ? tensor : null);
    if (fitLines) prep.straight();
    if (sleeves) {
      light = new Uint8Array(W * H);
      const bytes = lab.data;
      for (let i = 0; i < light.length; i++) light[i] = bytes[i * 3];
    }
  } finally {
    for (const m of [src, gray, lab, padded, blurred, kernel]) m.delete();
  }

  // The dark frame added above can make the photo's own border look like one big card (on a
  // lighter table). An outline along all four photo edges is the photo, not a card: drop it when
  // real cards were found inside. (A card filling the whole photo is then the only candidate.)
  const isPhotoFrame = (q) => {
    const b = bbox(q);
    const mx = W * 0.02;
    const my = H * 0.02;
    return b.x0 <= mx && b.y0 <= my && b.x1 >= W - mx && b.y1 >= H - my;
  };
  if (candidates.some((c) => !isPhotoFrame(c.quad))) candidates = candidates.filter((c) => !isPhotoFrame(c.quad));

  // Snap every candidate onto the real edges, then rank it: card-like, large, and with a clear edge
  // on every side. An outline made of a shadow, a binder pocket or a pattern on the table has at
  // least one faint side; a card's own outline doesn't.
  const completed = [];
  const settle = (c) => {
    // Nudge each side onto the strongest edge nearby. Outlines from the table's colour include the
    // card's shadow, so they may move further inwards. Also try straightening the sides onto real
    // straight edges first (fixes an outline with a corner cut off), and keep whichever version has
    // the clearer edges all round (a binder pocket's line next to the card is straight too).
    const range = c.label === 'background' ? { inwards: 0.05, outwards: 0.03 } : {};
    const clamp = (q) => q.map((p) => ({ x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) }));
    const versions = [clamp(snapToEdges(c.quad, grad, W, H, range))];
    if (fitLines && c.label !== 'lines') {
      // Only when it keeps the card's shape: a neighbouring card's edge is straight and close too.
      const fitted = clamp(snapToEdges(fitSidesToLines(c.quad, straight), grad, W, H, range));
      if (aspectOff(fitted) <= Math.max(0.03, aspectOff(versions[0]))) versions.push(fitted);
    }
    const supports = versions.map((q) => edgeSupport(q, grad, W, H, 1));
    const pick = supports[1] > supports[0] ? 1 : 0;
    c.quad = versions[pick];
    c.support = supports[pick];
    // A card in a sleeve: take the card inside, not the sleeve's rim. It keeps the rank the sleeve's
    // clear outline earned (the card's own edge under the plastic is fainter).
    const peeled = sleeves ? peelSleeve(c.quad, grad, light, W, H) : null;
    if (peeled) {
      c.sleeve = true;
      c.quad = clamp(snapToEdges(peeled, grad, W, H, { inwards: 0.015, outwards: 0.005 }));
    }
    const side = runsOn(c.quad, grad, W, H);
    c.part = side >= 0;
    c.rank = c.score * Math.sqrt(c.area) * c.support * (c.part ? 0.3 : 1);
    // A part of a card (its top half, say) shows where the whole card is: try that too.
    if (c.part && !c.completed) {
      const whole = completePart(c.quad, side);
      if (whole) completed.push({ quad: whole, area: polygonArea(whole), score: c.score, label: `${c.label}+`, completed: true });
    }
  };
  candidates.forEach(settle);
  completed.forEach(settle);
  candidates.push(...completed);
  if (debug) Object.assign(debug, { candidates: candidates.map((c) => ({ ...c })), grad, W, H });
  candidates = candidates.filter((c) => c.rank > 0);

  // Keep the best candidate wherever several overlap.
  const choose = (list) => {
    const out = [];
    for (const c of [...list].sort((a, b) => b.rank - a.rank)) if (!out.some((k2) => overlap(k2.quad, c.quad) > 0.3)) out.push(c);
    return out;
  };
  // Cards laid edge to edge can come out as one outline (two side by side have nearly a sideways card's
  // shape): split an outline where a seam runs right across it (split.js), before anything else picks
  // between outlines: a pair's outline would otherwise lose to its cards' picture frames (a "group"), or
  // win over the cards it holds. The cards found at a first look tell what size one card is.
  if (grad) {
    const first = choose(dropGroupsAndParts(candidates));
    const peers = first.map((c) => c.quad);
    // (Only outlines with clear edges: a faint one on a textured table can have a "seam" too.)
    const clear = Math.max(...first.map((c) => c.support), 0) * 0.35;
    const clampQ = (q) => q.map((p) => ({ x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) }));
    const merged = [];
    const pieces = [];
    for (const c of candidates) {
      if (c.support < clear) continue;
      const split = splitMultiples(c.quad, grad, W, H, { peers: peers.filter((q) => overlap(q, c.quad) < 0.5) });
      if (!split) continue;
      const these = split.map((q) => {
        const quad = clampQ(snapToEdges(q, grad, W, H, { inwards: 0.02, outwards: 0.02 }));
        const area = polygonArea(quad);
        const support = edgeSupport(quad, grad, W, H, 1);
        return { quad, area, score: c.score, label: `${c.label}/split`, support, part: false, split: true, rank: c.score * Math.sqrt(area) * support };
      });
      // Each piece is a card with edges of its own.
      if (these.some((p) => p.support < c.support * 0.5 || aspectOff(p.quad) > 0.08)) continue;
      merged.push(c);
      pieces.push(...these);
    }
    // (The other versions of a split outline go too: the same pair, found another way.)
    const isMerged = (c) => merged.some((m) => overlap(m.quad, c.quad) > 0.85 && c.area > m.area * 0.8 && c.area < m.area * 1.25);
    if (merged.length) candidates = [...candidates.filter((c) => !isMerged(c)), ...pieces];
    if (debug) Object.assign(debug, { merged: merged.map((c) => ({ label: c.label, quad: c.quad, support: c.support })), first: first.map((c) => ({ label: c.label, quad: c.quad, area: c.area })) });
  }
  candidates = dropGroupsAndParts(candidates);
  let kept = choose(candidates);
  if (grad && many) {
    const next = splitDoubles(kept, (q) => {
      const quad = q.map((p) => ({ x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) }));
      const snapped = snapToEdges(quad, grad, W, H, { inwards: 0.03, outwards: 0.03 });
      return { quad: snapped, support: edgeSupport(snapped, grad, W, H, 1) };
    });
    // (The pairs go from the candidates too, with their other versions, so later picks don't bring them back.)
    const replaced = kept.filter((c) => !next.includes(c));
    if (replaced.length) {
      const isPair = (c) => replaced.some((r) => overlap(r.quad, c.quad) > 0.85 && c.area > r.area * 0.8 && c.area < r.area * 1.25);
      candidates = [...candidates.filter((c) => !isPair(c)), ...next.filter((c) => !kept.includes(c))];
      kept = next;
    }
  }

  // Cards laid side by side are the same size. Where cards touch, their shared border may never close
  // into an outline of its own (shiny silver borders against each other), or only part of a card
  // is outlined. So each card found proposes a card of its own size next to it on every side; a
  // proposal is kept when the real edges back it up about as well as the card it came from, and it
  // lies inside the photo (a card cut off by the photo's edge can't be read).
  if (neighbours && grad && kept.length) {
    const accepted = [];
    const tried = [];
    for (const c of kept.filter((k2) => !k2.part && !k2.neighbour)) {
      const q = c.quad;
      const across = { x: (q[1].x - q[0].x + q[2].x - q[3].x) / 2, y: (q[1].y - q[0].y + q[2].y - q[3].y) / 2 };
      const down = { x: (q[3].x - q[0].x + q[2].x - q[1].x) / 2, y: (q[3].y - q[0].y + q[2].y - q[1].y) / 2 };
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        // Cards may touch or lie a little apart, so several steps are tried and the one the real
        // edges back best is kept (a step that lands half in the gap has weak edges).
        let best = null;
        for (const [step, deg] of many ? NEIGHBOUR_STEPS.flatMap((st) => NEIGHBOUR_TURNS.map((t) => [st, t])) : [[1.02, 0]]) {
          const v = { x: (across.x * a + down.x * b) * step, y: (across.y * a + down.y * b) * step };
          // (Turned a little too: cards laid by hand aren't all at the same angle as their neighbour.)
          const moved = turn(q, deg).map((p) => ({ x: p.x + v.x, y: p.y + v.y }));
          const box = bbox(moved);
          if (box.x0 < W * 0.004 || box.y0 < H * 0.004 || box.x1 > W * 0.996 || box.y1 > H * 0.996) continue; // cut off by the photo's edge
          // A card of about this size is already there (a smaller outline may be just part of one).
          const size = polygonArea(moved);
          if (kept.some((k2) => overlap(k2.quad, moved) > 0.3 && polygonArea(k2.quad) >= size * 0.8)) continue;
          const p = { quad: moved, area: size, score: c.score * 0.9, label: 'neighbour', neighbour: true, from: c };
          settle(p);
          // (Its sides run on into the next card in a grid, so "part of something bigger" doesn't apply,
          // and the side it shares with a touching card is faint: a quarter of the source's support.)
          p.part = false;
          p.rank = p.score * Math.sqrt(p.area) * p.support;
          tried.push(p);
          const ratio = polygonArea(p.quad) / polygonArea(c.quad);
          if (aspectOff(p.quad) > 0.08 || ratio <= 0.8 || ratio >= 1.25 || p.support < c.support * 0.25) continue;
          // (Bare table next to the last card in a row has straight wood grain and the card's own edge, but
          // nothing inside.)
          if (many && insideDetail(p.quad, grad, W, H) < (c.detail ??= insideDetail(c.quad, grad, W, H)) * 0.5) continue;
          // (Many cards: the try whose sides lie along real edges, at their weakest and on average.)
          p.fit = tensor.xx ? cardFit(p.quad) : p.support;
          if (!best || p.fit > best.fit) best = p;
        }
        if (best) accepted.push(best);
      }
    }
    if (debug) debug.proposals = tried.map((p) => ({ from: p.from.label, support: Math.round(p.support), fromSupport: Math.round(p.from.support), aspect: +aspectOff(p.quad).toFixed(3), areaRatio: +(p.area / p.from.area).toFixed(2), part: p.part, box: Object.values(bbox(p.quad)).map((v, i) => +(v / (i % 2 ? H : W)).toFixed(2)) }));
    if (accepted.length) kept = choose(dropGroupsAndParts([...candidates, ...accepted]));
  }
  // Many cards of one size on a table: each outline is fitted again as a card of exactly that size,
  // which moves outlines that sat partly in the gap or on a card's picture frame onto the card itself.
  if (grad && tensor.xx && kept.length >= 6) {
    const areas = kept.map((c) => polygonArea(c.quad)).sort((x, y) => x - y);
    const med = areas[areas.length >> 1];
    if (areas.filter((a) => a > med * 0.8 && a < med * 1.25).length >= kept.length * 0.6) {
      kept = kept.map((c) => {
        const r = polygonArea(c.quad) / med;
        if (r < 0.75 || r > 1.33) return c;
        const fit = fitCardSize(c.quad, med, cardFit);
        if (!fit || fit.score <= cardFit(c.quad) * 1.05) return c;
        // (Then each side onto the exact edge nearby: the search moved in steps of 3% of a card.)
        const exact = snapToEdges(fit.quad, grad, W, H, { inwards: 0.02, outwards: 0.02 });
        return { ...c, quad: aspectOff(exact) <= 0.08 && cardFit(exact) >= fit.score * 0.95 ? exact : fit.quad, refitted: true };
      });
    }
  }
  const quads = kept.map((c) => c.quad);
  if (debug) debug.kept = kept.map((c) => ({ label: c.label, quad: c.quad, rank: c.rank, support: c.support }));
  return readingOrder(quads);
}
