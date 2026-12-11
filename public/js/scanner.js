import { api } from './api.js';
import { h, clear, toast, VARIANT_LABELS, confirmDialog } from './ui.js';
import { findCards, findCardsIn, warmUpCardFinder } from './vision.js';
import { detectionSize, heldStill, toPicture, zoomRect } from './scan/live.js';
import { loadImage, cutCard, canvasToBlob } from './images.js';
import { recognizeCut } from './scan/recognize.js';
import { printingFields, PRINTING_DEFAULTS } from './printing.js';
import { artworkHash, compareArtwork } from './scan/matching.js';
import { agreedMatch, hashDistance, repeatOf, recognitionStatus, setModeVerdict, validationReport } from './scan/core.js';
import { sessionStore } from './scan/storage.js';
import { buildSetIndex, matchInSet, setHintOf } from './scan/setMode.js';
import { ocrParallel } from './ocr.js';

const pendingSaves = new Map();
const QUICK_KEY = 'pokedex.quickScan';
const SET_KEY = 'pokedex.scanSet';
const LIMIT = 1000; // distinct scans in one session (each keeps a small JPEG cut-out in the browser)
const MAX_TYPED = 500; // lines looked up at once (server/codeLookup.js)

/** A short, soft two-note chime: a card was added. */
function chime() {
  try {
    const ac = chime.ac ??= new AudioContext();
    const t = ac.currentTime;
    for (const [f, at] of [[880, 0], [1320, 0.09]]) {
      const o = new OscillatorNode(ac, { frequency: f, type: 'sine' });
      const g = new GainNode(ac, { gain: 0 });
      o.connect(g).connect(ac.destination);
      g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(0.12, t + at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + at + 0.25);
      o.start(t + at); o.stop(t + at + 0.3);
    }
  } catch { /* no sound */ }
}
// Photo upload also works on ordinary HTTP, where randomUUID may be unavailable.
const scanId = () => globalThis.crypto.randomUUID?.() ?? [...globalThis.crypto.getRandomValues(new Uint8Array(16))].map((v) => v.toString(16).padStart(2, '0')).join('');

export async function renderScanner(root, meta, navigate) {
  const userKey = String(window.currentUser?.id ?? 'local');
  if (pendingSaves.has(userKey)) {
    clear(root, h('p', 'Finishing your previous scan save…'));
    await pendingSaves.get(userKey);
    if (!root.isConnected) return;
  }
  let entries = [], stream = null, active = false, busy = false, disposed = false, timer, generation = 0, saving = false;
  let previous = [], stableSince = 0, repeatCount = 0;
  // Quick add (one card at a time, like a card-scanner app): readings of the card in view until they
  // agree, then it is added with a chime and the scanner waits for the next card.
  let pending = null; // { hash, readings: [], result, image, ... }
  let lock = null; // the artwork hash of the card just added (ignored until it leaves the view)
  let gone = 0; // frames in a row with no card (a blink of the detector doesn't count as leaving)
  const quick = h('input', { type: 'checkbox', checked: (() => { try { return location.hash.includes('quick') || localStorage.getItem(QUICK_KEY) === '1'; } catch { return false; } })(),
    onchange: () => { try { localStorage.setItem(QUICK_KEY, quick.checked ? '1' : '0'); } catch { /* */ } camera.classList.toggle('quick', quick.checked); pending = null; lock = null; } });
  const autoCheck = h('input', { type: 'checkbox', checked: true });
  const urls = new Set();
  const video = h('video', { autoplay: true, muted: true, playsInline: true, 'aria-label': 'Live card camera' });
  const overlay = h('canvas.scan-overlay', { 'aria-hidden': 'true' });
  const idle = h('div.scan-idle', 'Camera paused · Start camera or upload photos');
  const camera = h('div.scan-camera', video, overlay, idle, h('div.scan-guide', { 'aria-hidden': 'true' }));
  camera.classList.toggle('quick', quick.checked); // the card guide shows with the page, not after the saved session loads
  const message = h('p.muted', { role: 'status' }, 'Lay cards flat with space between them. Start with 5–10 visible cards and move slowly.');
  const counter = h('strong');
  const tray = h('div.scan-tray');
  const target = h('input', { type: 'number', min: 1, max: 1000, value: 60, 'aria-label': 'Deck size' });
  const start = h('button.btn.primary', { onclick: startCamera }, 'Start camera');
  const pause = h('button.btn', { disabled: true, onclick: stopCamera }, 'Pause camera');
  const save = h('button.btn.primary', { onclick: saveReviewed }, 'Save reviewed cards');
  const upload = h('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': 'Upload deck photos', onchange: async () => {
    if (busy || saving) return;
    stopCamera(); busy = true; controls();
    const version = generation;
    try {
      for (const file of upload.files) {
        const img = await loadImage(file);
        try { await scanImage(img, version, false); } finally { URL.revokeObjectURL(img.objectUrl); }
        if (disposed || version !== generation) break;
      }
    } catch (err) { message.textContent = err.message; }
    finally { busy = false; upload.value = ''; controls(); }
  } });
  // Zoom: the camera's own (optical or sensor) zoom where it offers one, else a digital zoom that reads
  // the middle of the full-resolution picture (both show the card's small print bigger).
  let digital = 1;
  const zoomSlider = h('input', { type: 'range', min: 1, max: 1, step: 0.1, value: 1, 'aria-label': 'Camera zoom', oninput: async () => {
    const track = stream?.getVideoTracks()[0]; if (!track) return;
    try { await track.applyConstraints({ advanced: [{ zoom: Number(zoomSlider.value) }] }); } catch { /* not this camera */ }
  } });
  const zoomBox = h('label.scan-zoom', { hidden: true }, 'Zoom ', zoomSlider);
  const zoomDigital = h('select', { 'aria-label': 'Zoom', onchange: () => { digital = Number(zoomDigital.value); camera.style.setProperty('--zoom', String(digital)); previousQuads = []; } },
    [1, 1.5, 2, 3].map((z) => h('option', { value: z }, `${z}×`)));
  const zoomDigitalBox = h('label.scan-zoom', { hidden: true }, 'Zoom ', zoomDigital);
  const debugOn = /[?&#]debug\b/.test(location.search + location.hash);
  const debugLine = h('p.muted.scan-debug', { hidden: !debugOn });
  const torch = h('button.btn', { hidden: true, onclick: async () => {
    const track = stream?.getVideoTracks()[0]; if (!track) return;
    try { await track.applyConstraints({ advanced: [{ torch: !track.getSettings().torch }] }); }
    catch { toast('This camera cannot switch its light.', 'error'); }
  } }, 'Camera light');
  // The card finder (OpenCV) starts loading now, not on the first camera frame.
  let finderReady = false;
  warmUpCardFinder().then((ok) => { finderReady = ok; });
  let previousQuads = [];
  let persistVersion = 0;
  const persist = async () => {
    const version = ++persistVersion; root.dataset.sessionSaved = 'false';
    try { await sessionStore(userKey, { entries, target: target.value }); if (version === persistVersion) root.dataset.sessionSaved = 'true'; }
    catch { message.textContent = 'Browser storage is unavailable or full. Keep this page open until you save or export your scan.'; }
  };
  // Set mode (scan/setMode.js): every card in the pile is from one set.
  let setIndex = null;
  let setBuild = null;
  let setList = [];
  const setNote = h('span.muted', { role: 'status' });
  const setPick = h('select', { 'aria-label': 'Set these cards are from', onchange: () => chooseSet(setPick.value) }, h('option', { value: '' }, 'Any set (a mixed pile)'));
  async function loadSets() {
    try {
      const { sets } = await api.allSets('en');
      setList = sets;
      const keep = setPick.value || (() => { try { return localStorage.getItem(SET_KEY) ?? ''; } catch { return ''; } })();
      clear(setPick, h('option', { value: '' }, 'Any set (a mixed pile)'), [...sets].reverse().map((s) => h('option', { value: s.setId }, `${s.name}${s.code && s.code !== s.setId ? ` (${s.code})` : ''}`)));
      if (keep && sets.some((s) => s.setId === keep)) { setPick.value = keep; chooseSet(keep); }
    } catch { setNote.textContent = 'The set list could not be loaded (offline?). Scanning still works without it.'; }
  }
  function chooseSet(setId) {
    try { localStorage.setItem(SET_KEY, setId); } catch { /* */ }
    setBuild?.abort();
    setIndex = null;
    const set = setList.find((s) => s.setId === setId);
    if (!set) { setNote.textContent = ''; return; }
    const build = new AbortController();
    setBuild = build;
    setNote.textContent = `Getting the pictures of ${set.name}…`;
    buildSetIndex(set, { signal: build.signal, progress: (done, total) => { if (setBuild === build) setNote.textContent = `Getting the pictures of ${set.name}… ${done} / ${total}`; } })
      .then((index) => {
        if (setBuild !== build || disposed) return;
        setIndex = index;
        setNote.textContent = `${index.name}: cards are matched within this set (${index.refs.length} of ${index.cards.length} pictures ready).`;
      })
      .catch(() => { if (setBuild === build) setNote.textContent = `The ${set.name} checklist could not be loaded. Scanning works without it.`; });
  }
  /** A reading's verdict: the artwork checked against the set (set mode) or the candidates' pictures. */
  async function judge(recognized) {
    const hash = artworkHash(recognized.canvas);
    const { result } = recognized;
    if (!setIndex) {
      const image = await compareArtwork(hash, result.candidates);
      const contradicted = image.evidence === 'supports' && result.match && image.bestId !== result.match.tcgId;
      return { hash, image, match: result.match, candidates: result.candidates, confidence: result.confidence, status: recognitionStatus(result, image), confirmed: result.confidence === 'high' && !contradicted };
    }
    const image = matchInSet(hash, setIndex);
    const verdict = setModeVerdict(result, image);
    const candidates = verdict.match && !result.candidates.some((c) => c.tcgId === verdict.match.tcgId) ? [verdict.match, ...result.candidates] : result.candidates;
    return { hash, image, ...verdict, candidates };
  }
  const stale = (version) => disposed || version !== generation;
  // The tray is drawn at most once a frame while several cards are read at once.
  let trayFrame = 0;
  const scheduleTray = () => { if (!trayFrame) trayFrame = requestAnimationFrame(() => { trayFrame = 0; if (!disposed) renderTray(); }); };

  // "Add by card number": a typed or pasted list (server/codeLookup.js).
  const codesBox = h('textarea', { rows: 6, spellcheck: false, 'aria-label': 'Card numbers, one per line', placeholder: 'PAL 66\nPAL 67 x2 rev\nsv03-168\n151 25/165' });
  const codesNote = h('p.muted', { role: 'status' }, 'One card per line: the set code and number from the bottom of the card (PAL 66), or a catalog ID (sv02-066). Add x3 for copies, rev or holo for the finish. You can paste a column from a spreadsheet.');
  const codesButton = h('button.btn.primary', { onclick: addTyped }, 'Find these cards');
  async function addTyped() {
    const lines = codesBox.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) { codesNote.textContent = 'Type at least one card number, like PAL 66.'; return; }
    if (lines.length > MAX_TYPED) { codesNote.textContent = `Up to ${MAX_TYPED} lines at a time: find these, then paste the rest.`; return; }
    codesButton.disabled = true;
    codesNote.textContent = `Looking up ${lines.length} line${lines.length === 1 ? '' : 's'}…`;
    try {
      const { results } = await api.identifyCodes(lines);
      if (disposed) return;
      let added = 0;
      let toChoose = 0;
      const left = [];
      for (const r of results) {
        if (r.status !== 'exact' && r.status !== 'choose') { left.push(r.line); continue; }
        const variant = r.variant ?? 'normal';
        const same = r.match && entries.find((e) => e.typed && !e.saved && !e.attempted && e.match?.tcgId === r.match.tcgId && e.variant === variant);
        if (same) { same.quantity = Math.min(60, same.quantity + r.qty); added += r.qty; continue; }
        if (entries.length >= LIMIT) { left.push(r.line); continue; }
        entries.push({ id: scanId(), typed: r.line, hash: null, blob: null, quality: { problems: [] }, readings: null, attempts: [], match: r.match, candidates: r.candidates,
          predictedId: r.match?.tcgId ?? null, expectedId: '', confidence: r.match ? 'typed' : 'low', image: { evidence: 'unavailable' },
          status: r.match ? 'typed: exact match' : 'typed: choose the card', elapsedMs: 0, variant, ...PRINTING_DEFAULTS, quantity: r.qty, reviewed: Boolean(r.match), saved: false });
        added += r.qty;
        if (!r.match) toChoose++;
      }
      codesBox.value = left.join('\n');
      codesNote.textContent = `Added ${added} card${added === 1 ? '' : 's'} to the list below${toChoose ? ` (${toChoose} to choose from)` : ''}.${left.length ? ` ${left.length} line${left.length === 1 ? '' : 's'} not found ${left.length === 1 ? 'is' : 'are'} left in the box: check the code and number.` : ''}`;
      await persist();
      renderTray();
    } catch (err) {
      codesNote.textContent = `Couldn't look them up: ${err.message}`;
    } finally {
      codesButton.disabled = false;
    }
  }
  function controls() {
    start.disabled = busy || saving || active; pause.disabled = !active; upload.disabled = busy || saving || active;
    if (clearSession) clearSession.disabled = busy || saving;
    save.disabled = busy || saving || !entries.some((e) => e.reviewed && !e.saved);
  }
  function stopCamera() {
    active = false; camera.classList.remove('active'); idle.hidden = false; generation++; clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null;
    overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
    torch.hidden = true; zoomBox.hidden = true; zoomDigitalBox.hidden = true; previous = []; previousQuads = []; stableSince = 0; controls();
  }
  async function startCamera() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      message.textContent = 'Live camera needs HTTPS on your phone, or localhost on this computer. You can upload photos below.'; return;
    }
    start.disabled = true;
    const version = ++generation;
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
      if (disposed || version !== generation) { acquired.getTracks().forEach((t) => t.stop()); return; }
      stream = acquired; video.srcObject = stream; await video.play();
      active = true; camera.classList.add('active'); idle.hidden = true;
      const caps = stream.getVideoTracks()[0].getCapabilities?.() ?? {};
      torch.hidden = !caps.torch;
      if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        Object.assign(zoomSlider, { min: caps.zoom.min, max: Math.min(caps.zoom.max, 10), step: caps.zoom.step || 0.1, value: stream.getVideoTracks()[0].getSettings?.().zoom ?? caps.zoom.min });
        zoomBox.hidden = false;
      } else zoomDigitalBox.hidden = false;
      message.textContent = finderReady ? 'Looking for cards… Amber outlines need review; green ones have a reviewed match.' : 'Loading the card finder (the first time only takes a little while)…';
      controls(); tick();
    } catch (err) { stopCamera(); message.textContent = `Camera unavailable: ${err.message}. Use Upload deck photos below.`; }
  }
  /** The outlines over the camera picture (in its pixels; the overlay is laid over the video the same way). */
  function draw(quads, states = []) {
    const w = video.videoWidth || overlay.width;
    const hgt = video.videoHeight || overlay.height;
    if (overlay.width !== w || overlay.height !== hgt) { overlay.width = w; overlay.height = hgt; }
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    // About 3 screen pixels wide, however big the camera picture is.
    ctx.lineWidth = Math.max(2, (3 * overlay.width) / (overlay.clientWidth || overlay.width));
    ctx.lineJoin = 'round';
    quads.forEach((q, i) => { ctx.strokeStyle = states[i] ? '#16a34a' : '#f59e0b'; ctx.beginPath(); q.forEach((p, j) => j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.stroke(); });
  }
  // Reused canvases: a small one the finder works on every frame, a full-size one only when reading.
  const small = document.createElement('canvas');
  const full = document.createElement('canvas');
  /** The camera picture at full resolution (as an image the card cutter accepts). */
  function grabFull() {
    if (full.width !== video.videoWidth || full.height !== video.videoHeight) { full.width = video.videoWidth; full.height = video.videoHeight; }
    full.getContext('2d').drawImage(video, 0, 0);
    full.naturalWidth = full.width;
    full.naturalHeight = full.height;
    return full;
  }
  async function tick() {
    if (!active || disposed) return;
    if (busy) { timer = setTimeout(tick, 200); return; }
    busy = true; controls(); const version = generation;
    const started = performance.now();
    let found = 0;
    let where = '';
    try {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      // The finder works on a small copy of the camera picture (or of its zoomed middle), drawn straight
      // from the video: no full-size frame, no JPEG round trip.
      const view = zoomRect(vw, vh, digital);
      const size = detectionSize(view.width, view.height);
      if (small.width !== size.width || small.height !== size.height) { small.width = size.width; small.height = size.height; }
      const sctx = small.getContext('2d', { willReadFrequently: true });
      sctx.drawImage(video, view.x, view.y, view.width, view.height, 0, 0, size.width, size.height);
      if (!finderReady) message.textContent = 'Loading the card finder (the first time only takes a little while)…';
      const quads = toPicture(await findCardsIn(sctx.getImageData(0, 0, size.width, size.height), { minArea: 0.012, where: (w) => { where = w; } }), view.width / size.width, view);
      if (!finderReady) { finderReady = true; message.textContent = 'Looking for cards…'; }
      found = quads.length;
      if (disposed || version !== generation) return;
      await scanLive(quads, version);
    } catch (err) {
      console.warn('Live scan:', err);
      if (!disposed && version === generation) message.textContent = `Scan paused: ${err.message}`;
    } finally {
      busy = false; controls();
      if (debugOn) debugLine.textContent = `frame ${video.videoWidth}×${video.videoHeight} · ${found} outline${found === 1 ? '' : 's'} · ${Math.round(performance.now() - started)} ms · ${where || '…'}${digital > 1 ? ` · zoom ${digital}×` : ''}`;
      if (active && version === generation) timer = setTimeout(tick, quick.checked ? 120 : 200);
    }
  }
  /** One live frame's outlines: drawn at once; read once they've held still for a moment. */
  async function scanLive(quads, version) {
    if (quick.checked) {
      if (!quads.length) { if (++gone >= 3) { lock = null; pending = null; } message.textContent = 'Hold a card inside the frame.'; draw([]); previousQuads = []; return; }
      const area = (q) => Math.abs((q[1].x - q[0].x) * (q[3].y - q[0].y) - (q[1].y - q[0].y) * (q[3].x - q[0].x));
      gone = 0;
      quads = [quads.reduce((a, b) => (area(b) > area(a) ? b : a))]; // the card held up, not the ones behind it
    }
    if (!quads.length) { draw([]); message.textContent = 'Looking for cards… Move closer, leave a little space between cards, or zoom in.'; previousQuads = []; stableSince = 0; return; }
    const steady = heldStill(previousQuads, quads);
    previousQuads = quads;
    draw(quads);
    if (!steady) { stableSince = Date.now(); message.textContent = `Found ${quads.length} card${quads.length === 1 ? '' : 's'} · hold still…`; return; }
    if (Date.now() - stableSince < 350) return;
    const img = grabFull(); // the full-resolution picture, for reading the small print
    if (quick.checked) { await quickRead(img, quads[0], version); return; }
    await scanImage(img, version, true, quads);
  }
  /** Read one card of a photo: { entry } to add, { repeat } (a card already in the list), or null. */
  async function readQuad(img, quad, i, total, version, live) {
    const started = performance.now();
    const cut = await cutCard(img, quad, 'scan-card');
    if (stale(version)) return null;
    if (live && cut.quality.problems.length) { message.textContent = `Move closer or adjust the light: ${cut.quality.problems.join(', ')}.`; return null; }
    const seen = repeatOf(entries, artworkHash(cut.canvas));
    if (seen) return { repeat: seen };
    message.textContent = `Reading card ${i + 1} of ${total}…`;
    let readings, attempts, verdict, blob = cut.blob, hash = artworkHash(cut.canvas);
    try {
      const recognized = await recognizeCut(cut, img, quad, () => stale(version), { setHint: setHintOf(setIndex) });
      ({ readings, attempts, blob } = recognized);
      verdict = await judge(recognized);
      hash = verdict.hash;
    } catch (err) {
      verdict = { match: null, candidates: [], confidence: 'low', image: { evidence: 'unavailable', error: err.message }, status: 'needs review', confirmed: false };
    }
    if (stale(version)) return null;
    return { entry: { id: scanId(), hash, blob, quality: cut.quality, readings, attempts, match: verdict.match, candidates: verdict.candidates,
      predictedId: verdict.match?.tcgId ?? null, expectedId: '', confidence: verdict.confidence, image: verdict.image, status: verdict.status,
      elapsedMs: Math.round(performance.now() - started), variant: 'normal', ...PRINTING_DEFAULTS, quantity: 1,
      reviewed: Boolean(verdict.confirmed && verdict.match && autoCheck.checked), saved: false } };
  }
  /**
   * Read the cards in `img` (a photo, or a live frame with its outlines `known` already found): as
   * many at once as there are OCR workers (ocr.js), added to the list in the photo's order.
   */
  async function scanImage(img, version, live, known = null) {
    const quads = known ?? await findCards(img);
    if (stale(version)) return;
    if (!quads.length) { message.textContent = 'No card outlines found. Move closer, leave space, or use Add cards to adjust a photo manually.'; return; }
    const states = [];
    const results = new Array(quads.length);
    let next = 0;
    let flushed = 0;
    const flush = async () => {
      while (flushed < quads.length && results[flushed] !== undefined) {
        const i = flushed++;
        const r = results[i];
        if (!r || stale(version)) continue;
        const repeated = r.repeat ?? repeatOf(entries, r.entry.hash, r.entry.match);
        if (repeated) { states[i] = repeated.reviewed; repeatCount++; continue; }
        if (entries.length >= LIMIT) continue;
        entries.push(r.entry);
        states[i] = r.entry.reviewed;
        await persist();
        scheduleTray();
      }
    };
    await Promise.all(Array.from({ length: Math.min(ocrParallel(), quads.length) }, async () => {
      while (next < quads.length) {
        const i = next++;
        results[i] = stale(version) || entries.length >= LIMIT ? null : await readQuad(img, quads[i], i, quads.length, version, live).catch(() => null);
        await flush();
      }
    }));
    if (stale(version)) return;
    if (live) draw(quads, states);
    message.textContent = entries.length >= LIMIT ? `Session limit reached (${LIMIT} distinct scans). Save or clear this session to continue.` : `Scan retained. ${repeatCount} repeated sightings ignored. Verify the card and finish before saving; add physical copies explicitly.`;
  }
  /** Quick add: read the card in view; add it once its readings agree, then wait for the next card. */
  async function quickRead(img, quad, version) {
    const cut = await cutCard(img, quad, 'scan-card');
    if (disposed || version !== generation) return;
    const hash = artworkHash(cut.canvas);
    if (lock && hashDistance(hash, lock) <= 12) { draw([quad], [true]); message.textContent = 'Added. Show the next card.'; return; }
    if (cut.quality.problems.length) { draw([quad], []); message.textContent = `Hold still, closer or out of the glare: ${cut.quality.problems.join(', ')}.`; return; }
    if (!pending || hashDistance(pending.hash, hash) > 12) pending = { hash, readings: [] };
    draw([quad], []);
    message.textContent = pending.readings.length ? `Checking the match (reading ${pending.readings.length + 1})…` : 'Reading the card…';
    const started = performance.now();
    let recognized;
    let judged;
    try {
      recognized = await recognizeCut(cut, img, quad, () => disposed || version !== generation, { setHint: setHintOf(setIndex) });
      judged = await judge(recognized);
    } catch (err) { message.textContent = `Couldn't read it: ${err.message}`; return; }
    if (disposed || version !== generation || !pending) return;
    pending.readings.push({ tcgId: judged.match?.tcgId ?? null, confidence: judged.confidence, evidence: judged.image.evidence, bestId: judged.image.bestId });
    pending.last = { recognized, judged, cut };
    const verdict = agreedMatch(pending.readings);
    if (!verdict.confirmed && pending.readings.length < 3) return; // read it again on the next frame
    const { recognized: rec, judged: last } = pending.last;
    const img2 = last.image;
    const match = verdict.tcgId ? (last.candidates.find((c) => c.tcgId === verdict.tcgId) ?? last.match) : last.match;
    const same = repeatOf(entries, hash, match);
    lock = hash;
    pending = null;
    if (same && !same.saved && same.quantity < 60) {
      same.quantity++; same.reviewed = same.reviewed && verdict.confirmed; chime();
      message.textContent = `Another ${same.match?.name ?? 'copy'}: ${same.quantity} copies. Show the next card.`;
      await persist(); renderTray(); return;
    }
    const confirmed = verdict.confirmed && Boolean(match);
    if (entries.length >= LIMIT) { message.textContent = `Session limit reached (${LIMIT} distinct scans). Save or clear this session to continue.`; return; }
    entries.push({ id: scanId(), hash, blob: rec.blob, quality: cut.quality, readings: rec.readings, attempts: rec.attempts, match: match ?? null, candidates: last.candidates,
      predictedId: match?.tcgId ?? null, expectedId: '', confidence: last.confidence, image: img2,
      status: confirmed ? `confirmed by ${verdict.votes} reading${verdict.votes === 1 ? '' : 's'}` : last.status,
      elapsedMs: Math.round(performance.now() - started), variant: 'normal', ...PRINTING_DEFAULTS, quantity: 1, reviewed: confirmed && autoCheck.checked, saved: false });
    if (confirmed) chime();
    draw([quad], [confirmed]);
    message.textContent = confirmed ? `Added ${match.name} (${match.setCode ?? ''} ${match.number ?? ''}). Show the next card.` : 'Not sure about this one: it is in the list to check. Show the next card.';
    await persist(); renderTray();
  }
  function changed(entry) { entry.reviewed = false; persist(); controls(); }
  function renderTray() {
    for (const url of urls) URL.revokeObjectURL(url); urls.clear();
    counter.textContent = `${entries.reduce((n, e) => n + e.quantity, 0)} / ${target.value} cards · ${entries.filter((e) => e.reviewed).length} reviewed`;
    clear(tray, entries.map((entry) => {
      // A photographed card shows its cut-out; a typed one the official picture of the card it is matched to.
      let url = entry.match?.thumb || entry.match?.image || '';
      if (entry.blob) { url = URL.createObjectURL(entry.blob); urls.add(url); }
      const choose = h('select', { 'aria-label': 'Matched card', disabled: entry.saved || entry.attempted || saving, onchange: () => { entry.match = entry.candidates.find((c) => c.tcgId === choose.value) ?? null; changed(entry); renderTray(); } },
        h('option', { value: '' }, 'Choose a match'), entry.candidates.map((c) => h('option', { value: c.tcgId }, `${c.name} · ${c.setCode ?? c.setName ?? ''} ${c.number ?? ''}`)));
      choose.value = entry.match?.tcgId ?? '';
      const variant = h('select', { 'aria-label': 'Finish type', disabled: entry.saved || entry.attempted || saving, onchange: () => { entry.variant = variant.value; changed(entry); reviewed.checked = false; } }, meta.variants.map((v) => h('option', { value: v }, VARIANT_LABELS[v] ?? v)));
      variant.value = entry.variant;
      const reviewed = h('input', { type: 'checkbox', checked: entry.reviewed, disabled: entry.saved || entry.attempted || saving || !entry.match, onchange: () => { entry.reviewed = reviewed.checked; persist(); controls(); counter.textContent = `${entries.reduce((n, e) => n + e.quantity, 0)} / ${target.value} cards · ${entries.filter((e) => e.reviewed).length} reviewed`; } });
      const fieldset = h('fieldset', { disabled: entry.saved || entry.attempted || saving }, printingFields(entry, h, () => { changed(entry); reviewed.checked = false; }));
      const label = h('input', { type: 'text', value: entry.expectedId ?? '', placeholder: 'e.g. sv02-066', 'aria-label': 'Verified catalog ID for accuracy validation', onchange: () => { entry.expectedId = label.value.trim(); persist(); } });
      const how = entry.typed ? `Typed: ${entry.typed}` : `${entry.confidence} OCR confidence · image evidence: ${entry.image?.evidence ?? 'unavailable'}`;
      return h('article.scan-card', url ? h('img', { src: url, alt: entry.blob ? 'Captured card' : `Official picture of ${entry.match?.name ?? 'the card'}`, loading: 'lazy' }) : h('div.lookup-noimg', 'No picture'), h('div.scan-review',
        h('strong', entry.saved ? 'Saved to collection' : entry.status), h('p.muted', `${entry.attempted && !entry.saved ? 'Save awaiting confirmation; retry to finish. ' : ''}${how}`),
        entry.quality?.problems.length ? h('p', `Retake suggested: ${entry.quality.problems.join(', ')}`) : null,
        h('label.field', h('span', 'Matched card'), choose),
        h('button.btn.small', { disabled: entry.saved || entry.attempted || saving, onclick: async () => {
          const name = prompt('Card name, set code or collector number to search for:'); if (!name) return;
          try { const found = await api.lookup({ name }); if (disposed) return; entry.candidates = found.results; changed(entry); renderTray(); } catch (err) { toast(err.message, 'error'); }
        } }, 'Find another match'),
        h('label.field', h('span', 'Finish type'), variant), fieldset,
        h('p.muted', 'Pattern, texture, stamps and edition need visual verification. Options do not prove a printing exists. Special printing prices are left blank.'),
        h('label', reviewed, ' I checked the card, finish and physical copy count'),
        h('div.actions', h('button.btn.small', { disabled: entry.saved || entry.attempted || saving, onclick: () => { entries.push({ ...structuredClone(entry), id: scanId(), quantity: 1, reviewed: false, saved: false }); persist(); renderTray(); } }, 'Separate printing'), h('span', `${entry.quantity} physical ${entry.quantity === 1 ? 'copy' : 'copies'}`),
          h('button.btn.small', { disabled: entry.saved || entry.attempted || saving || entry.quantity >= 60, onclick: () => { entry.quantity++; changed(entry); renderTray(); } }, '+ Copy'),
          h('button.btn.small', { disabled: entry.saved || entry.attempted || saving || entry.quantity <= 1, onclick: () => { entry.quantity--; changed(entry); renderTray(); } }, '− Copy'),
          h('button.btn.small', { disabled: entry.saved || entry.attempted || saving, onclick: () => { entries = entries.filter((e) => e !== entry); persist(); renderTray(); } }, 'Remove')),
        h('details', h('summary', 'Accuracy validation'), h('label.field', h('span', 'Manually verified catalog ID'), label))));
    })); controls();
  }
  async function saveReviewed() {
    stopCamera();
    const selected = entries.filter((e) => e.reviewed && e.match && !e.saved);
    if (!selected.length || saving || busy) return;
    let releaseSave;
    pendingSaves.set(userKey, new Promise((resolve) => { releaseSave = resolve; }));
    saving = true; controls(); renderTray();
    try {
      const payload = selected.flatMap((e) => Array.from({ length: e.quantity }, (_, i) => ({ photo: e.blob, scan_token: `${e.id}-${i}`, name: e.match.name, tcg_id: e.match.tcgId,
        set_code: e.match.setCode, number: e.match.number, variant: e.variant, ...Object.fromEntries(Object.keys(PRINTING_DEFAULTS).map((k) => [k, e[k]])) })));
      const owned = await api.duplicates(payload.filter((p) => p.scan_token.endsWith('-0')));
      if (owned.owned?.some((n) => n > 0) && !await confirmDialog('Some cards are already in your collection. Add these reviewed physical copies?', { okLabel: 'Add copies', danger: false })) return;
      // Save bounded batches; per-copy tokens make retrying a lost response safe.
      for (const e of selected) {
        e.attempted = true; await persist();
        await api.createCards(payload.filter((p) => p.scan_token.startsWith(e.id)));
        e.saved = true; await persist();
      }
      toast('Reviewed cards saved to your collection', 'success');
    } catch (err) { toast(`Save interrupted: ${err.message}. Retry safely from this session.`, 'error'); }
    finally { saving = false; pendingSaves.delete(userKey); releaseSave(); if (!disposed) renderTray(); }
  }
  const clearSession = h('button.btn', { onclick: async () => {
    if (busy || saving || !await confirmDialog('Clear this scan session? Saved collection cards will stay.', { okLabel: 'Clear session' })) return;
    stopCamera(); entries = []; repeatCount = 0; await persist(); renderTray();
  } }, 'Clear session');
  clear(root, h('div.page-head', h('h1', 'Scan a deck'), h('p.muted', 'Scan visible cards as you move across the table. Cards hidden in a stack cannot be read.')),
    h('section.panel', h('div.actions', h('label', 'Deck size ', target), counter),
      h('div.actions.scan-modes', h('label', quick, ' One card at a time (quick add)'), h('label', autoCheck, ' Tick matches that agree as checked')),
      h('div.actions.scan-set', h('label', 'All these cards are from ', setPick), setNote),
      camera, h('div.actions', start, pause, torch, zoomBox, zoomDigitalBox), message, debugLine,
      h('label.field', h('span', 'Upload deck photos'), upload)),
    h('section.panel.scan-typed', h('h2', 'Type or paste card numbers'), codesNote, codesBox, h('div.actions', codesButton)),
    h('section.panel', h('h2', 'Review your scan'), h('p.muted', 'Similar cards are held as one scan. Use + Copy for identical copies, or Separate printing for a copy with a different finish.'),
      h('div.actions', save, h('a.btn', { href: '#/' }, 'Collection'),
        h('button.btn', { onclick: () => {
          const blob = new Blob([JSON.stringify(validationReport(entries), null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: 'scan-validation.json' }); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        } }, 'Export accuracy results'),
        clearSession), tray));
  target.addEventListener('change', () => { target.value = Math.max(1, Math.min(1000, Number(target.value) || 60)); persist(); renderTray(); });
  try { const stored = await sessionStore(userKey); entries = stored?.entries ?? []; target.value = stored?.target ?? 60; } catch { message.textContent = 'Session recovery unavailable in this browser. Keep the page open until saving.'; }
  camera.classList.toggle('quick', quick.checked);
  renderTray();
  loadSets();
  const dispose = () => { if (disposed) return; disposed = true; setBuild?.abort(); cancelAnimationFrame(trayFrame); stopCamera(); for (const url of urls) URL.revokeObjectURL(url); observer.disconnect(); window.removeEventListener('pagehide', dispose); document.removeEventListener('visibilitychange', hidden); };
  const hidden = () => { if (document.hidden) stopCamera(); };
  const observer = new MutationObserver(() => { if (!root.isConnected) dispose(); });
  observer.observe(document.getElementById('view'), { childList: true });
  window.addEventListener('pagehide', dispose); document.addEventListener('visibilitychange', hidden);
}
