// The scan benchmark itself (runs in the browser; served only by scripts/bench-scan.mjs): every
// photo goes through the app's real pipeline (card finder, straightening, text reading, and the
// server's /api/identify), and the result is scored against the labels.

import { findCards, warpCard } from '/js/vision.js';
import { cutCard } from '/js/images.js';
import { readCardText } from '/js/ocr.js';
import { readCodes } from '/js/scan/codes.js';
import { recognizeCut } from '/js/scan/recognize.js';
import { matchQuads, sameCard } from './metrics.js';
import { asImage, cardFaces, drawScene, sceneList } from './synth.js';

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(`Couldn’t load ${src}`));
  img.src = src;
});

async function ask(readings) {
  const res = await fetch('/api/identify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(readings) });
  return res.ok ? res.json() : { match: null, confidence: 'low' };
}
async function identify(canvas, codes = []) {
  return ask({ ...(await readCardText(canvas)), codes });
}
const sure = (r) => Boolean(r.match && r.confidence === 'high');
/** The printed number of a labelled card ("066" from "sv02-066"), or null. */
const labelNumber = (card) => card.tcgIds?.[0]?.match(/-(\d+)$/)?.[1] ?? null;
const sameNumberAs = (truth, read) => Boolean(truth && read && Number(truth) === Number(String(read).replace(/\D/g, '')));

/** Score one photo: detection against the labels, then reading each card that was found. */
async function scorePhoto({ name, group, img, cards, noRead = false }, { read, tolerance, app }) {
  // Long main-thread tasks while finding (the finder runs in a worker; the page should stay smooth).
  const tasks = [];
  const observer = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')
    ? new PerformanceObserver((list) => list.getEntries().forEach((e) => tasks.push(e.duration))) : null;
  observer?.observe({ type: 'longtask' });
  const t0 = performance.now();
  let found = [];
  try {
    found = await findCards(img);
  } catch (err) {
    console.warn('Card finder failed on', name, err);
  }
  const ms = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 0)); // let the observer report
  observer?.disconnect();
  const longestTask = Math.round(Math.max(0, ...tasks));
  const truths = cards.map((c) => c.corners);
  const { pairs, missed, extra } = matchQuads(truths, found.map((q) => q.map((p) => [p.x, p.y])), tolerance);
  const reads = [];
  if (read && !noRead) {
    for (const p of pairs) {
      const r0 = performance.now();
      const { canvas } = await cutCard(img, found[p.found]);
      // As the Add page does: an unsure reading is retried on cuts with slightly different margins,
      // and a card nothing was matched for is also read turned round (upside down in the photo).
      const turn = (c) => {
        const t = document.createElement('canvas');
        t.width = c.width;
        t.height = c.height;
        const ctx = t.getContext('2d');
        ctx.translate(t.width, t.height);
        ctx.rotate(Math.PI);
        ctx.drawImage(c, 0, 0);
        return t;
      };
      const readings = await readCardText(canvas);
      const first = await ask(readings);
      let result = first;
      // The zoom-in code reader on the photo itself (scan/codes.js), as the app does when it isn't sure.
      // Always run here, to measure how often it gets the number right against the ordinary readings.
      const codes = await readCodes(img, found[p.found]).catch((err) => { console.warn('Code reader failed on', name, err); return []; });
      const zoomed = codes.length ? await ask({ ...readings, codes }) : first;
      if (!sure(result) && zoomed.match && (!result.match || sure(zoomed))) result = zoomed;
      for (const grow of [0.008, 0]) {
        if (sure(result)) break;
        const other = await identify(await warpCard(img, found[p.found], { width: canvas.width, grow }), codes);
        if (other.match && (!result.match || (other.confidence === 'high' && result.confidence !== 'high'))) result = other;
      }
      if (!result.match) {
        const other = await identify(turn(canvas), await readCodes(img, found[p.found], { flipped: true }).catch(() => []));
        if (other.match) result = other;
      }
      // --app: the Scan page's own pipeline (scan/recognize.js), timed on its own, for its speed and result.
      let appRun = null;
      if (app) {
        const a0 = performance.now();
        const cut = await cutCard(img, found[p.found]);
        const rec = await recognizeCut(cut, img, found[p.found]).catch(() => null);
        const got = rec?.result;
        appRun = { correct: sameCard(cards[p.truth], got?.match), sure: got?.confidence === 'high', ms: performance.now() - a0 };
      }
      reads.push({
        app: appRun,
        card: cards[p.truth].name,
        got: result.match ? `${result.match.name} (${result.match.tcgId})` : null,
        correct: sameCard(cards[p.truth], result.match),
        confidence: result.confidence,
        // The number as read: from the ordinary readings alone, and with the zoomed reads.
        numberPlain: sameNumberAs(labelNumber(cards[p.truth]), first.read?.number),
        numberZoomed: sameNumberAs(labelNumber(cards[p.truth]), zoomed.read?.number),
        ms: performance.now() - r0,
      });
    }
  }
  return { name, group, truths: truths.length, found: found.length, pairs, missed, extra, ms, longestTask, reads };
}

/**
 * Run the benchmark. `sets`: [{ group, photos: [{ file, cards }] }] of labelled photos;
 * `fileUrl(file)` gives each photo's address. Options: read (default true), synthetic
 * (default true), tolerance (default 0.02 of a card's width), progress(text).
 */
export async function runBench({ sets, fileUrl, reference, read = true, synthetic = true, tolerance = 0.02, app = false, progress = () => {} }) {
  const results = [];
  for (const set of sets) {
    for (const photo of set.photos) {
      progress(`${set.group}: ${photo.file}`);
      const img = await loadImage(fileUrl(photo.file));
      const cards = photo.cards.map((c) => ({ ...c, corners: c.corners }));
      results.push(await scorePhoto({ name: photo.file, group: set.group, img, cards }, { read, tolerance, app }));
    }
  }
  if (synthetic) {
    const faces = await cardFaces(reference, fileUrl);
    const scenes = sceneList();
    for (const [i, scene] of scenes.entries()) {
      progress(`${scene.name} (${i + 1}/${scenes.length})`);
      const { canvas, cards } = await drawScene(scene, faces, 1000 + i);
      const img = await asImage(canvas);
      results.push(await scorePhoto({ name: scene.name, group: scene.group, img, cards, noRead: scene.read === false }, { read, tolerance, app }));
    }
  }
  return results;
}

/** The synthetic set as JPEG data URLs plus labels (scripts/make-scan-set.mjs writes them to disk). */
export async function exportSynthetic({ reference, fileUrl }) {
  const faces = await cardFaces(reference, fileUrl);
  const out = [];
  for (const [i, scene] of sceneList().entries()) {
    const { canvas, cards } = await drawScene(scene, faces, 1000 + i);
    out.push({ name: scene.name, group: scene.group, image: canvas.toDataURL('image/jpeg', 0.9), cards: cards.map((c) => ({ ...c, corners: c.corners.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]) })) });
  }
  return out;
}
