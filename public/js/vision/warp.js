// Straightening a card (or any 4-corner region) out of a photo. Runs in the page.

import { CARD_ASPECT, dist } from './geometry.js';
import { loadOpenCV } from './opencv.js';

export const CARD_W = 734;

/**
 * Cut a region out along its 4 corners and straighten it. For cards (the default) the result is a
 * portrait 63:88 picture with transparent rounded corners; `grow` pushes the corners outwards a
 * little so the card's own edge is never cut off.
 */
export async function warpCard(img, quad, { grow = 0.004, width = CARD_W, aspect = CARD_ASPECT, rounded = true, portrait = rounded, interpolation = 'area' } = {}) {
  const outW = Math.max(1, Math.round(width));
  const outH = Math.max(1, Math.round(width / aspect));
  const { cv } = await loadOpenCV();
  const c = { x: quad.reduce((s, p) => s + p.x, 0) / 4, y: quad.reduce((s, p) => s + p.y, 0) / 4 };
  const pts = quad.map((p) => ({ x: p.x + (p.x - c.x) * grow * 2, y: p.y + (p.y - c.y) * grow * 2 }));
  const [tl, tr, br, bl] = pts;
  const landscape = (dist(tl, tr) + dist(bl, br)) > (dist(tl, bl) + dist(tr, br));
  // A card photographed sideways: rotate the corner order so the output is portrait.
  const ordered = portrait && landscape ? [bl, tl, tr, br] : [tl, tr, br, bl];

  // On a big photo (a phone's 4K frame) only the card's own part is copied, with a margin, not the whole
  // photo: a fraction of the memory (Safari caps the total canvas memory a page may use). A smaller photo
  // is copied whole, as before (the warp's rounding then gives exactly the same pixels).
  // (The margin covers what the resampling reads past the corners: more when shrinking a lot.)
  let x0 = 0;
  let y0 = 0;
  let x1 = img.naturalWidth;
  let y1 = img.naturalHeight;
  if (img.naturalWidth * img.naturalHeight > 6e6) {
    const xs = ordered.map((p) => p.x);
    const ys = ordered.map((p) => p.y);
    const shrink = Math.max(1, (dist(ordered[0], ordered[1]) + dist(ordered[3], ordered[2])) / 2 / outW);
    const margin = 4 + Math.ceil(shrink * 3);
    x0 = Math.max(0, Math.floor(Math.min(...xs)) - margin);
    y0 = Math.max(0, Math.floor(Math.min(...ys)) - margin);
    x1 = Math.min(img.naturalWidth, Math.ceil(Math.max(...xs)) + margin);
    y1 = Math.min(img.naturalHeight, Math.ceil(Math.max(...ys)) + margin);
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, x1 - x0);
  canvas.height = Math.max(1, y1 - y0);
  canvas.getContext('2d').drawImage(img, x0, y0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  const src = cv.imread(canvas);
  canvas.width = canvas.height = 0; // (freed now: its pixels are in `src`)
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, ordered.flatMap((p) => [p.x - x0, p.y - y0]));
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, outW, 0, outW, outH, 0, outH]);
  const M = cv.getPerspectiveTransform(from, to);
  const dst = new cv.Mat();
  // (Cubic for enlarging fine print; area for the usual shrink.)
  const mode = interpolation === 'cubic' ? cv.INTER_CUBIC : cv.INTER_AREA;
  cv.warpPerspective(src, dst, M, new cv.Size(outW, outH), mode, cv.BORDER_REPLICATE, new cv.Scalar());
  const flat = document.createElement('canvas');
  flat.width = outW;
  flat.height = outH;
  cv.imshow(flat, dst);
  for (const m of [src, from, to, M, dst]) m.delete();
  if (!rounded) return flat;

  // Real cards have rounded corners: make the corners transparent so no table shows through.
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(0, 0, outW, outH, outW * 0.045);
  ctx.clip();
  ctx.drawImage(flat, 0, 0);
  flat.width = flat.height = 0;
  return out;
}
