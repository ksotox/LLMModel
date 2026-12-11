import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { briefFromDetails, lookupCodes, MAX_LINES, parseCodeLine } from '../server/codeLookup.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

describe('reading a typed card list', () => {
  test('the printed code and number, in any of the ways people type them', () => {
    assert.deepEqual(parseCodeLine('PAL 66'), { line: 'PAL 66', qty: 1, variant: null, number: '66', setCode: 'PAL' });
    assert.equal(parseCodeLine('pal 066/193').setCode, 'PAL');
    assert.equal(parseCodeLine('pal 066/193').number, '066/193');
    assert.equal(parseCodeLine('066/193 PAL').setCode, 'PAL');
    assert.equal(parseCodeLine('PAL\t66').number, '66', 'a spreadsheet column');
    assert.equal(parseCodeLine('PAL,66').setCode, 'PAL');
  });

  test('copies and finishes ride along on the line', () => {
    const line = parseCodeLine('PAL 66 x3 rev');
    assert.equal(line.qty, 3);
    assert.equal(line.variant, 'reverse-holo');
    assert.equal(parseCodeLine('2x OBF 168 holo').qty, 2);
    assert.equal(parseCodeLine('2x OBF 168 holo').variant, 'holo');
    assert.equal(parseCodeLine('PAL 66 x999').qty, 60, 'at most 60 copies a line');
  });

  test('catalog ids, set names, set ids and Japanese codes', () => {
    assert.equal(parseCodeLine('sv02-066').id, 'sv02-066');
    assert.equal(parseCodeLine('SV02-066').id, 'sv02-066');
    assert.equal(parseCodeLine('ja:SV2a-100').id, 'ja:SV2a-100');
    assert.deepEqual([parseCodeLine('151 25/165').setCode, parseCodeLine('151 25/165').number], ['MEW', '25/165']);
    assert.deepEqual([parseCodeLine('MEW 151').setCode, parseCodeLine('MEW 151').number], ['MEW', '151']);
    assert.equal(parseCodeLine('Paldea Evolved 66').setCode, 'PAL');
    assert.deepEqual([parseCodeLine('sv02 66').setId, parseCodeLine('sv02 66').setCode], ['sv02', undefined]);
    assert.deepEqual([parseCodeLine('SV2a 100').setCode, parseCodeLine('SV2a 100').number], ['SV2a', '100']);
    assert.deepEqual([parseCodeLine('100 SV2a').setCode, parseCodeLine('100 SV2a').number], ['SV2a', '100']);
    assert.equal(parseCodeLine('SV-P 001').setCode, 'SV-P', 'a Japanese promo code is not a card id');
  });

  test('a name with the code; blank, comment and junk lines', () => {
    const line = parseCodeLine('Pikachu PAL 66');
    assert.equal(line.name, 'Pikachu');
    assert.equal(line.setCode, 'PAL');
    assert.equal(parseCodeLine('   '), null);
    assert.equal(parseCodeLine('# binder page 2'), null);
    assert.equal(parseCodeLine('x3').invalid, true);
  });

  test('stored details become a search result with a small picture', () => {
    const brief = briefFromDetails({ tcg_id: 'sv02-066', name: 'Voltorb', number: '066', set_code: 'PAL', official_image_url: 'https://x/sv02/066/high.png' });
    assert.equal(brief.tcgId, 'sv02-066');
    assert.equal(brief.thumb, 'https://x/sv02/066/low.webp');
    assert.equal(briefFromDetails(null), null);
  });
});

describe('looking the list up', () => {
  let mock;
  let catalog;
  before(async () => {
    mock = await startMockSources();
    catalog = mockCatalog(mock);
  });
  after(() => mock.close());

  test('each line becomes its card, in order, with the official picture', async () => {
    const results = await lookupCodes(catalog, ['PAL 66 x2 rev', '', 'sv03-168', 'OBF 167', 'SV2a 100', 'MEW 999', 'Voltorb', 'Pawmot PAL 66', 'x3']);
    assert.deepEqual(results.map((r) => r.status), ['exact', 'exact', 'exact', 'exact', 'not found', 'choose', 'choose', 'unreadable']);
    const [voltorb, linoone, zigzagoon, japanese] = results;
    assert.equal(voltorb.match.tcgId, 'sv02-066');
    assert.equal(voltorb.qty, 2);
    assert.equal(voltorb.variant, 'reverse-holo');
    assert.ok(voltorb.match.image, 'the official picture');
    assert.equal(linoone.match.tcgId, 'sv03-168');
    assert.equal(zigzagoon.match.tcgId, 'sv03-167');
    assert.equal(japanese.match.tcgId, 'ja:SV2a-100');
    assert.ok(results[6].candidates.length && !results[6].match, 'a name alone: the printings to choose from, none picked');
    assert.equal(results[7].match, null, 'a typed name that disagrees with the number is never picked for you');
  });

  test('the set total tells sets apart; a typed set id works too', async () => {
    const [byTotal, bySetId] = await lookupCodes(catalog, ['066/198', 'sv02 66']);
    assert.equal(byTotal.match?.tcgId, 'sv01-066');
    assert.equal(bySetId.match?.tcgId, 'sv02-066');
  });

  test(`at most ${MAX_LINES} lines are read`, async () => {
    const results = await lookupCodes({ search: async () => [], details: async () => null }, Array(MAX_LINES + 50).fill('PAL 66'));
    assert.equal(results.length, MAX_LINES);
  });

  test('an unreachable database says so on the line', async () => {
    const [line] = await lookupCodes({ search: async () => { throw new Error('down'); } }, ['PAL 66']);
    assert.equal(line.status, 'offline');
  });
});

test('POST /api/identify/codes', async () => {
  const mock = await startMockSources();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codes-api-'));
  const app = createApp({ dataDir: dir, catalog: mockCatalog(mock), requireLogin: false });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const post = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/identify/codes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const res = await post({ lines: ['PAL 66', 'OBF 168'] });
    assert.equal(res.status, 200);
    const { results } = await res.json();
    assert.deepEqual(results.map((r) => r.match?.tcgId), ['sv02-066', 'sv03-168']);
    assert.equal(results[0].match.owned, 0);
    assert.equal((await post({ lines: [] })).status, 400);
    assert.equal((await post({ lines: Array(MAX_LINES + 1).fill('PAL 66') })).status, 400);
  } finally {
    await new Promise((r) => server.close(r));
    app.locals.store.close();
    await mock.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
