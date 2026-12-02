// The zoom-in code reader: the set code and number ("PAL EN 066/193") read off a strip cut straight out
// of the original photo at full resolution, enlarged in one step (cubic) so the capitals are about 32 px
// tall, the code line found in it by its text and cut tight, cleaned up (the darkest colour channel,
// local contrast with CLAHE, an adaptive threshold, a white margin) and read by Tesseract with only the
// characters that can be there.
//
// Several versions are read (tight and loose around the line, plain and black-and-white, letters and
// digits or digits only), and the server (server/identify.js) only believes a number that two or more
// of them agree on and whose set total is a real one: one lucky read of tiny digits must never pick a
// card on its own.

import { loadOpenCV } from '../vision/opencv.js';
import { warpCard } from '../vision/warp.js';
import { textBand } from '../vision/textline.js';
import { CODE_LINE_Y, CODE_STRIPS, LINE_SHARE, cardHeight, numberSpan, stripQuad, stripSize, zoomFor } from '../vision/codeStrip.js';
import { readStrips } from '../ocr.js';

const DIGITS = '0123456789/ ';
const LETTER = 32; // capital height the zoom aims at (px)

/** The strip cleaned up for reading, as a canvas: CLAHE on the darkest channel, or that thresholded. */
export async function prepare(strip, { binary, letter = LETTER }) {
  const { cv } = await loadOpenCV();
  const mats = [];
  const keep = (m) => { mats.push(m); return m; };
  try {
    const src = keep(cv.imread(strip));
    const channels = new cv.MatVector();
    cv.split(src, channels);
    const r = keep(channels.get(0));
    const g = keep(channels.get(1));
    const b = keep(channels.get(2));
    keep(channels.get(3));
    channels.delete();
    // The darkest channel: dark print stays dark on any coloured background (a card's yellow, a type's colour).
    const dark = keep(new cv.Mat());
    cv.min(r, g, dark);
    cv.min(dark, b, dark);
    const clahe = new cv.CLAHE(2, new cv.Size(8, 1));
    const even = keep(new cv.Mat());
    clahe.apply(dark, even);
    clahe.delete();
    let out = even;
    if (binary) {
      const soft = keep(new cv.Mat());
      cv.GaussianBlur(even, soft, new cv.Size(3, 3), 0);
      out = keep(new cv.Mat());
      const block = Math.max(15, Math.round(letter * 1.5)) | 1; // about a letter and a half
      cv.adaptiveThreshold(soft, out, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 15);
    }
    // A white margin: Tesseract reads text touching the picture's edge badly.
    const framed = keep(new cv.Mat());
    const m = Math.round(letter * 0.6);
    cv.copyMakeBorder(out, framed, m, m, m, m, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
    const canvas = document.createElement('canvas');
    cv.imshow(canvas, framed);
    return canvas;
  } finally {
    for (const m of mats) m.delete();
  }
}

/** Rows `top`–`bottom` of a canvas, as a new canvas. */
function rows(canvas, top, bottom) {
  const c = document.createElement('canvas');
  c.width = canvas.width;
  c.height = Math.max(1, bottom - top);
  c.getContext('2d').drawImage(canvas, 0, top, canvas.width, c.height, 0, 0, canvas.width, c.height);
  return c;
}

/**
 * The code line in one of the card's code windows (`which`: 'left' or 'right'), straight out of the
 * photo and zoomed: { tight, loose } canvases around the line found by its text.
 */
export async function codeLine(img, quad, which, { flipped = false } = {}) {
  const height = cardHeight(quad);
  const zoom = zoomFor(height, { target: LETTER });
  const box = CODE_STRIPS[which];
  const q = stripQuad(quad, box, { flipped });
  const strip = await warpCard(img, q, { ...stripSize(q, zoom), grow: 0, rounded: false, portrait: false, interpolation: 'cubic' });
  const ctx = strip.getContext('2d', { willReadFrequently: true });
  const { width: W, height: H } = strip;
  const d = ctx.getImageData(0, 0, W, H).data;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < gray.length; i++) gray[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  const lineH = (H / (box[3] - box[1])) * LINE_SHARE;
  const expected = ((CODE_LINE_Y[which] - box[1]) / (box[3] - box[1])) * H;
  const [top, bottom] = textBand(gray, W, H, { lineH, expected, pad: 0.15 });
  const extra = Math.round(lineH * 0.35);
  const out = { tight: rows(strip, top, bottom), loose: rows(strip, Math.max(0, top - extra), Math.min(H, bottom + extra)), zoom };
  strip.width = strip.height = 0;
  return out;
}

/**
 * The number ("066/193") on its own, cut out of a code line: the boxed regulation mark and set code
 * beside it throw the reader off. The line is made black and white, its marks found (connected
 * components); the size of the print is measured from them (the number's digits are smaller than the
 * capitals the zoom aimed at); marks of that size close together make words; the number is the last
 * word at least 2.6 of its heights wide (`numberSpan`; the filled dot after it doesn't count). Returns a
 * canvas or null.
 */
export async function numberWord(band) {
  const { cv } = await loadOpenCV();
  const mats = [];
  const keep = (m) => { mats.push(m); return m; };
  try {
    const src = keep(cv.imread(band));
    const channels = new cv.MatVector();
    cv.split(src, channels);
    const dark = keep(new cv.Mat());
    const parts = [0, 1, 2].map((i) => keep(channels.get(i)));
    keep(channels.get(3));
    channels.delete();
    cv.min(parts[0], parts[1], dark);
    cv.min(dark, parts[2], dark);
    const ink = keep(new cv.Mat());
    cv.adaptiveThreshold(dark, ink, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, Math.round(LETTER * 1.5) | 1, 15);
    const labels = keep(new cv.Mat());
    const stats = keep(new cv.Mat());
    const centres = keep(new cv.Mat());
    const n = cv.connectedComponentsWithStats(ink, labels, stats, centres, 8, cv.CV_32S);
    const marks = [];
    for (let i = 1; i < n; i++) {
      const [x, y, w, h, area] = [0, 1, 2, 3, 4].map((k) => stats.intAt(i, k));
      const dot = area / (w * h) > 0.72 && Math.abs(w - h) < h * 0.3; // the filled rarity dot
      if (h >= LETTER * 0.35 && h <= LETTER * 1.5 && w <= LETTER * 5 && !dot) marks.push({ x, y, w, h });
    }
    return pickNumber(marks, band);
  } finally {
    for (const m of mats) m.delete();
  }
}

/** The number word among a line's marks, cut out of `band` with a margin; or null. */
function pickNumber(marks, band) {
  const number = numberSpan(marks, LETTER);
  if (!number) return null;
  const m = Math.round(number.size * 0.5);
  const x0 = Math.max(0, number.x0 - m);
  const y0 = Math.max(0, number.y0 - m);
  const x1 = Math.min(band.width, number.x1 + m);
  const y1 = Math.min(band.height, number.y1 + m);
  const c = document.createElement('canvas');
  c.width = x1 - x0;
  c.height = y1 - y0;
  c.getContext('2d').drawImage(band, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

/** A canvas enlarged by `k` (smoothly). */
function enlarged(canvas, k) {
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k);
  c.height = Math.round(canvas.height * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

/**
 * Read the code lines of the card at `quad` in `img` (the original photo or camera frame). `flipped`:
 * the card lies upside down. Returns [{ text, conf, kind }] for /api/identify's `codes` (kind 'line':
 * the whole line, for the set code; 'digits': the number on its own).
 */
export async function readCodes(img, quad, { flipped = false } = {}) {
  const jobs = [];
  const temp = [];
  const left = await codeLine(img, quad, 'left', { flipped });
  temp.push(left.tight, left.loose);
  // The whole line once, for the set code (the boxes around it make it a hard read: the ordinary
  // readings of the card do most of that work).
  jobs.push({ canvas: await prepare(left.tight, { binary: false }), whitelist: '', kind: 'line' });
  // The number on its own, read a few ways: as it is, a size up, and evened out; digits only, and free.
  for (const band of [left.tight, left.loose]) {
    const word = await numberWord(band);
    if (!word) continue;
    temp.push(word);
    jobs.push({ canvas: word, whitelist: DIGITS, kind: 'digits' });
    jobs.push({ canvas: word, whitelist: '', kind: 'digits' });
    if (band === left.tight) {
      const big = enlarged(word, 1.5);
      temp.push(big);
      jobs.push({ canvas: big, whitelist: DIGITS, kind: 'digits', psm: '8' });
      jobs.push({ canvas: await prepare(word, { binary: false }), whitelist: DIGITS, kind: 'digits' });
    }
  }
  // The bottom right (old cards' "58/102"): the number word, digits only.
  const right = await codeLine(img, quad, 'right', { flipped });
  temp.push(right.tight, right.loose);
  const word = await numberWord(right.tight);
  if (word) {
    temp.push(word);
    jobs.push({ canvas: word, whitelist: DIGITS, kind: 'digits' });
    jobs.push({ canvas: enlarged(word, 1.5), whitelist: DIGITS, kind: 'digits', psm: '8' });
  }
  const reads = await readStrips(jobs);
  for (const c of [...temp, ...jobs.map((j) => j.canvas)]) c.width = c.height = 0;
  return reads.map((r, i) => ({ text: r.text, conf: Math.round(r.conf), kind: jobs[i].kind })).filter((r) => r.text);
}
