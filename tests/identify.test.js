import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ambiguousNumber, findNumber, findSetCode, identifyCard, nameCandidates, nearNumber, nameSimilarity } from '../server/identify.js';
import { mockCatalog, startMockSources } from './helpers/mock-sources.js';

// These are the real OCR readings the in-browser reader produced for the reference photos.
const READINGS = {
  voltorbRow: {
    names: ['=Voltorb', '<“Voltorb', '“Voltorb'],
    lines: ['4 8 PAL 066/193', '8 PAL 066/193', '8 PA 066/193', 'PA', 'A PA'],
  },
  punkHelmet: {
    names: ['4 me FECES 7) =', '2K _ 2 2 eimmenniaiz) ay', '| Punk Helmet'],
    lines: ['LLY 092/094 NN', 'CLUE 092/094 NES', 'LL 092/094 EIR', 'LL', 'LEE'],
  },
  linoone: {
    names: ['&’Linoone : p.', '& Linoone . ps', 'CLinodna'],
    lines: ['E CISL 168/197 5', 'GIR 168/197', 'CC 168/197'],
  },
  voltorbCloseUp: {
    names: ['<~Voltorb :', '<~Voltorb |', '“"Voltorb'],
    lines: ['WE 06671930 BO', 'MEAPAL 06677930 BT', 'EPAL 0667193 0', 'OM', 'MGA PAL'],
  },
  // A second, worse reading of the same close-up: "06/ 1930" and "066/793" are both misreads.
  voltorbCloseUpNoisy: {
    names: ['<“Voltorb', '=~ Voltorb |', '“"Voltorb'],
    lines: ['WE P06/ 1930 B00', 'ME PAL 066/793 0 BT', 'CUD EK', 'MGAPAL G', 'RA'],
  },
  froakiePromo: {
    names: ['o ro: oakie CESAR 7', 'sEroakie C45'],
    lines: ['UIE 060 WE', 'UIE 60 ASE', 'I VILL 060 ATT', 'VIL A', 'UIE A'],
  },
  // The same promo read in the app: the leading zero and the first letters are lost.
  froakiePromoHard: {
    names: ['ahroakie CE)', 'ghroakic (SCR /', 'VD er A®)8, OE'],
    lines: ['UIE 60 AE', 'UE 60 WS', 'BR VIELE 0 ATT', 'IEE A', 'UL A'],
  },
};

describe('reading the set code and number', () => {
  test('finds the set code even when OCR merges or clips it', () => {
    assert.equal(findSetCode(READINGS.voltorbRow.lines), 'PAL');
    assert.equal(findSetCode(READINGS.voltorbCloseUp.lines), 'PAL', '"MEAPAL", "EPAL" and "MGA PAL"');
    assert.equal(findSetCode(['PFL EN 092/094']), 'PFL');
    assert.equal(findSetCode(['0BF 168/197']), 'OBF', 'zero read instead of O');
    assert.equal(findSetCode(READINGS.linoone.lines), null, 'no guessing from noise');
  });

  test('finds the number and set total', () => {
    assert.deepEqual(findNumber(READINGS.voltorbRow.lines, 'PAL'), { number: '066', total: '193', fromCodes: false });
    assert.deepEqual(findNumber(READINGS.punkHelmet.lines, null), { number: '092', total: '094', fromCodes: false });
    assert.deepEqual(findNumber(READINGS.linoone.lines, null), { number: '168', total: '197', fromCodes: false });
  });

  test('recovers a slash misread as 7', () => {
    assert.deepEqual(findNumber(READINGS.voltorbCloseUp.lines, 'PAL'), { number: '066', total: '193', fromCodes: false });
  });

  test('prefers a full number and snaps a misread total to the set’s real one', () => {
    assert.deepEqual(findNumber(READINGS.voltorbCloseUpNoisy.lines, 'PAL'), { number: '066', total: '193', fromCodes: false });
  });

  test('promos have a number but no total', () => {
    assert.deepEqual(findNumber(READINGS.froakiePromo.lines, null), { number: '060', total: null, fromCodes: false });
  });
});

describe('reading the name', () => {
  test('cleans labels and noise', () => {
    assert.equal(nameCandidates(READINGS.voltorbRow.names)[0], 'Voltorb');
    assert.ok(nameCandidates(READINGS.punkHelmet.names).includes('Punk Helmet'));
    assert.ok(nameCandidates(['BASIC Froakie']).includes('Froakie'));
  });

  test('fuzzy name matching tolerates OCR slips', () => {
    assert.ok(nameSimilarity('Linodna', 'Linoone') > 0.6);
    assert.ok(nameSimilarity('oakie', 'Froakie') > 0.6);
    assert.ok(nameSimilarity('Voltorb', 'Electrode') < 0.3);
  });
});

describe('identifying the card', () => {
  let mock;
  let catalog;
  before(async () => {
    mock = await startMockSources();
    catalog = mockCatalog(mock);
  });
  after(() => mock.close());

  test('each reference card is identified from its real OCR readings', async () => {
    const expect = {
      voltorbRow: 'sv02-066',
      punkHelmet: 'me02-092',
      linoone: 'sv03-168',
      voltorbCloseUp: 'sv02-066',
      voltorbCloseUpNoisy: 'sv02-066',
      froakiePromo: 'mep-060',
      froakiePromoHard: 'mep-060',
    };
    for (const [key, id] of Object.entries(expect)) {
      const result = await identifyCard(catalog, READINGS[key]);
      assert.equal(result.match?.tcgId, id, `${key}: ${JSON.stringify(result.read)} → ${result.candidates.map((c) => c.tcgId)}`);
      assert.notEqual(result.confidence, 'low', key);
    }
  });

  test('set mode: the set the user named stands in for the code, never for the name', async () => {
    const PAL = { setId: 'sv02', code: 'PAL', total: 193 };
    // Only the number came out (no code, no total): with the name it is the card.
    const named = await identifyCard(catalog, { names: ['Voltorb'], lines: ['066'], setHint: PAL });
    assert.equal(named.match?.tcgId, 'sv02-066');
    assert.equal(named.confidence, 'high');
    // No name read and nothing of the code read: the number alone in the named set is only a suggestion.
    const bare = await identifyCard(catalog, { names: [], lines: ['066'], setHint: PAL });
    assert.equal(bare.match?.tcgId, 'sv02-066');
    assert.equal(bare.confidence, 'medium', 'the named set is not read evidence');
    // A name that disagrees with the number still blocks a match.
    const wrong = await identifyCard(catalog, { names: ['Electrode'], lines: ['066'], setHint: PAL });
    assert.notEqual(wrong.confidence, 'high');
    assert.notEqual(wrong.match?.tcgId, 'sv02-066');
    // The same Voltorb number in another set (SVI 066/198): the named set picks the right one.
    const svi = await identifyCard(catalog, { names: ['Voltorb'], lines: ['066'], setHint: { setId: 'sv01', code: 'SVI', total: 198 } });
    assert.equal(svi.match?.tcgId, 'sv01-066');
    // Whether the name read agrees with the match (a quick first pass is trusted only then).
    assert.equal(named.nameChecked, true);
    assert.equal(bare.nameChecked, false);
  });

  test('a number that points at a different card does not win against the name', async () => {
    // Set + number say Heracross (PAL 006), but the name clearly says Voltorb.
    const result = await identifyCard(catalog, { names: ['Voltorb'], lines: ['PAL 006/193'] });
    assert.equal(result.match?.name, 'Voltorb');
    assert.notEqual(result.match?.tcgId, 'ptcg:sv2-6');
  });

  test('a number with one digit misread: the name and set total still find the card, to be checked', async () => {
    // From a real binder-page reading: "066" read as "065" (Pawmot in Paldea Evolved), no set code.
    const result = await identifyCard(catalog, { names: ['“Voltorb', '<“Voltorb'], lines: ['B Tum 065/193', 'B olan 065/193'] });
    assert.equal(result.match?.tcgId, 'sv02-066');
    assert.equal(result.confidence, 'medium', 'a near number is never enough for an automatic match');
    assert.equal(nearNumber('065', '066'), true);
    assert.equal(nearNumber('66', '066'), false, 'the same number, not a near one');
    assert.equal(nearNumber('065', '056'), false, 'two digits differ');
  });

  test('the zoom-in code reader: two or more agreeing reads of a real total count; one, or an unknown total, does not', () => {
    const garbled = ['B Tum', 'B olan 0G6'];
    const two = [{ text: 'G PAL EN 066/193', conf: 82 }, { text: '066/193', conf: 75 }];
    assert.deepEqual(findNumber(garbled, 'PAL', two), { number: '066', total: '193', fromCodes: true });
    // One read alone (it could be the lucky misread), or two agreeing on a total no set has.
    assert.notEqual(findNumber(garbled, 'PAL', [two[0]]).number, '066');
    assert.notEqual(findNumber(garbled, null, [{ text: '066/777', conf: 90 }, { text: '066/777', conf: 90 }]).total, '777');
    // When the ordinary readings already agree, the zoomed ones only add to them.
    assert.deepEqual(findNumber(['PAL 066/193'], 'PAL', two), { number: '066', total: '193', fromCodes: false });
  });

  test('a number only the zoomed reads give needs the name to agree before an automatic match', async () => {
    const codes = [{ text: 'PAL EN 066/193', conf: 80, kind: 'line' }, { text: '066/193', conf: 77, kind: 'digits' }, { text: '066/193', conf: 70, kind: 'digits' }];
    const named = await identifyCard(catalog, { names: ['Voltorb'], lines: ['B Tum', '8 olan'], codes });
    assert.equal(named.match?.tcgId, 'sv02-066');
    assert.equal(named.confidence, 'high', 'the zoomed number and the name agree');
    const nameless = await identifyCard(catalog, { names: [], lines: ['B Tum'], codes });
    assert.equal(nameless.match?.tcgId, 'sv02-066');
    assert.notEqual(nameless.confidence, 'high', 'the zoomed reads alone are never enough for an automatic match');
    // A lone zoomed read that disagrees doesn't move a match the ordinary readings agree on.
    const outvoted = await identifyCard(catalog, { names: ['Voltorb'], lines: ['PAL 066/193', 'PAL EN 066/193'], codes: [{ text: '065/193', conf: 90, kind: 'digits' }] });
    assert.equal(outvoted.match?.tcgId, 'sv02-066');
  });

  test('gives up rather than guessing when nothing useful was read', async () => {
    const result = await identifyCard(catalog, { names: ['~~ ::'], lines: ['A B'] });
    assert.equal(result.match, null);
    assert.equal(result.confidence, 'low');
  });
});

describe('a number-only match that could be a misread waits for review', () => {
  const pika = (number, setCode = '30C', setName = '30th Celebration') => ({ name: 'Pikachu', number, setCode, setName });
  test('the same card name one digit away in the same set (049 read as 040)', () => {
    assert.equal(ambiguousNumber(pika('040'), [pika('049'), pika('032')]), true);
    assert.equal(ambiguousNumber(pika('040'), [pika('032'), pika('023')]), false, 'no near sibling');
    assert.equal(ambiguousNumber(pika('040'), [pika('049', 'MCD', "McDonald's")]), false, 'a near number in another set is a different card');
    assert.equal(ambiguousNumber({ name: 'Voltorb', number: '066', setCode: 'PAL' }, [{ name: 'Pawmot', number: '065', setCode: 'PAL' }]), false, 'a different name');
  });
  test('no set confirmed (code or total) and a common name', () => {
    const others = [pika('25', 'BS', 'Base'), pika('58', 'BS2', 'Base Set 2')];
    assert.equal(ambiguousNumber(pika('7', 'MCD', "McDonald's"), others, { setConfirmed: false }), true);
    assert.equal(ambiguousNumber(pika('7', 'MCD', "McDonald's"), others, { setConfirmed: true }), false, 'with the set confirmed, the number decides');
    assert.equal(ambiguousNumber({ name: 'Moltres', number: '12' }, [{ name: 'Zapdos', number: '16' }], { setConfirmed: false }), false, 'a rare name');
  });

  // The owner's photos: noise read as a set code ("LES 040/120" → RCL, "W7/38" → DRI) must not
  // vouch for a Pikachu found by its number alone.
  const PIKACHUS = [
    ...['032', '040', '049'].map((n) => ({ tcgId: `30c-${n}`, name: 'Pikachu', number: n, setCode: '30C', setName: '30th Celebration', setTotal: 128 })),
    { tcgId: 'mcd22-7', name: 'Pikachu', number: '7', setCode: null, setName: "McDonald's Collection 2022", setTotal: 15 },
  ];
  const pad = (n) => String(n ?? '').split('/')[0].replace(/^0+/, '');
  const fake = { search: async ({ name, setCode, number }) => PIKACHUS.filter((c) => (!name || c.name === name)
    && (!setCode || c.setCode === setCode) && (!number || pad(c.number) === pad(number))) };
  test('a wrongly read set code does not make a number-only match certain', async () => {
    const a = await identifyCard(fake, { names: ['#52" Pikachu'], lines: ['LES 040/120 W17730', 'UES 040/120 7730'] });
    assert.equal(a.match?.tcgId, '30c-040');
    assert.equal(a.confidence, 'medium', 'Pikachu 049 sits one digit away in the same set');
    const b = await identifyCard(fake, { names: ['= Pikachu'], lines: ['dr BE err 123 W7/38', 'fr 28K wn 123s 7/8'] });
    assert.equal(b.confidence === 'high', false, 'a lone "7" fits any of the Pikachus');
  });
  test('reports the name the catalog confirms, not noise read before it', async () => {
    const r = await identifyCard(fake, { names: ['A ; 3 i', 'SAA FERRER', '{Pikachu 40', 'Pikachu'], lines: ['wm ra sm 7'] });
    assert.equal(r.read.name, 'Pikachu');
    assert.ok(r.candidates.every((c) => c.name === 'Pikachu'));
  });
});
