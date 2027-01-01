// End-to-end walkthrough in a real browser, using the reference photos in docs/reference:
// create the owner profile, add a pack, upload a photo of three cards (auto-split) plus a single
// card, match them to their official versions, save, search, open a card, catch a duplicate, use
// the gallery views, filters and bulk changes, check a set, and confirm everything survives a
// server restart.
//
//   npm run test:e2e            (set SCREENSHOTS=1 to refresh docs/screenshots)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../server/app.js';
import { EbayClient } from '../../server/ebay.js';
import { Models3D } from '../../server/models3d.js';
import { PriceTrackerClient } from '../../server/priceTracker.js';
import { mockCatalog, startMockSources } from '../helpers/mock-sources.js';
import { addModel } from '../helpers/tiny-onnx.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REF = (f) => path.join(ROOT, 'docs', 'reference', f);
const SHOTS = process.env.SCREENSHOTS ? path.join(ROOT, 'docs', 'screenshots') : null;

async function startServer(dataDir, mock, port = 0) {
  const ebay = new EbayClient({ clientId: 'id', clientSecret: 'secret', baseUrl: mock.ebayUrl });
  const priceTracker = new PriceTrackerClient({ apiKey: 'test-key', baseUrl: mock.pptUrl });
  const models3d = new Models3D({ dataDir, indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles });
  const app = createApp({ dataDir, catalog: mockCatalog(mock), ebay, priceTracker, models3d });
  const server = await new Promise((resolve) => {
    const s = app.listen(port, '127.0.0.1', () => resolve(s));
  });
  return {
    port: server.address().port,
    stop: async () => {
      await new Promise((r) => server.close(r));
      app.locals.store.close();
    },
  };
}

const step = (msg) => console.log(`• ${msg}`);

const mock = await startMockSources();
// A stand-in for the local Python grading service (the real one is optional and not needed here).
const grader = { online: false };
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAOAAoDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDfooor4U9k/9k=';
const scanSide = () => {
  const jpg = `data:image/jpeg;base64,${TINY_JPEG}`;
  const png = `data:image/png;base64,${PNG_1PX}`;
  const reg = (key, grade) => ({ key, grade, fraction: grade < 8 ? 0.12 : 0.01, severity: grade >= 9 ? 'none' : grade >= 8 ? 'minor' : 'moderate', white: grade < 8 ? 0.1 : 0.01, dark: 0.004, image: jpg, mask: png });
  return { flat: jpg, surface_map: png, corners: [reg('tl', 9), reg('tr', 7), reg('bl', 10), reg('br', 8)], edges: [reg('top', 10), reg('bottom', 8), reg('left', 9), reg('right', 10)] };
};
const graderServer = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    if (!grader.online) { res.statusCode = 503; return res.end(JSON.stringify({ detail: 'down' })); }
    if (req.url === '/health') return res.end(JSON.stringify({ ready: true, engine: 'viridian-cv' }));
    const side = (lr) => ({ centering: { ok: true, grade: 9, left_right: lr, top_bottom: '52/48', confidence: 'medium', axis_note: 'L/R is the reliable axis; T/B is approximate on modern layouts' }, corners: { grade: 7, confidence: 'low' }, edges: { grade: 8, confidence: 'low' }, surface: { grade: 8, confidence: 'low' }, experimental_overall: 8 });
    res.end(JSON.stringify({
      ok: true, engine: 'viridian-cv', status: 'complete', experimental_overall: 8, front: side('55/45'), back: side('51/49'),
      capture: { front: { ok: true, warnings: [] }, back: { ok: true, warnings: [] } }, reference_used: true,
      warnings: ['Corners, edges, and surface are unvalidated visual heuristics.'],
      front_overlay: `data:image/png;base64,${PNG_1PX}`, back_overlay: `data:image/png;base64,${PNG_1PX}`,
      precision: { front: scanSide(), back: scanSide() },
      findings: [{ side: 'front', area: 'Top-right corner', kind: 'possible whitening', severity: 'moderate', grade: 7, detail: '10.0% of the measured corner area is bright and colourless' }],
    }));
  });
});
await new Promise((r) => graderServer.listen(0, '127.0.0.1', r));
process.env.GRADER_SERVICE_URL = `http://127.0.0.1:${graderServer.address().port}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-e2e-'));
let srv = await startServer(dataDir, mock);
const base = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// Tesseract's Japanese model logs "Parameter not found" for settings its engine doesn't use: harmless.
// Tesseract's engine logs its own diagnostics as errors ("Parameter not found", and on noisy text
// such as a blurry photo "Image too small to scale" / "Line cannot be recognized"): not app errors.
const TESSERACT_NOISE = /^(Warning: Parameter not found|Image too small to scale|Line cannot be recognized)/;
page.on('console', (m) => m.type() === 'error' && !TESSERACT_NOISE.test(m.text()) && errors.push(m.text()));
// WebGL misuse (e.g. a pass reading the texture it draws into) is only a console warning.
page.on('console', (m) => m.type() === 'warning' && /GL_INVALID|Feedback loop/.test(m.text()) && errors.push(m.text()));
const shot = async (name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

try {
  step('first start: create the owner profile');
  await page.goto(base);
  await page.getByRole('heading', { name: 'Welcome!' }).waitFor();
  assert.ok(await page.locator('.nav').isHidden(), 'nothing but the setup until signed in');
  await page.getByLabel('Username').fill('kevin');
  await page.getByLabel('Display name').fill('Kevin');
  await page.getByLabel('Password (6+ characters)').fill('pikachu-123');
  await shot('00-setup');
  await page.getByRole('button', { name: 'Create my profile' }).click();

  step('empty collection');
  await page.getByText('Your Pokédex is empty').waitFor();
  await page.locator('.account-name', { hasText: 'Kevin' }).waitFor();
  await shot('01-empty');

  step('choose a new pack and upload its photo');
  await page.getByRole('link', { name: '+ Add', exact: true }).click();
  await page.getByLabel('Pulled from').selectOption('new');
  await page.locator('.new-packs input[type=file]:not([capture])').setInputFiles(REF('voltorb-reverse-holo.jpg'));
  await page.locator('.pack-item input[type=text]').first().fill('Paldea Evolved booster pack');

  step('upload a photo with three cards: each is found, cut out and straightened');
  const cardInput = page.locator('section.panel').nth(1).locator('input[type=file]:not([capture])');
  await cardInput.setInputFiles(REF('three-cards.jpg'));
  await page.getByText('3 cards found in this photo').waitFor({ timeout: 60000 });
  assert.equal(await page.locator('.card-item').count(), 3);

  const item = (i) => page.locator('.card-item').nth(i);
  const cutOut = await item(0).locator('.card-item-photo img').evaluate(async (img) => {
    await img.decode();
    return { w: img.naturalWidth, h: img.naturalHeight };
  });
  assert.ok(Math.abs(cutOut.w / cutOut.h - 63 / 88) < 0.01, `card picture is card-shaped (${cutOut.w}×${cutOut.h})`);

  step('each card is read from the photo and matched automatically — nothing typed');
  for (const [i, name] of ['Voltorb', 'Punk Helmet', 'Linoone'].entries()) {
    await item(i).locator('.match-note', { hasText: `Official card: ${name}` }).waitFor({ timeout: 90000 });
    await item(i).locator('.read-note', { hasText: 'Read from the photo' }).waitFor();
    await item(i).locator('.read-status.recognized', { hasText: 'Recognized' }).waitFor();
  }
  await page.locator('.batch-summary', { hasText: '3 recognized' }).waitFor();
  assert.equal(await item(0).getByLabel('Set code').inputValue(), 'PAL');
  assert.equal(await item(0).getByLabel('Number').inputValue(), '066/193');
  assert.equal(await item(1).getByLabel('Number').inputValue(), '092/094');
  assert.equal(await item(2).getByLabel('Set code').inputValue(), 'OBF');

  step('a close-up of a single card is read too');
  await cardInput.setInputFiles(REF('voltorb-reverse-holo.jpg'));
  await page.locator('.source').nth(1).getByText('1 card in this photo').waitFor({ timeout: 60000 });
  await item(3).locator('.match-note', { hasText: 'Official card: Voltorb · PAL' }).waitFor({ timeout: 90000 });
  step('the variant is suggested from the foil in the photo and the card’s printings; “Use” confirms it');
  await item(0).locator('.variant-suggestion', { hasText: 'Suggested: Normal' }).waitFor({ timeout: 30000 });
  const tip = item(3).locator('.variant-suggestion', { hasText: 'Suggested: Reverse holo' });
  await tip.waitFor({ timeout: 30000 });
  assert.match(await tip.textContent(), /\d+% sure/);
  assert.equal(await item(3).getByLabel('Variant').inputValue(), 'normal', 'nothing changes until the user confirms');
  await tip.getByRole('button', { name: 'Use' }).click();
  assert.equal(await item(3).getByLabel('Variant').inputValue(), 'reverse-holo');
  await page.getByText('4 of 4 matched to an official card').waitFor();
  await shot('02-add-cards');

  step('tilt scan: more photos of the same card update the suggestion, but never change the choice');
  await item(3).locator('.variant-hint input[type=file]').setInputFiles([REF('voltorb-reverse-holo.jpg')]);
  // The same photo again shows no change in shine, so the scan reads "no foil": the user's choice stays.
  await item(3).locator('.variant-suggestion', { hasText: '(tilt scan)' }).waitFor({ timeout: 60000 });
  await item(3).getByRole('button', { name: /Add another angle \(2 photos\)/ }).waitFor();
  assert.equal(await item(3).getByLabel('Variant').inputValue(), 'reverse-holo');

  step('adjust the outlines in the crop editor');
  await page.locator('.source').first().getByRole('button', { name: 'Adjust cards' }).click();
  await page.locator('.crop-shape').nth(2).waitFor();
  assert.equal(await page.locator('.crop-shape').count(), 3);
  assert.equal(await page.locator('.crop-handle').count(), 12, 'four corner handles per card');
  await shot('03-crop-editor');
  // ✂ splits an outline in two (two touching cards taken for one); Cancel leaves the outlines as they were.
  await page.getByRole('button', { name: 'Split card 3 in two' }).click();
  await page.locator('.crop-shape').nth(3).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Use these 4 cards' }).count(), 1);
  await page.locator('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  await page.locator('.source').first().getByRole('button', { name: 'Adjust cards' }).click();
  await page.locator('.crop-shape').nth(2).waitFor();
  assert.equal(await page.locator('.crop-shape').count(), 3);
  await page.getByRole('button', { name: 'Use these 3 cards' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  await item(0).locator('.match-note', { hasText: 'Official card: Voltorb' }).waitFor({ timeout: 90000 });
  await page.getByText('4 of 4 matched to an official card').waitFor({ timeout: 90000 });

  step('save: lands on the pack page with all four cards');
  await page.getByRole('button', { name: 'Save 4 cards' }).click();
  await page.getByRole('heading', { name: 'Paldea Evolved booster pack' }).waitFor();
  await page.locator('.card-tile').nth(3).waitFor();
  assert.equal(await page.locator('.card-tile').count(), 4);
  await shot('04-pack');

  step('search the pack');
  await page.getByLabel('Search cards in this pack').fill('helmet');
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 1);

  step('search the whole collection');
  await page.getByRole('link', { name: 'Collection' }).click();
  await page.locator('.card-tile').nth(3).waitFor();
  step('each card shows its rarity, estimated pull chance and market price');
  const voltorbTile = page.locator('.card-tile', { hasText: 'Reverse holo' });
  await voltorbTile.locator('.rarity', { hasText: 'Common' }).waitFor();
  assert.equal((await voltorbTile.locator('.price').textContent()).trim(), '$0.25');
  assert.equal(await voltorbTile.locator('.card-foot span').first().textContent(), '1 in 93 packs');
  assert.match(await voltorbTile.locator('.card-foot span').first().getAttribute('title'), /^1\.\d% per booster pack/);
  assert.equal(await voltorbTile.locator('.set-tag').textContent(), 'PAL');
  await page.locator('.stats', { hasText: 'Est. value' }).waitFor();
  await page.getByLabel('Sort').selectOption('value');
  await page.waitForFunction(() => document.querySelector('.card-tile .price')?.textContent === '$0.25');
  await page.getByLabel('Sort').selectOption('');

  await page.getByLabel('Search cards').fill('voltorb');
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 2);
  await page.getByLabel('Search cards').fill('');
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 4);
  await shot('05-collection');

  step('open a card: user photo and official image side by side');
  await page.locator('.card-tile', { hasText: 'Linoone' }).click();
  const dialog = page.locator('dialog.modal');
  await dialog.getByText('Your photo').waitFor();
  await dialog.locator('img[alt^="Official card"]').waitFor();
  await dialog.getByText('Paldea Evolved booster pack').waitFor();
  await dialog.locator('dd', { hasText: /\d{4}/ }).first().waitFor();
  await dialog.locator('.market .rarity', { hasText: 'Uncommon' }).waitFor();
  await dialog.locator('.market', { hasText: 'per booster pack' }).waitFor();
  await dialog.locator('.market .price-big', { hasText: '$0.12' }).waitFor(); // tcgcsv backup price
  await shot('06-card-detail');
  await page.keyboard.press('Escape');

  step('price history and eBay graded sales from PokemonPriceTracker');
  await page.locator('.card-tile', { hasText: 'Reverse holo' }).click();
  const history = page.locator('dialog.modal .price-history');
  await history.locator('td', { hasText: 'PSA 10' }).waitFor();
  assert.match(await history.locator('tr', { hasText: 'PSA 10' }).textContent(), /12.*\$24\.50.*\$23\.00/);
  await history.getByText(/Population: PSA 10: 143/).waitFor();
  assert.match(await history.locator('.tracker-foot').textContent(), /updated just now · \d+ of 100 credits used today/);
  await history.getByLabel('Price line').selectOption('pokemonpricetracker|Market price');
  assert.ok(await history.locator('.trend-segment').count() >= 2, 'daily line drawn');
  if (SHOTS) {
    await page.setViewportSize({ width: 1280, height: 1900 });
    await history.screenshot({ path: path.join(SHOTS, '13-price-history.png') });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  const pptCalls = mock.state.pptRequests.length;
  await page.keyboard.press('Escape');
  await page.locator('.card-tile', { hasText: 'Reverse holo' }).click();
  await history.locator('td', { hasText: 'PSA 10' }).waitFor();
  assert.equal(mock.state.pptRequests.length, pptCalls, 'opening the card again uses the cache — no credits');

  step('eBay sold prices: average, coloured trend chart and the sold listings');
  const ebay = page.locator('dialog.modal .ebay');
  // PokemonPriceTracker already contributed its one graded sale (a PSA 10 for $25).
  await ebay.locator('.stat', { hasText: '1 sale' }).waitFor();
  await ebay.getByRole('button', { name: 'Update from eBay' }).click();
  await ebay.locator('.stat', { hasText: 'Average sold' }).waitFor();
  await ebay.locator('.stat', { hasText: '13 sales' }).waitFor();
  assert.match(await ebay.locator('.stat', { hasText: 'Average sold' }).textContent(), /\$4\.48/); // (8.25 raw + 2 × $25 PSA 10) / 13
  await ebay.getByLabel('Which sales').selectOption('raw');
  await ebay.locator('.stat', { hasText: '11 sales' }).waitFor();
  const colours = await ebay.locator('.trend-segment').evaluateAll((els) => els.map((e) => [e.dataset.direction, e.getAttribute('stroke')]));
  assert.deepEqual([...new Set(colours.map(([d, c]) => `${d}:${c}`))].sort(), ['down:#dc2626', 'flat:#eab308', 'up:#16a34a']);
  assert.match(await ebay.locator('.stat', { hasText: 'Average sold' }).textContent(), /\$0\.75/);
  assert.deepEqual(await ebay.locator('.trend-segment').evaluateAll((els) => els.map((e) => e.dataset.direction)), ['up', 'up', 'down', 'down', 'flat', 'flat']);
  await ebay.getByRole('button', { name: 'Monthly' }).click();
  assert.deepEqual(await ebay.locator('.trend-segment').evaluateAll((els) => els.map((e) => e.dataset.direction)), ['down']);
  await ebay.getByRole('button', { name: 'Weekly' }).click();
  const firstListing = ebay.locator('.ebay-listings tbody tr').first();
  assert.match(await firstListing.getByRole('link').getAttribute('href'), /^https:\/\/www\.ebay\.com\/itm\//);
  if (SHOTS) {
    await page.setViewportSize({ width: 1280, height: 1900 }); // tall enough for the whole section
    await ebay.screenshot({ path: path.join(SHOTS, '12-ebay-sold-prices.png') });
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  step('paste sold listings copied from eBay.com');
  await ebay.getByLabel('Which sales').selectOption('all');
  await ebay.locator('summary', { hasText: 'Add sales from eBay.com' }).click();
  assert.match(await ebay.getByRole('link', { name: /Open the sold listings on eBay/ }).getAttribute('href'), /^https:\/\/www\.ebay\.com\/sch\/.*LH_Sold=1/);
  const pasted = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'ebay', 'sold-page.html'), 'utf8');
  await ebay.locator('.paste-box').evaluate((box, html) => {
    const data = new DataTransfer();
    data.setData('text/html', html);
    data.setData('text/plain', 'ignored');
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, pasted);
  await page.getByText('Added 3 sales · skipped 1 that weren’t this card').waitFor();
  // Phones usually copy plain text only: the same results must come out of it.
  const fromText = await page.evaluate(async (text) => (await import('/js/ebay.js')).parseEbayPaste({ text }),
    fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'ebay', 'sold-page.txt'), 'utf8'));
  assert.deepEqual(fromText.map((l) => [l.price, l.soldAt.slice(0, 10)]), [[0.66, '2026-08-25'], [0.7, '2026-09-01'], [14.5, '2026-09-03']]);
  await ebay.getByLabel('Which sales').locator('option', { hasText: 'All sales (16)' }).waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');

  step('search any card online and add it to the collection');
  await page.getByRole('link', { name: 'Search', exact: true }).click();
  await page.getByLabel('Card name').fill('punk helmet');
  await page.locator('.card-tile', { hasText: 'Punk Helmet' }).first().waitFor();
  await page.locator('.card-tile', { hasText: 'Owned ×1' }).waitFor();
  await page.getByLabel('Card name').fill('');
  await page.getByLabel('Set code').fill('PAL');
  await page.getByLabel('Number').fill('067/193');
  await page.locator('.card-tile', { hasText: 'Electrode' }).click();
  const found = page.locator('dialog.modal');
  await found.locator('.market', { hasText: 'Pull chance' }).waitFor();
  await shot('09-search-card');
  await found.getByRole('button', { name: 'Add to my collection' }).click();
  await page.getByText('Added Electrode to your collection').waitFor();
  await page.locator('.card-tile', { hasText: 'Owned ×1' }).waitFor();
  await shot('10-search');

  step('second source: TCGdex down, search still works');
  mock.state.tcgdexDown = true;
  await page.getByLabel('Set code').fill('OBF');
  await page.getByLabel('Number').fill('167/197');
  await page.locator('.card-tile', { hasText: 'Zigzagoon' }).waitFor();
  mock.state.tcgdexDown = false;

  step('a promo card (number only, no set total) is read and matched');
  await page.goto(`${base}/#/add`);
  await page.getByRole('heading', { name: 'Add cards' }).waitFor();
  await page.locator('section.panel').nth(1).locator('input[type=file]:not([capture])').setInputFiles(REF('froakie-promo.webp'));
  await page.locator('.card-item .match-note', { hasText: 'Official card: Froakie' }).waitFor({ timeout: 90000 });
  assert.equal(await page.locator('.card-item').getByLabel('Set code').inputValue(), 'MEP');
  assert.equal(await page.locator('.card-item').getByLabel('Number').inputValue(), '060');
  await page.locator('.card-item .variant-suggestion', { hasText: 'Suggested: Promo · certain' }).waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.card-item').getByLabel('Variant').inputValue(), 'promo', 'a certain printing is filled in');
  await shot('11-read-promo');

  step('a blurry photo: the card is still found, and a retake is suggested');
  assert.equal(await page.locator('.card-item .retake-note').count(), 0, 'a sharp photo gets no advice');
  const blurry = await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.filter = 'blur(9px)';
    ctx.drawImage(img, 0, 0);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, `data:image/jpeg;base64,${fs.readFileSync(REF('voltorb-reverse-holo.jpg')).toString('base64')}`);
  await page.locator('section.panel').nth(1).locator('input[type=file]:not([capture])')
    .setInputFiles({ name: 'blurry.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(blurry, 'base64') });
  const blurredItem = page.locator('.source').nth(1).locator('.card-item');
  await blurredItem.locator('.retake-note', { hasText: 'Retake suggested: this card is blurry' }).waitFor({ timeout: 60000 });
  await shot('16-retake');

  step('a Japanese card is read (Japanese name + "SV2a 100/165"), matched and saved with its picture');
  await page.goto(`${base}/#/add`);
  await page.reload(); // a fresh Add page, without the promo from the step before
  await page.getByRole('heading', { name: 'Add cards' }).waitFor();
  await page.locator('section.panel').nth(1).locator('input[type=file]:not([capture])')
    .setInputFiles(path.join(ROOT, 'tests', 'fixtures', 'photos', 'japanese-voltorb.jpg'));
  const jp = page.locator('.card-item');
  await jp.locator('.match-note', { hasText: 'Official card: ビリリダマ · JP · SV2a · 100/165' }).waitFor({ timeout: 120000 });
  await jp.locator('.read-note', { hasText: 'Read from the photo' }).waitFor();
  assert.equal(await jp.getByLabel('Name').inputValue(), 'ビリリダマ');
  await jp.locator('.variant-reasons', { hasText: 'Poké Ball pattern' }).waitFor({ timeout: 30000 });
  await shot('14-japanese-card');
  await page.getByRole('button', { name: 'Save 1 card' }).click();
  await page.getByRole('heading', { name: 'My collection' }).waitFor();
  const jpTile = page.locator('.card-tile', { hasText: 'ビリリダマ' });
  await jpTile.locator('.lang-tag', { hasText: 'JP' }).waitFor();
  assert.equal(await jpTile.locator('.price').textContent(), '$0.36', 'Cardmarket €0.30 shown in dollars');
  await page.getByLabel('Search cards').fill('japanese');
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 1);
  await page.getByLabel('Search cards').fill('');

  step('add packs on their own: several at once');
  await page.goto(`${base}/#/add-packs`);
  await page.getByRole('heading', { name: 'Add packs' }).waitFor();
  await page.locator('input[type=file]:not([capture])').setInputFiles([REF('three-cards.jpg'), REF('voltorb-reverse-holo.jpg')]);
  await page.locator('.pack-item').nth(1).waitFor();
  await page.locator('.pack-item').nth(0).locator('input[type=text]').first().fill('Obsidian Flames tin');
  await page.locator('.pack-item').nth(0).locator('select').selectOption('tin');
  await page.locator('.pack-item').nth(1).locator('input[type=text]').first().fill('Holiday bundle');
  await page.locator('.pack-item').nth(1).locator('select').selectOption('bundle');
  await page.getByRole('button', { name: 'Save 2 packs' }).click();
  await page.locator('.pack-tile').nth(2).waitFor();
  assert.equal(await page.locator('.pack-tile').count(), 3);
  await shot('07-packs');

  step('a card that is already in the collection: the duplicate check asks first');
  await page.goto(`${base}/#/add`);
  await page.reload();
  await page.getByRole('heading', { name: 'Add cards' }).waitFor();
  await page.locator('section.panel').nth(1).locator('input[type=file]:not([capture])').setInputFiles(REF('voltorb-reverse-holo.jpg'));
  await page.locator('.card-item .match-note', { hasText: 'Official card: Voltorb · PAL' }).waitFor({ timeout: 90000 });
  await page.getByRole('button', { name: 'Save 1 card' }).click();
  const dup = page.locator('dialog.modal .duplicate-check');
  await dup.getByRole('heading', { name: 'You already have this card' }).waitFor();
  await dup.getByText('1 already in your collection').waitFor();
  await shot('15-duplicate-check');
  await dup.getByRole('button', { name: 'No' }).click();
  await page.locator('.card-item.duplicate').waitFor();
  await page.getByRole('button', { name: 'Save 1 card' }).click();
  await dup.getByRole('button', { name: 'Yes, add anyway' }).click();
  await page.getByRole('heading', { name: 'My collection' }).waitFor();

  step('gallery: copies grouped (×2), compact and table views, and the duplicates preset');
  await page.locator('.card-tile .badge.qty', { hasText: '×2' }).waitFor();
  assert.equal(await page.locator('.card-tile').count(), 6, 'two Voltorbs in one tile');
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Compact' }).click();
  await page.locator('.card-tile.compact').first().waitFor();
  await page.getByRole('group', { name: 'Density' }).getByRole('button', { name: 'Compact' }).click();
  await page.locator('.card-grid.density-compact').waitFor();
  await shot('16-compact-gallery');
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Table' }).click();
  await page.locator('.collection-table tbody tr').nth(5).waitFor();
  await page.locator('.collection-table').getByRole('button', { name: 'Value' }).click();
  await page.waitForFunction(() => document.querySelector('.collection-table tbody tr td.num:last-child')?.textContent === '$0.36');
  await shot('17-table-view');
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Detailed' }).click();
  await page.getByRole('button', { name: 'Duplicates', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 1);
  await page.getByRole('button', { name: 'Duplicates', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 6);
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Language').selectOption('ja');
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 1);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 6);

  step('bulk changes: select cards, set their condition, move them to the trash and undo');
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.locator('.card-tile', { hasText: 'Linoone' }).click();
  await page.locator('.card-tile', { hasText: 'Punk Helmet' }).click();
  await page.locator('.bulk-bar', { hasText: '2 selected' }).waitFor();
  await shot('18-bulk-select');
  await page.locator('.bulk-bar select').nth(1).selectOption('LP');
  await page.getByText('Condition updated').waitFor();
  await page.locator('.card-tile', { hasText: 'Linoone' }).locator('.chip', { hasText: 'LP' }).waitFor();
  await page.locator('.card-tile', { hasText: 'Linoone' }).click();
  await page.locator('.bulk-bar').getByRole('button', { name: 'Delete' }).click();
  await page.locator('dialog.modal').getByRole('button', { name: 'Move to trash' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 5);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 6);
  await page.getByRole('button', { name: 'Done selecting' }).click();

  step('the card page keeps each copy: condition, cost, storage');
  await page.locator('.card-tile', { hasText: 'Linoone' }).click();
  const cardDialog = page.locator('dialog.modal');
  await cardDialog.locator('dd', { hasText: 'LP — Lightly Played' }).waitFor();
  await cardDialog.getByRole('button', { name: 'Edit' }).click();
  await cardDialog.getByLabel('Paid (USD)').fill('1.50');
  await cardDialog.getByLabel('Stored in').fill('Binder 1, page 3');
  await cardDialog.getByRole('button', { name: 'Save changes' }).click();
  await cardDialog.locator('dd', { hasText: 'Binder 1, page 3' }).waitFor();
  await page.keyboard.press('Escape');

  step('sets: completion of each set and its full checklist');
  await page.getByRole('link', { name: 'Sets', exact: true }).click();
  const palTile = page.locator('.set-tile', { hasText: 'PAL' });
  await palTile.waitFor();
  await palTile.click();
  await page.locator('.metric', { hasText: 'Cards owned' }).waitFor();
  await page.locator('.check-tile.missing').first().waitFor();
  await page.locator('.check-tile.owned', { hasText: 'Voltorb' }).waitFor();
  await shot('19-set-checklist');
  await page.getByRole('button', { name: 'Missing', exact: true }).click();
  assert.equal(await page.locator('.check-tile.owned').count(), 0);

  step('dark mode from the account menu');
  await page.locator('.account-button').click();
  await page.getByRole('button', { name: /Dark mode/ }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.goto(base);
  await page.locator('.card-tile').first().waitFor();
  await shot('20-dark-mode');
  await page.locator('.account-button').click();
  await page.getByRole('button', { name: /Light mode/ }).click();

  step('pre-grade: offline service is shown calmly; with it running, a report is saved, reopened and deleted');
  await page.getByRole('link', { name: 'Pre-grade' }).click();
  await page.getByRole('heading', { name: 'Pre-grade' }).waitFor();
  await page.locator('.gr-notice', { hasText: 'Experimental CV estimate — not professional grading.' }).waitFor();
  await page.getByLabel('Search cards to pre-grade').fill('linoone');
  await page.locator('.gr-card-option').first().getByRole('button', { name: 'Pre-grade' }).click();
  let gr = page.locator('dialog.modal');
  await gr.locator('.gr-connection', { hasText: 'Grading service offline' }).waitFor();
  assert.ok(await gr.getByRole('button', { name: 'Analyze both photos' }).isDisabled(), 'no analysis while offline');
  await page.keyboard.press('Escape');
  grader.online = true;
  await page.locator('.card-tile, .gr-card-option').first().waitFor();
  await page.locator('.gr-card-option').first().getByRole('button', { name: 'Pre-grade' }).click();
  gr = page.locator('dialog.modal');
  await gr.locator('.gr-connection.gr-ready').waitFor();
  await gr.getByLabel('Front photo').setInputFiles(REF('voltorb-reverse-holo.jpg'));
  await gr.getByLabel('Back photo').setInputFiles(REF('voltorb-reverse-holo.jpg'));
  await gr.getByRole('button', { name: 'Analyze both photos' }).click();
  await gr.locator('.gr-report .gr-big', { hasText: '~8' }).waitFor();
  await gr.locator('.gr-report .gr-notice', { hasText: 'Experimental CV estimate — not professional grading.' }).waitFor();
  // The virtual slab: card name, estimate and the "not a pro grade" stamp, flips to the back.
  const slab = gr.locator('.slab-wrap');
  await slab.locator('.slab-face.front .slab-title', { hasText: 'Linoone' }).waitFor();
  await slab.locator('.slab-face.front .slab-grade', { hasText: '~8' }).waitFor();
  await slab.locator('.slab-face.front .slab-stamp', { hasText: 'EXPERIMENTAL' }).waitFor();
  await slab.getByRole('button', { name: '↻ Flip' }).click();
  await slab.locator('.slab-inner.flipped').waitFor();
  await slab.getByRole('button', { name: 'Original photo' }).click();
  assert.match(await slab.locator('.slab-face.front .slab-window img').getAttribute('src'), /\/front\.jpg$/);
  // Breakdown, precision scan with close-ups and view modes, and the list of findings.
  await gr.locator('.gr-cat', { hasText: 'Centering' }).locator('.gr-analysis', { hasText: 'L/R 55/45' }).waitFor();
  await gr.locator('.gr-cat', { hasText: 'Corners' }).locator('.gr-tag', { hasText: 'Screening only' }).waitFor();
  assert.equal(await gr.locator('.gr-corner-grid .gr-closeup').count(), 4);
  assert.equal(await gr.locator('.gr-edge-list .gr-closeup').count(), 4);
  const tr = gr.locator('.gr-closeup', { hasText: 'Top-right corner' });
  await tr.getByRole('button', { name: 'Map' }).click();
  await tr.locator('.gr-zoom.v-map').waitFor();
  await gr.getByRole('tab', { name: 'Back' }).click();
  await gr.locator('.gr-sub', { hasText: 'Back corners' }).waitFor();
  await gr.locator('.gr-findings tr', { hasText: 'possible whitening' }).waitFor();
  await gr.locator('.gr-history-item').first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Collection' }).click();
  await page.locator('.card-tile', { hasText: 'Linoone' }).click();
  await page.locator('dialog.modal').getByRole('button', { name: 'Pre-grade card' }).click();
  gr = page.locator('dialog.modal');
  await gr.locator('.gr-history-item').first().getByRole('button', { name: 'View' }).click();
  await gr.locator('.gr-report').waitFor();
  await gr.locator('.gr-history-item').first().getByRole('button', { name: 'Delete' }).click();
  await page.locator('dialog.modal').last().getByRole('button', { name: 'Delete' }).click();
  await gr.getByText('No inspections saved for this card yet.').waitFor();
  await page.keyboard.press('Escape');
  grader.online = false;

  // 3D steps get long time limits: the test browser draws without a graphics card.
  step('PokéBattles: one card pops out of its card in 3D and tries its moves (showcase)');
  await page.getByRole('link', { name: 'PokéBattles' }).click();
  await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
  await page.locator('.bt-tile').first().waitFor();
  assert.equal(await page.locator('.bt-tile', { hasText: 'Punk Helmet' }).count(), 0, 'Trainer cards can’t battle');
  await page.locator('.bt-tile', { hasText: 'Electrode' }).click();
  await page.locator('.bt-slot', { hasText: 'Electrode' }).locator('.bt-ok', { hasText: '3D model' }).waitFor();
  await page.getByRole('button', { name: '✨ Showcase' }).click();
  await page.locator('canvas.stage-canvas').waitFor();
  await page.locator('.card-info-panel.slot-0.in', { hasText: 'Thunder Jolt' }).waitFor({ timeout: 90000 });
  await page.locator('.bt-message', { hasText: 'Drag to turn it around' }).waitFor({ timeout: 90000 });
  // The stage fills the window: the app's menu is hidden, and the moves are on screen without scrolling.
  assert.ok(await page.locator('.topbar').isHidden(), 'the menu bar is hidden during a battle');
  const inView = (sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
  assert.ok(await inView('.move-btn'), 'the moves are in view');
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0, 'nothing to scroll');
  await page.locator('.move-btn', { hasText: 'Thunder Jolt' }).click();
  await page.locator('.bt-message', { hasText: /It would deal (30|60) damage/ }).waitFor({ timeout: 90000 });

  step('PokéBattles: two cards battle the computer until one faints');
  await page.getByRole('button', { name: '← Back' }).click();
  await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
  assert.ok(await page.locator('.topbar').isVisible(), 'the menu bar is back after leaving');
  await page.locator('.bt-tile', { hasText: 'Voltorb' }).first().click();
  await page.locator('.bt-tile', { hasText: 'Linoone' }).click();
  await page.locator('.bt-slot .bt-ok').nth(1).waitFor();
  // The arena and the weather are picked before the battle (and remembered): a stadium, in the rain.
  await page.getByLabel('Arena').selectOption({ label: 'The Reef' });
  assert.ok(await page.getByLabel('Weather').isDisabled(), 'no weather under the sea');
  await page.getByLabel('Arena').selectOption({ label: 'League Stadium' });
  await page.getByLabel('Weather').selectOption({ label: 'Rain' });
  await page.locator('.bt-place-about', { hasText: 'A stone coliseum' }).waitFor();
  await page.locator('.bt-place-about', { hasText: 'Rain: Water attacks deal 50% more damage' }).waitFor();
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('pokedex.battleArena'))), { environment: 'league', custom: null, weather: 'rain', style: 'turns', difficulty: 'normal' });
  await page.getByRole('button', { name: '⚔ Battle!' }).click();
  await page.locator('.card-info-panel.slot-0.in').waitFor({ timeout: 90000 });
  await page.getByRole('button', { name: 'Skip intro ⏭' }).click();
  await page.locator('.bt-message', { hasText: 'Rain over the League Stadium' }).waitFor({ timeout: 90000 });
  await page.locator('.hp-plate.side-0').waitFor({ timeout: 90000 });
  // A move's full card text opens from its ⓘ, above the message box, and closes again.
  await page.locator('.move-grid .move-btn').first().waitFor({ timeout: 90000 });
  if (await page.locator('.move-info').count()) {
    await page.locator('.move-info').first().click();
    await page.locator('.bt-detail:not([hidden])').waitFor();
    await page.locator('.bt-detail button').click();
    await page.locator('.bt-detail').waitFor({ state: 'hidden' });
  }
  for (let i = 0; i < 40 && !(await page.locator('.bt-result').count()); i++) {
    await page.waitForFunction(() => document.querySelector('.bt-result') || document.querySelector('.move-grid .move-btn:not(:disabled)'), null, { timeout: 90000 });
    const move = page.locator('.move-grid .move-btn:not(:disabled)').first();
    if (await page.locator('.bt-result').count()) break;
    await move.click();
  }
  await page.locator('.bt-result h3', { hasText: /wins|draw/ }).waitFor();
  assert.ok(await page.locator('.hp-text', { hasText: /^0\// }).count() >= 1, 'one side ends at 0 HP');
  // Then it asks: the same battle again, or a different opponent (keeping your Pokémon)?
  await page.locator('.bt-next', { hasText: 'Battle Linoone again, or choose a different opponent for Voltorb?' }).waitFor();
  assert.ok(await page.getByRole('button', { name: '↻ Same battle again' }).isVisible());
  await page.getByRole('button', { name: '⇄ Different opponent' }).click();
  await page.locator('.bt-slot.empty.wanted', { hasText: 'Pick a new opponent for Voltorb' }).waitFor();
  assert.equal(await page.locator('.bt-slot strong').first().textContent(), 'Voltorb', 'your Pokémon stays chosen');
  assert.equal(await page.locator('.bt-tile.picked').count(), 1);

  step('PokéBattles: two players take turns choosing moves; a card without a 3D model fights as its card');
  await page.locator('.bt-tile', { hasText: 'Voltorb' }).first().click(); // let go of the kept Pokémon
  await page.locator('.bt-tile', { hasText: 'Linoone' }).click();
  await page.locator('.bt-tile', { hasText: 'ビリリダマ' }).click();
  await page.getByRole('button', { name: 'Two players' }).click();
  // A form whose model isn't downloaded yet, with the model host down: the card itself fights.
  await page.getByLabel('3D form for ビリリダマ').selectOption('hisuian');
  mock.state.modelsDown = true;
  await page.getByRole('button', { name: '⚔ Battle!' }).click();
  await page.getByRole('button', { name: 'Skip intro ⏭' }).click();
  await page.waitForFunction(() => document.querySelector('.stage-frame')?.dataset.fighters === '3d,card', null, { timeout: 90000 });
  mock.state.modelsDown = false;
  // The browser logs the failed model download (503); that's the case being tested.
  errors.splice(0, errors.length, ...errors.filter((e) => !/status of 50[23]/.test(e)));
  const whose = page.locator('.bt-whose', { hasText: /^Player \d: choose/ });
  await whose.waitFor({ timeout: 90000 });
  const first = await whose.textContent();
  await page.locator('.move-grid .move-btn:not(:disabled)').first().click();
  await page.waitForFunction((t) => { const el = document.querySelector('.bt-whose'); return el && /^Player \d: choose/.test(el.textContent) && el.textContent !== t; }, first, { timeout: 90000 });
  assert.notEqual(first.slice(0, 8), (await page.locator('.bt-whose').textContent()).slice(0, 8), 'the other player’s turn');
  await page.getByRole('button', { name: '← Back' }).click();

  step('PokéBattles real-time: move, dodge and attack against the computer until one side wins');
  await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
  await page.locator('.bt-tile', { hasText: 'Voltorb' }).first().click();
  await page.locator('.bt-tile', { hasText: 'Linoone' }).click();
  await page.locator('.bt-slot .bt-ok').nth(1).waitFor();
  await page.getByRole('button', { name: 'Real-time' }).click();
  await page.getByLabel('Difficulty').selectOption({ label: 'Easy' });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pokedex.battleArena')).style), 'realtime', 'the style is remembered');
  await page.getByRole('button', { name: '⚔ Battle!' }).click();
  await page.getByRole('button', { name: 'Skip intro ⏭' }).click();
  await page.locator('.rt-move', { hasText: 'Lightning Ball' }).waitFor({ timeout: 90000 });
  assert.match(await page.locator('.rt-clock').textContent(), /^\d:\d\d$/);
  assert.match(await page.locator('.rt-dodges').getAttribute('title'), /jump when the pips brighten/);
  // Keep attacking (Q, E) and step aside now and then, until the battle ends.
  await page.keyboard.down('KeyA');
  for (let i = 0; i < 2400 && !(await page.locator('.bt-result').count()); i++) {
    await page.keyboard.press(i % 2 ? 'KeyQ' : 'KeyE');
    if (i % 25 === 0) await page.keyboard.press('ShiftLeft');
    if (i === 40) await shot('32-pokebattles-realtime');
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('KeyA');
  await page.locator('.bt-result h3', { hasText: /wins|draw/ }).waitFor({ timeout: 30000 });
  assert.ok(await page.getByRole('button', { name: '↻ Same battle again' }).isVisible());
  await page.getByRole('button', { name: 'Choose both again' }).click();
  await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
  await page.evaluate(() => localStorage.removeItem('pokedex.battleArena'));

  step('PokéBattles ✎ arena editor: make an arena, place a tree beside the field, save, battle in it');
  {
    // (A Standard frame takes seconds in CI's software renderer, and clicks wait for one.)
    page.setDefaultTimeout(180000);
    const ed = (fn, arg) => page.evaluate(fn, arg);
    await page.locator('.bt-new-arena').click();
    await page.getByLabel('Arena name').fill('Rock Garden');
    await page.getByLabel('Start from').selectOption({ label: 'League Stadium' });
    await page.getByRole('button', { name: 'Start building' }).click();
    await page.locator('.arena-forge[data-ready="true"]').waitFor({ timeout: 180000 });
    assert.ok(await page.locator('.topbar').isHidden(), 'the arena fills the window');
    const panel = page.getByRole('complementary', { name: 'Arena editor' });
    await panel.waitFor();
    const hook = 'document.querySelector(".arena-forge").arenaEditor';
    // The battle line and the camera's view are kept clear; beside the field is fine.
    assert.match(await ed((h) => eval(h).forge.problem('Pine_1', 0, 0), hook), /battle line/);
    assert.match(await ed((h) => eval(h).forge.problem('Pine_1', -7, 10), hook), /camera/);
    assert.match(await ed((h) => eval(h).forge.problem('Pine_1', 25, 0), hook), /Outside the arena/);
    assert.equal(await ed((h) => eval(h).forge.problem('Pine_1', 4, 4), hook), null);
    await ed((h) => eval(h).forge.lookFrom(12, 12, 9, 3, 3), hook);
    await page.waitForTimeout(600);
    await page.waitForFunction((h) => eval(h).forge.thumbsLeft === 0, hook, { timeout: 300000 });
    await page.locator('.forge-piece[data-model="Pine_1"]').click();
    const screen = (x, z) => ed(([h, a, b]) => eval(h).forge.screenOf(a, b), [hook, x, z]);
    // A click on the battle line places nothing; beside the field it does.
    let at = await screen(0, 0);
    await page.mouse.move(at.x, at.y);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(400);
    assert.equal(await ed((h) => eval(h).forge.doc.added.length, hook), 0, 'nothing on the battle line');
    at = await screen(4, 4);
    await page.mouse.move(at.x, at.y);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction((h) => eval(h).forge.doc.added.length === 1, hook, { timeout: 10000 });
    const beside = await screen(5.5, 2.5);
    await page.mouse.move(beside.x, beside.y); // (the next one's preview)
    await page.waitForTimeout(600);
    await shot('48-arena-editor');
    await panel.getByRole('button', { name: 'Save' }).click();
    await page.locator('.toast', { hasText: 'Arena saved' }).waitFor();
    const saved = await ed(() => fetch('/api/maps/arenas/rock-garden').then((r) => r.json()));
    assert.equal(saved.arena.base, 'league');
    assert.equal(saved.arena.added.length, 1);
    assert.equal(await ed((h) => eval(h).id, hook), 'rock-garden');
    await panel.getByRole('button', { name: '✕ Done' }).click();
    await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
    page.setDefaultTimeout(30000);

    // It's listed under "Your arenas"; a real-time battle there has the pine as an obstacle.
    await page.locator('.bt-tile', { hasText: 'Voltorb' }).first().click();
    await page.locator('.bt-tile', { hasText: 'Linoone' }).click();
    await page.locator('.bt-slot .bt-ok').nth(1).waitFor();
    await page.getByRole('button', { name: 'Real-time' }).click();
    await page.getByLabel('Arena').selectOption({ label: 'Rock Garden' });
    await page.locator('.bt-place-about', { hasText: 'Rock Garden: League Stadium with 1 piece' }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pokedex.battleArena')).custom), 'rock-garden');
    await page.getByRole('button', { name: '⚔ Battle!' }).click();
    await page.getByRole('button', { name: 'Skip intro ⏭' }).click();
    await page.locator('.rt-move').first().waitFor({ timeout: 90000 });
    assert.equal(await page.locator('.stage-frame').getAttribute('data-obstacles'), '1', 'the pine is in the way');
    await page.getByRole('button', { name: '← Back' }).click();
    await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
    await page.evaluate(() => localStorage.removeItem('pokedex.battleArena'));
  }

  step('Sanctuary: walk your trainer among your Pokémon; follow, pet, card, and off to a battle');
  // The camera follows the mouse once you press a key (⚙ → Mouse); the clicks below need the cursor, so
  // drag-to-look until the settings check further down tries mouse look itself.
  await page.evaluate(() => localStorage.setItem('pokedex.gameSettings', JSON.stringify({ mouse: { look: 'drag' } })));
  await page.getByRole('link', { name: 'Sanctuary' }).click();
  await page.locator('.sanc canvas').waitFor({ timeout: 90000 }).catch(async (err) => {
    // Say why: the page's own message and the browser's errors.
    throw new Error(`The Sanctuary's 3D view didn't open. Page: ${(await page.locator('#view').innerText()).slice(0, 400)} Errors: ${errors.join(' | ')}`, { cause: err });
  });
  await page.locator('.sanc-title', { hasText: /Sanctuary · \d+ Pokémon/ }).waitFor();
  assert.ok(await page.locator('.topbar').isHidden(), 'the menu bar is hidden in the Sanctuary');
  const sanc = (fn) => page.evaluate(fn);
  await page.waitForFunction(() => document.querySelector('.sanc')?.sanctuary?.creatures.length > 0, null, { timeout: 90000 });
  assert.equal(await sanc(() => document.querySelector('.sanc').sanctuary.plan.filter((p) => p.ledge).length), 1, 'the explorable habitat includes a mantle ledge');
  const z0 = await sanc(() => document.querySelector('.sanc').sanctuary.player.z);
  await page.keyboard.down('KeyW');
  await page.waitForFunction((z) => Math.abs(document.querySelector('.sanc').sanctuary.player.z - z) > 1, z0, { timeout: 60000 });
  await page.keyboard.up('KeyW');
  // The trainer is chosen in a small dialog, and remembered.
  await page.getByRole('button', { name: '👤 Trainer' }).click();
  await page.getByRole('button', { name: 'Ace Explorer' }).click();
  // Your own trainer model (.glb): added in the chooser, listed with its credit, then removed again.
  {
    const json = JSON.stringify({ asset: { version: '2.0', extras: { title: 'Test Hiker', author: 'e2e', license: 'CC0' } }, scenes: [{ nodes: [] }], scene: 0 }).padEnd(120, ' ');
    const glbBytes = Buffer.alloc(20 + json.length);
    glbBytes.write('glTF', 0, 'ascii'); glbBytes.writeUInt32LE(2, 4); glbBytes.writeUInt32LE(glbBytes.length, 8);
    glbBytes.writeUInt32LE(json.length, 12); glbBytes.write('JSON', 16, 'ascii'); glbBytes.write(json, 20);
    await page.getByLabel('Trainer model file').setInputFiles({ name: 'hiker.glb', mimeType: 'model/gltf-binary', buffer: glbBytes });
    await page.locator('.trainer-model', { hasText: 'Test Hiker' }).waitFor();
    assert.match(await page.locator('.trainer-model', { hasText: 'Test Hiker' }).innerText(), /e2e/, 'its credit is shown');
    await page.getByRole('button', { name: 'Remove Test Hiker' }).click();
    await page.locator('.trainer-model', { hasText: 'Test Hiker' }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Ace Explorer' }).click();
  }
  await page.getByRole('button', { name: 'Done' }).click();
  assert.equal(await sanc(() => localStorage.getItem('pokedex.trainer')), 'ace');
  // ⚙ Settings: rebind a key, turn on the FPS · CPU · GPU readout, try mouse look, and back.
  {
    const saved = () => sanc(() => JSON.parse(localStorage.getItem('pokedex.gameSettings')));
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).waitFor();
    await page.getByRole('button', { name: 'Sound on/off: main key' }).click();
    await page.keyboard.press('KeyN');
    assert.deepEqual((await saved()).bindings.mute, ['KeyN'], 'the new key is saved');
    await page.getByRole('button', { name: 'Reset keys' }).click();
    assert.deepEqual((await saved()).bindings.mute, ['KeyM']);
    await page.getByRole('tab', { name: 'Performance' }).click();
    await page.getByLabel('Frames a second').check();
    await page.getByLabel('CPU time per frame').check();
    await page.getByLabel('GPU time per frame').check();
    await page.locator('.frame-meter', { hasText: /fps[\s\S]*CPU[\s\S]*GPU/ }).waitFor({ timeout: 10000 });
    await shot('36a-sanctuary-settings');
    await page.getByRole('tab', { name: 'Mouse' }).click();
    await page.getByLabel('Looking around').selectOption('lock');
    await page.getByRole('button', { name: 'Done' }).click();
    assert.equal((await saved()).mouse.look, 'lock');
    await page.keyboard.press('KeyW'); // the first key takes the mouse (where the browser allows it)
    await page.waitForFunction(() => document.pointerLockElement?.classList.contains('sanc-canvas'), null, { timeout: 3000 }).catch(() => {});
    await sanc(() => document.exitPointerLock?.());
    await page.keyboard.press('KeyP');
    await page.getByRole('dialog', { name: 'Settings' }).waitFor();
    await page.getByRole('tab', { name: 'Mouse' }).click();
    await page.getByLabel('Looking around').selectOption('drag');
    await page.getByRole('tab', { name: 'Performance' }).click();
    for (const name of ['Frames a second', 'CPU time per frame', 'GPU time per frame']) await page.getByLabel(name).uncheck();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden' });
    assert.ok(await page.locator('.frame-meter').isHidden(), 'the readout is off again');
  }
  // High graphics: occlusion, bloom and mirror water draw without WebGL errors; then back again.
  const level = await page.getByLabel('Graphics quality').inputValue();
  await page.getByLabel('Graphics quality').selectOption('high');
  assert.equal(await sanc(() => document.querySelector('.sanc').sanctuary.effects.on), true, 'the High passes are on');
  await page.waitForTimeout(3000);
  assert.deepEqual(errors, [], 'no WebGL errors on High');
  // (In CI's software renderer a High frame of the forested Sanctuary takes seconds, and the select only
  // responds between frames: give it time. A real GPU draws it many times a second.)
  await page.getByLabel('Graphics quality').selectOption(level, { timeout: 120000 });
  if (SHOTS) { // (screenshots only) a look at each habitat
    for (const [name, x, z] of [['woods', -34, -8], ['rocks', 30, 24], ['shore', 18, -4], ['ruins', -13, -22], ['dusk', -32, 26], ['ridge', -4, -44], ['plain', 2, 34]]) {
      await sanc(`(() => { const p = document.querySelector('.sanc').sanctuary.player; p.x = ${x} - Math.sign(${x} || 1) * 7; p.z = ${z} - Math.sign(${z} || 1) * 7; })()`);
      await page.waitForTimeout(2500);
      await shot(`37-sanctuary-${name}`);
    }
  }
  // The ski lift: E at the base station rides a chair up the mountain; Space jumps off into the
  // paraglider, which flies down and lands.
  await sanc(() => { const s = document.querySelector('.sanc').sanctuary; const st = s.lift.stops.up; Object.assign(s.player, { x: st.x - 1.2, z: st.z, vx: 0, vz: 0 }); });
  await page.locator('.sanc-prompt', { hasText: 'Ride the ski lift up' }).waitFor({ timeout: 60000 });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.player.mode === 'lift', null, { timeout: 30000 });
  await sanc(() => { const r = document.querySelector('.sanc').sanctuary.lift.ride; r.s = r.ps = 100; }); // (fast-forward up the line)
  await page.locator('.sanc-prompt', { hasText: 'Jump off and paraglide' }).waitFor({ timeout: 60000 });
  await page.keyboard.down('Space');
  await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.player.mode === 'paraglide', null, { timeout: 60000 });
  await page.keyboard.up('Space');
  assert.equal(await sanc(() => document.querySelector('.sanc').sanctuary.lift.ride), null, 'off the chair');
  await sanc(() => { const s = document.querySelector('.sanc').sanctuary; s.player.y -= 3; }); // (most of the way down)
  await page.waitForFunction(() => ['walk', 'swim'].includes(document.querySelector('.sanc').sanctuary.player.mode), null, { timeout: 120000 });
  // G: a sky drop. High over the land in freefall; Space opens the paraglider.
  await page.keyboard.press('KeyG');
  await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.player.mode === 'skydive', null, { timeout: 30000 });
  assert.ok(await sanc(() => document.querySelector('.sanc').sanctuary.player.y > 200), 'high in the sky');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.player.mode === 'paraglide', null, { timeout: 60000 });
  await page.keyboard.up('Space');
  await sanc(() => { const p = document.querySelector('.sanc').sanctuary.player; p.y = 3; }); // (most of the way down)
  await page.waitForFunction(() => ['walk', 'swim'].includes(document.querySelector('.sanc').sanctuary.player.mode), null, { timeout: 120000 });
  // Keys 1–8 travel to a habitat (2: the woods).
  await page.keyboard.press('Digit2');
  await page.locator('.sanc-toast', { hasText: 'Woods' }).waitFor();
  assert.ok(await sanc(() => { const p = document.querySelector('.sanc').sanctuary.player; return Math.hypot(p.x + 34, p.z + 8) < 16; }), 'now at the woods');
  // Walk up to a Pokémon (placed beside it here): E opens the wheel.
  const who = await sanc(() => {
    const { player, creatures } = document.querySelector('.sanc').sanctuary;
    const c = creatures.find((x) => x.card.name === 'Voltorb') ?? creatures[0];
    // (Another card of the same Pokémon lives in the same habitat: step it aside, so E meets this one.)
    for (const o of creatures) if (o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 6) { o.x = c.x - 12; o.z = c.z + 12; }
    player.x = c.x + 1.2; player.z = c.z; player.vx = 0; player.vz = 0;
    return c.card.name;
  });
  await page.locator('.sanc-prompt', { hasText: who }).waitFor({ timeout: 60000 });
  // Each habitat has its own scenery and a sign.
  assert.ok((await sanc(() => document.querySelector('.sanc').sanctuary.plan.filter((p) => p.kind === 'sign').length)) >= 6, 'a sign at each habitat');
  assert.ok(await page.locator('.stamina-ring').isHidden(), 'no stamina ring while it is full');
  await shot('36-sanctuary');
  // F8: the speed check flies its route and hands over a report (fast-forwarded to its last second).
  await page.keyboard.press('F8');
  await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.check?.at, null, { timeout: 30000 });
  assert.ok(await page.locator('.sanc-top').isHidden(), 'nothing over the picture while it runs');
  const [report] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), sanc(() => { document.querySelector('.sanc').sanctuary.check.t = 58; })]);
  const reportText = fs.readFileSync(await report.path(), 'utf8');
  assert.match(reportText, /Once round the plaza<\/td><td>[1-9]/, 'the flight was timed');
  assert.match(reportText, /<img src="data:image\/jpeg/, 'with a picture');
  assert.equal(await sanc(() => document.querySelector('.sanc').sanctuary.check), null, 'and the game goes on');
  await page.keyboard.press('KeyE');
  await page.locator('.radial-menu .radial-center', { hasText: who }).waitFor();
  await page.getByRole('menuitem', { name: 'Follow' }).click();
  assert.equal(await sanc(() => document.querySelector('.sanc').sanctuary.creatures.filter((c) => c.state === 'follow').length), 1, 'it follows');
  await page.locator('.sanc-prompt').click();
  await page.getByRole('menuitem', { name: 'Stay' }).waitFor();
  await page.getByRole('menuitem', { name: 'Pet' }).click();
  await page.locator('.sanc-heart').first().waitFor();
  await page.keyboard.press('KeyE');
  await page.getByRole('menuitem', { name: 'Card' }).click();
  await page.locator('.sanc-card h3', { hasText: who }).waitFor();
  await page.locator('.sanc-card').getByRole('button', { name: 'Close' }).click();
  // A gamepad works too: X meets the Pokémon, the D-pad (down) shows its card, B closes it.
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    window.__pad = { axes: [0, 0, 0, 0], buttons, connected: true, mapping: 'standard', index: 0 };
    navigator.getGamepads = () => [window.__pad];
  });
  const tap = async (i) => {
    await page.evaluate((b) => { window.__pad.buttons[b] = { pressed: true, value: 1 }; }, i);
    await page.waitForTimeout(250);
    await page.evaluate((b) => { window.__pad.buttons[b] = { pressed: false, value: 0 }; }, i);
    await page.waitForTimeout(150);
  };
  await tap(2);
  await page.locator('.radial-menu .radial-center', { hasText: who }).waitFor();
  await tap(13);
  await page.locator('.sanc-card h3', { hasText: who }).waitFor();
  await page.evaluate(() => { delete navigator.getGamepads; });
  await page.getByRole('button', { name: 'Close' }).click();

  step('Sanctuary ✎ Edit map: place a pine, move it, undo and redo, remove a rock, save');
  let removedRock = null;
  let savedHill = null;
  let savedLake = null;
  {
    // (In CI's software renderer a Standard frame of the Sanctuary takes seconds, and clicks wait for one:
    // give every action in this step more time. A real GPU draws it many times a second.)
    page.setDefaultTimeout(180000);
    const forge = (fn, arg) => page.evaluate(fn, arg);
    // (The editor needs the nature shown: Standard at least. The level goes back at the end of the step,
    // or every later step would draw Standard frames in CI's software renderer.)
    const levelBefore = await page.getByLabel('Graphics quality').inputValue();
    if (levelBefore === 'basic') await page.getByLabel('Graphics quality').selectOption('standard', { timeout: 120000 });
    await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.natureShown, null, { timeout: 120000 });
    await page.getByRole('button', { name: '✎ Edit map' }).click();
    const panel = page.getByRole('complementary', { name: 'Map editor' });
    await panel.waitFor();
    assert.ok(await page.locator('.sanc-help').isHidden(), 'the walking help makes way for the editor');
    // A clear spot in the meadow (no trunk near, not steep, not in the lake), seen from above.
    const spot = await forge(() => {
      const s = document.querySelector('.sanc').sanctuary;
      const trees = s.naturePlan.trees;
      for (let r = 34; r < 140; r += 5) {
        for (let a = 0; a < Math.PI * 2; a += 0.4) {
          const x = Math.round(Math.cos(a) * r);
          const z = Math.round(Math.sin(a) * r);
          if (!s.forge.problem('Pine_1', x, z) && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < 9)) return { x, z };
        }
      }
      return null;
    });
    assert.ok(spot, 'a clear spot');
    const view = async (x, z, height, tx, tz) => {
      await forge(([a, b, c, d, e]) => document.querySelector('.sanc').sanctuary.forge.lookFrom(a, b, c, d, e), [x, z, height, tx, tz]);
      await page.waitForTimeout(600); // (a frame or two)
    };
    const screen = (x, z, up = 0) => forge(([a, b, c]) => document.querySelector('.sanc').sanctuary.forge.screenOf(a, b, c), [x, z, up]);
    await view(spot.x + 5, spot.z + 5, 11, spot.x, spot.z);
    await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.forge.thumbsLeft === 0, null, { timeout: 300000 });
    // The pictures are really drawn, and the stamina ring isn't left standing in the middle.
    const empty = await page.locator('.forge-piece canvas').evaluateAll((all) => all.filter((c) => !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean)).length);
    assert.equal(empty, 0, 'every piece has its picture');
    assert.equal(await page.locator('.stamina-ring').evaluate((ring) => { ring.removeAttribute('hidden'); return getComputedStyle(ring).display; }), 'none');
    await page.locator('.forge-piece[data-model="Pine_1"]').click();
    let at = await screen(spot.x, spot.z);
    await page.mouse.move(at.x, at.y);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.forge.doc.added.length === 1, null, { timeout: 10000 });
    const placed = await forge(() => document.querySelector('.sanc').sanctuary.forge.doc.added[0]);
    assert.equal(placed.model, 'Pine_1');
    assert.ok(Math.hypot(placed.x - spot.x, placed.z - spot.z) < 0.6, `placed where clicked: ${placed.x}, ${placed.z}`);
    await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.naturePlan.trees.some((t) => t.id === 'a1'), null, { timeout: 10000 });
    const beside = await screen(spot.x + 2.5, spot.z - 1.5);
    await page.mouse.move(beside.x, beside.y); // (the preview of the next one, beside it)
    await page.waitForTimeout(600);
    await shot('47-map-editor');
    // Select it (Esc stops placing; a click picks it), move it, then undo and redo the move.
    await page.keyboard.press('Escape');
    at = await screen(spot.x, spot.z, 1.5);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.forge.selected?.id === 'a1', null, { timeout: 10000 });
    await panel.getByText('Selected: Pine 1').waitFor();
    await page.waitForTimeout(400);
    await shot('47-map-editor-select');
    await forge(() => document.querySelector('.sanc').sanctuary.forge.moveSelected(3, 0));
    const x = () => forge(() => document.querySelector('.sanc').sanctuary.forge.doc.added[0].x);
    assert.ok(Math.abs((await x()) - placed.x - 3) < 0.01, 'moved 3 m');
    await page.keyboard.press('Control+KeyZ');
    assert.ok(Math.abs((await x()) - placed.x) < 0.01, 'undone');
    await page.keyboard.press('Control+KeyY');
    assert.ok(Math.abs((await x()) - placed.x - 3) < 0.01, 'redone');
    // Remove one of the generated rocks: picked from straight above, then Delete.
    const rock = await forge(() => {
      const s = document.querySelector('.sanc').sanctuary;
      const { trees, rocks } = s.naturePlan;
      return rocks.filter((r) => !trees.some((t) => Math.hypot(t.x - r.x, t.z - r.z) < 6)).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    });
    await view(rock.x + 0.4, rock.z + 0.4, 9, rock.x, rock.z);
    at = await screen(rock.x, rock.z, 0.3);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction((m) => document.querySelector('.sanc').sanctuary.forge.selected?.model === m, rock.model, { timeout: 10000 });
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => document.querySelector('.sanc').sanctuary.forge.doc.removed.length === 1, null, { timeout: 10000 });
    // The ground: refused where things are built on it, raised out in the meadow (nature and walking follow),
    // and undone and redone as one change.
    const hill = await forge(() => {
      const s = document.querySelector('.sanc').sanctuary;
      const f = s.forge;
      const near = (x, z) => s.naturePlan.trees.find((t) => !t.id && Math.hypot(t.x - x, t.z - z) < 5);
      const x = 110;
      const z = 60;
      const tree = near(x, z) ?? s.naturePlan.trees.filter((t) => !t.id && f.free(t.x, t.z)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      const at = { x: tree.x, z: tree.z };
      const read = () => ({ ground: f.heightAt(at.x, at.z), tree: tree.y });
      const before = read();
      return { ...at, before, onLake: f.stroke('raise', 27, -21), done: f.stroke('raise', at.x, at.z, { radius: 14, seconds: 1.2 }), after: read() };
    });
    assert.equal(hill.onLake, false, 'the lake keeps its ground');
    assert.ok(hill.done && hill.after.ground > hill.before.ground + 3, `raised: ${hill.before.ground} → ${hill.after.ground}`);
    // (The trees are drawn again on the next frame.)
    await page.waitForFunction((t) => {
      const drawn = document.querySelector('.sanc').sanctuary.naturePlan.trees.find((o) => o.x === t.x && o.z === t.z);
      return drawn && Math.abs((drawn.y - t.before.tree) - (t.after.ground - t.before.ground)) < 1e-6;
    }, hill, { timeout: 60000 }); // the tree rides up with it
    const height = () => forge(([x, z]) => document.querySelector('.sanc').sanctuary.forge.heightAt(x, z), [hill.x, hill.z]);
    await page.keyboard.press('Control+KeyZ');
    assert.ok(Math.abs((await height()) - hill.before.ground) < 1e-6, 'undone');
    await page.keyboard.press('Control+KeyY');
    assert.ok(Math.abs((await height()) - hill.after.ground) < 0.02, 'redone');
    // A dirt path: three clicks and Enter.
    await panel.getByRole('button', { name: '✏ Draw a path' }).click();
    await view(spot.x + 8, spot.z + 8, 16, spot.x, spot.z);
    const edge = await panel.boundingBox();
    for (const [dx, dz] of [[1, -1], [4, -2], [6, -5]]) { // (from the middle of the view to the right, clear of the panel)
      const q = await screen(spot.x + dx, spot.z + dz);
      assert.ok(q && q.x > edge.x + edge.width, 'the click is on the ground, not the panel');
      await page.mouse.click(q.x, q.y);
    }
    await page.waitForTimeout(600);
    await shot('49-map-editor-ground');
    await page.keyboard.press('Enter');
    await panel.getByText(/Path 1 · \d+ m/).waitFor();
    await page.keyboard.press('Escape');
    // Water: a pond placed with a click, and the lake moved; the pier and the shore's sign go with it.
    const wet = await forge((from) => {
      const f = document.querySelector('.sanc').sanctuary.forge;
      const fits = (id, r, near) => {
        for (let d = 0; d < 120; d += 6) for (let a = 0; a < 6.28; a += 0.5) {
          const [x, z] = [Math.round(near.x + Math.cos(a) * d), Math.round(near.z + Math.sin(a) * d)];
          if (!f.waterProblem(id, x, z, r)) return { x, z };
        }
        return null;
      };
      return { onPlaza: f.water('new', 0, 0, 8), pond: fits('new', 8, from) };
    }, spot);
    assert.match(wet.onPlaza ?? '', /plaza/, 'no water on the plaza');
    assert.ok(wet.pond, 'a place for a pond');
    await view(wet.pond.x - 6, wet.pond.z + 14, 22, wet.pond.x - 6, wet.pond.z);
    await page.keyboard.press('Escape');
    await panel.getByRole('button', { name: '💧 Add a pond' }).click();
    at = await screen(wet.pond.x, wet.pond.z);
    assert.ok(at.x > edge.x + edge.width, 'the pond is beside the panel');
    await page.mouse.move(at.x, at.y);
    await page.mouse.click(at.x, at.y);
    await panel.getByText('Pond 1 · 16 m').waitFor();
    const pond = await forge(() => {
      const f = document.querySelector('.sanc').sanctuary.forge;
      const [p] = f.doc.ponds;
      return { ...p, level: f.waterAt(p.x, p.z), ground: f.heightAt(p.x, p.z) };
    });
    assert.ok(Math.hypot(pond.x - wet.pond.x, pond.z - wet.pond.z) < 1 && pond.ground < pond.level - 1, `a pond ${pond.level - pond.ground} m deep`);
    await page.keyboard.press('Escape');
    const moved = await forge(([p]) => {
      const s = document.querySelector('.sanc').sanctuary;
      const f = s.forge;
      for (let d = 40; d < 130; d += 6) for (let a = 0; a < 6.28; a += 0.4) {
        const [x, z] = [Math.round(Math.cos(a) * d), Math.round(Math.sin(a) * d)];
        if (Math.hypot(x - 27, z + 21) < 40 || f.water('lake', x, z, 13)) continue;
        const pier = s.plan.find((o) => o.kind === 'pier');
        return { x, z, pond: p, lake: { ...f.lake }, old: f.waterAt(27, -21), pier: Math.hypot(pier.x - x, pier.z - z) };
      }
      return null;
    }, [pond]);
    assert.ok(moved && moved.lake.moved && moved.lake.shore === 13, 'the lake moved');
    assert.equal(moved.old, null, 'its old place is dry');
    assert.ok(Math.abs(moved.pier - 11.8) < 0.01, `the pier stands in the new lake: ${moved.pier}`);
    // A pond on the lake's old place: the lake can't be put back on top of it.
    assert.equal(await forge(() => document.querySelector('.sanc').sanctuary.forge.water('new', 27, -21, 6)), null);
    await page.keyboard.press('Escape');
    await panel.getByRole('button', { name: 'Put the lake back' }).click();
    // (Said for 1.6 s: with frames that take seconds, it can be hidden again before the test looks.)
    await page.locator('.sanc-toast', { hasText: 'A pond is where the lake was' }).waitFor({ state: 'attached' });
    await page.keyboard.press('Control+KeyZ');
    assert.deepEqual(await forge(() => { const { doc } = document.querySelector('.sanc').sanctuary.forge; return [doc.ponds.length, doc.lake.r]; }), [1, 13]);
    await view(moved.x * 0.6, moved.z * 0.6, 18, moved.x, moved.z);
    await page.waitForTimeout(3000); // (the grass there is worked out over a dozen frames)
    await shot('50-map-editor-water');
    // Save: everyone sees it from now on.
    await panel.getByRole('button', { name: 'Save' }).click();
    await page.locator('.sanc-toast', { hasText: 'Map saved' }).waitFor({ state: 'attached' });
    const saved = await forge(() => fetch('/api/maps/sanctuary').then((r) => r.json()));
    assert.equal(saved.map.version, 1);
    assert.equal(saved.map.added.length, 1);
    assert.equal(saved.map.removed.length, 1);
    assert.equal(saved.map.paths.length, 1);
    assert.equal(saved.map.ponds.length, 1);
    assert.equal(saved.map.lake.r, 13);
    savedLake = saved.map.lake;
    assert.equal(saved.map.paths[0].points.length, 3);
    assert.ok(Object.keys(saved.map.land).length >= 1, 'the raised ground is saved');
    assert.match(await panel.locator('.forge-status').innerText(), /6 changes .*saved/);
    savedHill = { x: hill.x, z: hill.z, y: hill.after.ground };
    await panel.getByRole('button', { name: '✕ Done' }).click();
    await panel.waitFor({ state: 'hidden' });
    removedRock = rock;
    if (levelBefore !== await page.getByLabel('Graphics quality').inputValue()) await page.getByLabel('Graphics quality').selectOption(levelBefore, { timeout: 120000 });
    page.setDefaultTimeout(30000);
  }

  // The Reef: dive down (the 🌊 Reef button), swim, and come back up.
  await page.getByRole('button', { name: '🌊 Reef' }).click();
  await page.locator('.sanc.reef canvas').waitFor({ timeout: 90000 }).catch(async (err) => {
    throw new Error(`The Reef didn't open. Page: ${(await page.locator('#view').innerText()).slice(0, 400)} Errors: ${errors.join(' | ')}`, { cause: err });
  });
  await page.locator('.sanc-title', { hasText: /The Reef · \d+ Water Pokémon/ }).waitFor();
  await page.waitForFunction(() => document.querySelector('.sanc.reef')?.reef, null, { timeout: 60000 });
  const y0 = await sanc(() => document.querySelector('.sanc.reef').reef.swimmer.y);
  await page.keyboard.down('KeyQ');
  await page.keyboard.down('KeyW');
  await page.waitForFunction((y) => document.querySelector('.sanc.reef').reef.swimmer.y < y - 1, y0, { timeout: 60000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyQ');
  await shot('38-sanctuary-reef');
  await page.getByRole('button', { name: '⬆ Surface' }).click();
  await page.locator('.sanc:not(.reef) canvas').waitFor({ timeout: 90000 });
  await page.waitForFunction(() => document.querySelector('.sanc')?.sanctuary?.player.mode === 'swim', null, { timeout: 60000 });
  // The map opened again with the saved edits: the pine is there, the rock gone.
  await page.waitForFunction((r) => {
    const p = document.querySelector('.sanc').sanctuary.naturePlan;
    return p.trees.some((t) => t.id === 'a1' && t.model === 'Pine_1') && !p.rocks.some((x) => x.model === r.model && Math.hypot(x.x - r.x, x.z - r.z) < 0.01);
  }, removedRock, { timeout: 60000 });
  // …and the hill, which the trainer walks on too.
  const hillNow = await page.evaluate(([x, z]) => document.querySelector('.sanc').sanctuary.forge.heightAt(x, z), [savedHill.x, savedHill.z]);
  assert.ok(Math.abs(hillNow - savedHill.y) < 0.02, `the hill is back: ${hillNow}`);
  // …and the lake where it was moved: that's where the dive came up, and the shore's Pokémon went with it.
  const inLake = await page.evaluate((l) => {
    const { player, creatures } = document.querySelector('.sanc').sanctuary;
    const swimmers = creatures.filter((c) => c.plan.mode === 'swim');
    return { player: Math.hypot(player.x - l.x, player.z - l.z), dry: swimmers.filter((c) => document.querySelector('.sanc').sanctuary.forge.waterAt(c.x, c.z) == null).length };
  }, savedLake);
  assert.ok(inLake.player < savedLake.r, `up in the moved lake, ${inLake.player} m from its middle`);
  assert.equal(inLake.dry, 0, 'every swimmer is in water');
  // The game API describes exactly the world drawn here, edits and all: another client builds the same place.
  const described = await page.evaluate(async () => {
    const { sanctuary } = document.querySelector('.sanc');
    const world = await (await fetch('/api/v1/game/world/sanctuary')).json();
    const heights = new Float32Array(await (await fetch(world.ground.heights.url)).arrayBuffer());
    const { size, points } = world.ground;
    const gap = size / (points - 1);
    const land = [Infinity, -Infinity]; // (how far feet stand above the ground described: the same everywhere)
    for (let j = 100; j <= 240; j += 3) for (let i = 100; i <= 240; i += 3) {
      const above = sanctuary.forge.heightAt(i * gap - size / 2, j * gap - size / 2) - heights[j * points + i];
      land[0] = Math.min(land[0], above);
      land[1] = Math.max(land[1], above);
    }
    const place = (p) => `${p.model} ${p.x.toFixed(3)} ${p.z.toFixed(3)} ${p.scale.toFixed(3)}`;
    const missing = {};
    for (const kind of ['trees', 'plants', 'rocks', 'stones']) {
      const [api, drawn] = [world.nature[kind], sanctuary.naturePlan[kind] ?? []].map((list) => new Set(list.map(place)));
      missing[kind] = [[...api].filter((p) => !drawn.has(p)).length, [...drawn].filter((p) => !api.has(p)).length, api.size];
    }
    return { land, missing, waters: world.waters.length, version: world.mapVersion, wet: world.waters.every((w) => Math.abs(sanctuary.forge.waterAt(w.x, w.z) - w.level) < 0.01) };
  });
  assert.ok(described.land.every((d) => Math.abs(d - 0.03) < 0.001), `the ground as drawn, 3 cm under the feet everywhere: ${described.land}`);
  for (const [kind, [extra, lost, count]] of Object.entries(described.missing)) assert.deepEqual([extra, lost], [0, 0], `the same ${kind} (${count})`);
  assert.deepEqual([described.waters, described.version, described.wet], [2, 1, true]);
  // Back in the lake: meet the Pokémon again and go to a battle with it.
  await sanc(() => {
    const { player, creatures } = document.querySelector('.sanc').sanctuary;
    const c = creatures.find((x) => x.card.name === 'Voltorb') ?? creatures[0];
    Object.assign(player, { x: c.x + 1.2, z: c.z, mode: 'walk', vx: 0, vz: 0 });
  });
  await page.locator('.sanc-prompt', { hasText: who }).waitFor({ timeout: 60000 });
  await page.keyboard.press('KeyE');
  await page.getByRole('menuitem', { name: 'Card' }).click();
  await page.locator('.sanc-card').getByRole('button', { name: '⚔ Battle' }).click();
  // Off to PokéBattles, with that Pokémon chosen already.
  await page.getByRole('heading', { name: 'PokéBattles' }).waitFor();
  await page.locator('.bt-slot strong', { hasText: who }).waitFor();
  assert.ok(await page.locator('.topbar').isVisible(), 'the menu bar is back');
  await page.locator('.bt-slot', { hasText: who }).getByRole('button', { name: `Remove ${who}` }).click();

  step('3D Pop-out: each Pokémon steps out of its card in 3D, drawn once; Trainers, My photos and Select stay plain');
  // (Cards without a diorama: the list of dioramas is emptied for this step; the next one has them.)
  await page.route('**/api/card-effects', (r) => r.fulfill({ json: { cards: {} } }));
  await page.goto(`${base}/#/`);
  await page.locator('.card-tile').nth(5).waitFor();
  await page.locator('.pfx-toggle').click();
  await page.locator('.card-grid.pfx-grid .card-tile.pfx-on').nth(5).waitFor();
  const popVoltorb = page.locator('.card-tile.pfx-on', { hasText: 'Voltorb' }).first();
  await popVoltorb.scrollIntoViewIfNeeded();
  await popVoltorb.locator('img.pfx-model.ready').waitFor({ timeout: 90000 }); // drawn with software WebGL here
  assert.equal(await page.locator('.card-tile.pfx-on', { hasText: 'Punk Helmet' }).locator('img.pfx-model').count(), 0, 'a Trainer has no Pokémon to pop out');
  const savedPicture = path.join(dataDir, 'popout', 'regular', '100.webp');
  for (let i = 0; i < 100 && !fs.existsSync(savedPicture); i++) await page.waitForTimeout(100);
  assert.ok(fs.existsSync(savedPicture), 'the picture is saved for every device');
  await shot('30-popout-gallery');
  let uploads = 0;
  // Voltorb's picture was saved above, so it isn't drawn again. (Other Pokémon may still have been drawing when the page reloaded.)
  const countUploads = (r) => { if (r.method() === 'PUT' && r.url().includes('/api/popout/pictures/regular/100')) uploads++; };
  page.on('request', countUploads);
  await page.reload();
  const again = page.locator('.card-tile.pfx-on', { hasText: 'Voltorb' }).first();
  await again.scrollIntoViewIfNeeded();
  await again.locator('img.pfx-model.ready').waitFor({ timeout: 90000 });
  page.off('request', countUploads);
  assert.equal(uploads, 0, 'drawn only once');
  await page.getByRole('group', { name: 'Card image' }).getByRole('button', { name: 'My photos' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 6 && !document.querySelector('.card-tile.pfx-on'));
  await page.getByRole('group', { name: 'Card image' }).getByRole('button', { name: 'Official' }).click();
  await page.locator('.card-tile.pfx-on').first().waitFor();
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.card-tile.pfx-on'));
  await page.getByRole('button', { name: 'Done selecting' }).click();
  await page.locator('.pfx-toggle').click();
  await page.waitForFunction(() => document.querySelectorAll('.card-tile').length === 6 && !document.querySelector('.card-tile.pfx-on, .pfx-grid'));
  await page.unroute('**/api/card-effects');

  step('dioramas: each new card gets one made on this device (free), shown in 3D Pop-out and on its page');
  await page.locator('.pfx-toggle').click();
  const dioramaTile = page.locator('.card-tile.pfx-on.pfx-scene-mode', { hasText: 'Voltorb' }).first();
  await dioramaTile.locator('img.pfx-scene[src*="/api/card-effects/images/"]').waitFor({ timeout: 180000 });
  const made = fs.readdirSync(path.join(dataDir, 'card-effects')).filter((f) => f.endsWith('.webp'));
  assert.ok(made.length >= 1, 'saved in the data folder');
  await shot('31-dioramas');
  await dioramaTile.click();
  await page.locator('dialog .diorama-section img.diorama-thumb').waitFor({ timeout: 30000 });
  await page.keyboard.press('Escape');
  await page.locator('.pfx-toggle').click();
  await page.waitForFunction(() => !document.querySelector('.pfx-grid'));

  step('restart the server: everything is still there');
  await srv.stop();
  srv = await startServer(dataDir, mock, srv.port);
  await page.goto(base);
  await page.locator('.card-tile').nth(5).waitFor();
  assert.equal(await page.locator('.card-tile').count(), 6, 'four from the first photos, one from Search, one Japanese (the second Voltorb is grouped)');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'still signed in, with the saved theme');

  step('sign out and back in');
  await page.locator('.account-button').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  await page.getByLabel('Username').fill('kevin');
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Wrong username or password.').waitFor();
  // The browser logs the expected 401 of a wrong password as a console error: not a bug.
  errors.splice(0, errors.length, ...errors.filter((e) => !/status of 401/.test(e)));
  await page.getByLabel('Password').fill('pikachu-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.card-tile').nth(5).waitFor();
  const broken = await page.$$eval('.card-tile img', (imgs) => imgs.filter((i) => i.complete && i.naturalWidth === 0).length);
  assert.equal(broken, 0, 'all card images load');

  step('camera scanning from Add cards opens the live scanner in quick-add mode');
  await page.goto(`${base}/#/add`);
  await page.getByRole('link', { name: '📷 Scan with the camera' }).click();
  await page.getByRole('heading', { name: 'Scan a deck' }).waitFor();
  assert.equal(await page.getByLabel('One card at a time (quick add)').isChecked(), true, 'quick add is on');
  await page.locator('.scan-camera.quick').waitFor({ timeout: 5000 }); // with the card guide
  await page.getByLabel('One card at a time (quick add)').uncheck(); // (and remembered: back to deck scanning)
  assert.equal(await page.evaluate(() => localStorage.getItem('pokedex.quickScan')), '0');

  step('scan by card number: a typed list becomes the cards with their official pictures, saved in one go');
  await page.getByLabel('Card numbers, one per line').fill('OBF 167 x2\nPAL 67\nMEW 999');
  await page.getByRole('button', { name: 'Find these cards' }).click();
  await page.locator('.scan-card', { hasText: 'Typed: OBF 167 x2' }).waitFor();
  await page.getByText('Added 3 cards to the list below. 1 line not found is left in the box').waitFor();
  assert.equal(await page.getByLabel('Card numbers, one per line').inputValue(), 'MEW 999', 'the line not found stays to fix');
  const typed = page.locator('.scan-card', { hasText: 'Typed:' });
  assert.equal(await typed.count(), 2);
  await page.waitForFunction(() => [...document.querySelectorAll('.scan-card img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  assert.equal(await typed.first().getByText('2 physical copies').count(), 1);
  // Set mode: the set's pictures are fetched once, to match photographed cards within it.
  await page.getByLabel('Set these cards are from').selectOption('sv02');
  await page.getByText(/Paldea Evolved: cards are matched within this set/).waitFor({ timeout: 30000 });
  await shot('21-scan-by-number');
  const ownedNow = () => page.evaluate(async () => (await (await fetch('/api/lookup?setCode=OBF&number=167')).json()).results[0].owned);
  const before = await ownedNow();
  await page.getByRole('button', { name: 'Save reviewed cards' }).click();
  // (Electrode is in the collection already from earlier steps: the app asks before adding more copies.)
  const asked = page.locator('dialog').getByRole('button', { name: 'Add copies' });
  await asked.or(page.getByText('Reviewed cards saved to your collection')).first().waitFor();
  if (await asked.isVisible()) await asked.click();
  await page.getByText('Reviewed cards saved to your collection').waitFor();
  assert.equal(await ownedNow(), before + 2, 'both copies saved');
  await page.getByLabel('Set these cards are from').selectOption('');
  await page.getByRole('button', { name: 'Clear session' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Clear session' }).click();
  await page.locator('.scan-card').first().waitFor({ state: 'detached' });

  step('connected programs: a key opens the game API for another program, until it is disconnected');
  await page.goto(`${base}/#/profile`);
  const devices = page.locator('.devices');
  await devices.getByText('None connected.').waitFor();
  await devices.getByLabel('Name of the program').fill('Unity on my PC');
  await devices.getByLabel('May edit the map and arenas').check();
  await devices.getByRole('button', { name: 'Make a key' }).click();
  const deviceKey = await devices.getByLabel('Key for Unity on my PC').inputValue();
  await devices.locator('tr', { hasText: 'Unity on my PC' }).getByText('Not yet').waitFor();
  await devices.locator('tr', { hasText: 'Unity on my PC' }).getByText('may edit the map').waitFor();
  const asProgram = (p) => fetch(base + p, { headers: { authorization: `Bearer ${deviceKey}` } });
  const roster = await (await asProgram('/api/v1/game/roster')).json();
  assert.ok(roster.cards.some((c) => c.name === 'Voltorb' && c.species?.heightM === 0.5), 'it reads this collection');
  assert.equal((await asProgram('/api/cards')).status, 401, 'and nothing else');
  await devices.locator('.device-key').evaluate((el) => { el.value = 'pdx_••••••••••••••••••••••••••••••••'; }); // (no keys in pictures)
  if (SHOTS) await devices.screenshot({ path: path.join(SHOTS, '52-connected-programs.png') });
  await devices.getByRole('button', { name: 'Disconnect' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Disconnect' }).click();
  await devices.getByText('None connected.').waitFor();
  assert.equal(await devices.locator('.device-key').count(), 0, 'the key is no longer shown');
  assert.equal((await asProgram('/api/v1/game/roster')).status, 401, 'its key stopped working');

  step('connecting a game: it asks, the same code shows in the browser, and its key is given once');
  const askToConnect = async (p, body) => (await fetch(`${base}/api/v1/game/connect${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const pairing = await askToConnect('', { name: 'The Unity game' });
  await page.goto(`${base}/#/connect/${pairing.code}`);
  await page.getByRole('heading', { name: 'Connect The Unity game?' }).waitFor();
  await page.getByText(pairing.code, { exact: true }).waitFor();
  assert.equal((await askToConnect('/answer', { secret: pairing.secret })).state, 'waiting');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByText('Go back to').waitFor();
  const given = await askToConnect('/answer', { secret: pairing.secret });
  assert.equal(given.state, 'ready');
  assert.equal((await fetch(`${base}/api/v1/game/roster`, { headers: { authorization: `Bearer ${given.key}` } })).status, 200);
  assert.equal((await askToConnect('/answer', { secret: pairing.secret })).state, 'gone', 'only once');

  step('scanner tests (owner): mark the cards in your own photo, save it for the benchmark, delete it');
  await page.goto(`${base}/#/profile`);
  await page.getByRole('link', { name: 'Open scanner tests' }).click();
  await page.getByRole('heading', { name: 'Scanner tests' }).waitFor();
  await page.getByText('No test photos yet.').waitFor();
  await page.locator('input[type=file]:not([capture])').setInputFiles(REF('three-cards.jpg'));
  await page.getByRole('button', { name: 'Use these 3 cards' }).click();
  await page.getByRole('heading', { name: 'Check each card' }).waitFor({ timeout: 120000 });
  const names = await page.locator('.scan-test-card').getByLabel('Name').evaluateAll((els) => els.map((e) => e.value));
  assert.deepEqual(names, ['Voltorb', 'Punk Helmet', 'Linoone'], 'pre-filled from the scanner’s reading');
  await page.getByRole('button', { name: 'Save to my scanner tests' }).click();
  await page.locator('.scan-test', { hasText: 'Voltorb, Punk Helmet, Linoone' }).waitFor();
  const labels = JSON.parse(fs.readFileSync(path.join(dataDir, 'scan-bench', 'labels.json'), 'utf8'));
  assert.equal(labels.photos[0].cards.length, 3, 'saved where bench:scan reads them');
  await shot('17-scanner-tests');
  await page.locator('.scan-test').getByRole('button', { name: 'Delete' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByText('No test photos yet.').waitFor();
  await page.goto(`${base}/#/`);
  await page.locator('.card-tile').first().waitFor();

  step('AI runtime: a model runs in the page and in a background worker (served locally, no CDN)');
  const ai = await page.evaluate(async (model) => {
    const { loadOrt } = await import('/js/ai/runtime.js');
    const { connect } = await import('/js/workers/rpc.js');
    const { ort, providers } = await loadOrt();
    const t = (v) => new ort.Tensor('float32', Float32Array.from(v), [3]);
    const session = await ort.InferenceSession.create(Uint8Array.from(model), { executionProviders: providers });
    const onPage = [...(await session.run({ a: t([1, 2, 3]), b: t([10, 20, 30]) })).c.data];
    const src = `import { serve } from '${location.origin}/js/workers/rpc.js';
      import { loadOrt } from '${location.origin}/js/ai/runtime.js';
      serve({ async add({ model }) {
        const { ort, providers } = await loadOrt();
        const s = await ort.InferenceSession.create(model, { executionProviders: providers });
        const t = (v) => new ort.Tensor('float32', Float32Array.from(v), [3]);
        return [...(await s.run({ a: t([1, 1, 1]), b: t([2, 2, 2]) })).c.data];
      } });`;
    const worker = connect(new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), { type: 'module' }));
    const inWorker = await worker.call('add', { model: Uint8Array.from(model) }, { timeout: 60000 });
    worker.close();
    return { onPage, inWorker };
  }, [...addModel(3)]);
  assert.deepEqual(ai, { onPage: [11, 22, 33], inWorker: [3, 3, 3] });

  step('the game’s own page: title, settings, battles, the Reef behind its loading screen, pause');
  const pokedexUrl = page.url();
  await page.goto(new URL('/game.html', pokedexUrl).href);
  await page.getByText(/\d+ different cards/).waitFor();
  await shot('51-game-title');
  await page.getByRole('button', { name: /^Settings/ }).click();
  await page.locator('.settings-modal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.settings-modal').waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: /^PokéBattles/ }).click();
  await page.locator('.bt-tile').first().waitFor();
  await page.getByRole('link', { name: '☰ Title' }).click();
  await page.getByRole('link', { name: /^The Reef/ }).click();
  await page.locator('#loading').waitFor();
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 120000 });
  await page.keyboard.press('Escape');
  await page.locator('#pause').waitFor();
  await page.getByRole('button', { name: 'Back to the title' }).click();
  await page.locator('.game-title').waitFor();
  await page.evaluate(() => { location.hash = '#/add'; });
  await page.getByText('That’s in your Pokédex').waitFor();
  await page.goto(pokedexUrl);

  step('mobile layout');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator('.card-tile').first().waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `no horizontal scroll on phones (overflow ${overflow}px)`);
  await shot('08-mobile');

  assert.deepEqual(errors, [], 'no browser errors');
  console.log('\nE2E passed');
} catch (err) {
  // FAIL_SHOT=path.png keeps a picture of the page at the moment a step failed.
  if (process.env.FAIL_SHOT) await page.screenshot({ path: process.env.FAIL_SHOT, fullPage: true }).catch(() => {});
  console.error('Browser errors so far:', errors);
  throw err;
} finally {
  await browser.close();
  await srv.stop();
  await mock.close();
  graderServer.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
