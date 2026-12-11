import { api } from '../api.js';
import { readCardText } from '../ocr.js';
import { warpCard } from '../vision.js';
import { canvasToBlob } from '../images.js';
import { readCodes } from './codes.js';
const score = (r) => ({ high: 3, medium: 2, low: 1 })[r?.confidence] ?? 0;

/**
 * OCR retries use the same full-resolution source; enlargement alone creates no new detail.
 * `setHint` (set mode): the set the user said the cards come from, sent with every reading.
 */
export async function recognizeCut(cut, img, quad, cancelled = () => false, { setHint = null } = {}) {
  const identify = (texts) => api.identify(setHint ? { ...texts, setHint } : texts);
  // A short first pass (the sharpest few reads of the name and the set line): most clear cards are
  // sure from it, and the full set of reads runs only when they aren't.
  // A quick 'high' counts only when the name read agrees with the card: with no name to check it, one
  // misread digit of a few reads could point at another card.
  const quick = await readCardText(cut.canvas, { quick: true });
  let readings = { names: quick.names, lines: quick.lines };
  let result = await identify(readings);
  if (result.confidence === 'high' && !result.nameChecked) result = { ...result, confidence: 'medium' };
  let canvas = cut.canvas;
  const attempts = [{ confidence: result.confidence, readings, orientation: 0, grow: .004, quick: true }];
  if (score(result) < 3 && !cancelled()) {
    const full = await readCardText(cut.canvas, { after: quick });
    const retry = await identify(full);
    attempts.push({ confidence: retry.confidence, readings: full, orientation: 0, grow: .004 });
    if (score(retry) >= score(result)) { result = retry; readings = full; }
  }
  // The set code and number are tiny: zoom in on them in the original photo (scan/codes.js: the strip
  // cut straight out at full resolution, enlarged once, cleaned up, read a few ways). They go with the
  // card's other readings, and count only where the reads agree.
  let codes = [];
  if (score(result) < 3 && !cancelled()) {
    codes = await readCodes(img, quad).catch((err) => { console.warn('Code reader:', err); return []; });
    if (codes.length) {
      const retry = await identify({ ...readings, codes });
      attempts.push({ confidence: retry.confidence, readings: { ...readings, codes }, orientation: 0, grow: .004, zoomed: true });
      if (score(retry) > score(result)) { result = retry; readings = { ...readings, codes }; }
    }
  }
  // Then the whole card again, from a cut at the photo's full resolution (a 4K camera frame often has
  // twice the detail of the saved cut-out).
  const side = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const sourceWidth = (side(quad[0], quad[1]) + side(quad[3], quad[2])) / 2;
  if (score(result) < 3 && !cancelled() && sourceWidth > cut.canvas.width * 1.15) {
    const width = Math.min(2000, Math.round(sourceWidth));
    const sharp = await warpCard(img, quad, { width });
    const sharpText = { ...(await readCardText(sharp)), codes };
    const retry = await identify(sharpText);
    attempts.push({ confidence: retry.confidence, readings: sharpText, orientation: 0, grow: .004, width });
    if (score(retry) > score(result)) { result = retry; readings = sharpText; }
  }
  for (const grow of [.008, 0]) {
    if (score(result) >= 3 || cancelled()) break;
    const retryCanvas = await warpCard(img, quad, { grow, width: cut.canvas.width });
    const retryText = { ...(await readCardText(retryCanvas)), codes };
    const retry = await identify(retryText);
    attempts.push({ confidence: retry.confidence, readings: retryText, orientation: 0, grow });
    if (score(retry) > score(result)) { result = retry; readings = retryText; canvas = retryCanvas; }
  }
  if (score(result) < 3 && !cancelled()) {
    const flipped = document.createElement('canvas'); flipped.width = cut.canvas.width; flipped.height = cut.canvas.height;
    const ctx = flipped.getContext('2d'); ctx.translate(flipped.width, flipped.height); ctx.rotate(Math.PI); ctx.drawImage(cut.canvas, 0, 0);
    // (The code reader zooms in on the other corner then: the card's bottom left is at the top right.)
    const flippedCodes = await readCodes(img, quad, { flipped: true }).catch(() => []);
    const retryText = { ...(await readCardText(flipped)), codes: flippedCodes };
    const retry = await identify(retryText);
    attempts.push({ confidence: retry.confidence, readings: retryText, orientation: 180, grow: .004 });
    if (score(retry) > score(result)) { result = retry; readings = retryText; canvas = flipped; }
  }
  return { result, readings, attempts, canvas, blob: canvas === cut.canvas ? cut.blob : await canvasToBlob(canvas, 'scan-card', { transparent: true }) };
}
