// The zoom-in code reader's sums (pure, tested in Node): where a card's code strip (set code + number,
// "PAL EN 066/193" at the bottom left; "58/102" at the bottom right on old cards) is in the original
// photo, and how much to enlarge it. The strip is then cut straight out of the photo at full resolution
// in one step (scan/codes.js), not out of the already-shrunk card picture: no detail is lost twice.

/**
 * Where to look, as fractions of an upright card: [x0, y0, x1, y1], and the line's expected middle
 * (y). Each window holds a few lines (the illustrator's above, the copyright below): the code line is
 * found in it by its text (vision/textline.js), then cut tight, since a reader set for one line of
 * print can't read three.
 */
export const CODE_STRIPS = {
  // Modern cards: regulation mark, set code, "EN", number; stopping short of the flavour text beside them.
  left: [0.015, 0.905, 0.38, 0.99],
  // Old layout (Base-set style, and the Classic Collection): the number at the bottom right.
  right: [0.7, 0.905, 0.95, 0.98],
};
export const CODE_LINE_Y = { left: 0.9515, right: 0.937 };
/** The code line's height, as a share of the card's (capitals and a little room). */
export const LINE_SHARE = 0.03;

/** Capital letters on the code line are about this share of the card's height. */
export const LETTER_SHARE = 0.021;

/**
 * The card's outline in upright order (TL, TR, BR, BL of the card itself): a card photographed lying
 * sideways is turned the way warpCard turns it; `flipped` turns it upside down too.
 */
export function uprightCorners(quad, { flipped = false } = {}) {
  const [tl, tr, br, bl] = quad;
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const landscape = d(tl, tr) + d(bl, br) > d(tl, bl) + d(tr, br);
  const up = landscape ? [bl, tl, tr, br] : [tl, tr, br, bl];
  return flipped ? [up[2], up[3], up[0], up[1]] : up;
}

/**
 * The perspective map from the unit square to a quad (TL, TR, BR, BL): (u, v) in 0–1 across and down
 * the card → that point in the photo. Exact for a flat card seen in perspective (Heckbert's formula).
 */
export function squareToQuad([p0, p1, p2, p3]) {
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    h = (dx1 * dy3 - dx3 * dy1) / det;
  }
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
  };
}

/** A strip of the card ([x0, y0, x1, y1] fractions, moved `dy` down) in photo pixels: TL, TR, BR, BL. */
export function stripQuad(cardQuad, [x0, y0, x1, y1], { dy = 0, flipped = false } = {}) {
  const at = squareToQuad(uprightCorners(cardQuad, { flipped }));
  return [at(x0, y0 + dy), at(x1, y0 + dy), at(x1, y1 + dy), at(x0, y1 + dy)];
}

/** The card's height in photo pixels (its long sides' mean length). */
export function cardHeight(quad) {
  const [tl, tr, br, bl] = uprightCorners(quad);
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  return (d(tl, bl) + d(tr, br)) / 2;
}

/**
 * How much to enlarge the strip so its capitals come out about `target` px tall (Tesseract reads best
 * at 25–40 px): at least 1 (never shrunk), at most `max` (past that it only enlarges blur).
 */
export function zoomFor(heightPx, { target = 32, max = 6 } = {}) {
  const letter = Math.max(1, heightPx * LETTER_SHARE);
  return Math.min(max, Math.max(1, target / letter));
}

/** The size to straighten a strip quad to at `zoom`: { width, aspect } (its own proportions in the photo). */
export function stripSize(quad, zoom) {
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = (d(quad[0], quad[1]) + d(quad[3], quad[2])) / 2;
  const h = (d(quad[0], quad[3]) + d(quad[1], quad[2])) / 2;
  return { width: Math.max(1, Math.round(w * zoom)), aspect: w / Math.max(1, h) };
}

/**
 * The number ("066/193") among the marks found on a code line ([{ x, y, w, h }], in px; the filled
 * rarity dot already left out): the print's height is measured from the marks (the number's digits are
 * smaller than the capitals the zoom aimed at, `letter`), marks of that height close together make words,
 * and the number is the last word at least 2.6 of its heights wide (digits merged by blur count by
 * width). Returns { x0, y0, x1, y1, size } or null.
 */
export function numberSpan(marks, letter = 32) {
  const tall = marks.filter((m) => m.h >= letter * 0.45).map((m) => m.h).sort((a, b) => a - b);
  if (!tall.length) return null;
  const size = tall[Math.floor(tall.length / 2)];
  const glyphs = marks.filter((m) => m.h >= size * 0.7 && m.h <= size * 1.35).sort((a, b) => a.x - b.x);
  const words = [];
  for (const g of glyphs) {
    const last = words.at(-1);
    if (last && g.x - last.x1 <= size * 0.6) Object.assign(last, { x1: Math.max(last.x1, g.x + g.w), y0: Math.min(last.y0, g.y), y1: Math.max(last.y1, g.y + g.h) });
    else words.push({ x0: g.x, x1: g.x + g.w, y0: g.y, y1: g.y + g.h });
  }
  const number = words.filter((w) => w.x1 - w.x0 >= size * 2.6).at(-1);
  return number ? { ...number, size } : null;
}
