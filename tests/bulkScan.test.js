import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setModeVerdict, agreedMatch } from '../public/js/scan/core.js';
import { ocrPoolSize } from '../public/js/ocr.js';
import { matchInSet, setHintOf } from '../public/js/scan/setMode.js';

const A = '0'.repeat(64);
const B = '1'.repeat(64);
const near = (h, n) => h.slice(0, 64 - n) + (h[0] === '0' ? '1' : '0').repeat(n);
const index = {
  setId: 'sv02', code: 'PAL', total: 193, name: 'Paldea Evolved',
  cards: [{ tcgId: 'sv02-066', name: 'Voltorb' }, { tcgId: 'sv02-067', name: 'Electrode' }],
  refs: [{ tcgId: 'sv02-066', hash: A }, { tcgId: 'sv02-067', hash: B }],
};

test('set mode: a card picture is matched against the whole set at once', () => {
  const hit = matchInSet(near(A, 3), index);
  assert.equal(hit.evidence, 'supports');
  assert.equal(hit.card.name, 'Voltorb');
  assert.equal(matchInSet(near(A, 30), index).evidence, 'unavailable', 'nothing close enough');
  assert.deepEqual(setHintOf(index), { setId: 'sv02', code: 'PAL', total: 193 });
  assert.equal(setHintOf(null), null);
});

test('set mode: number and picture together confirm; the picture alone only suggests', () => {
  const voltorb = { tcgId: 'sv02-066', name: 'Voltorb' };
  const picture = { evidence: 'supports', bestId: 'sv02-066', card: voltorb };
  const agree = setModeVerdict({ match: voltorb, confidence: 'medium', candidates: [voltorb] }, picture);
  assert.equal(agree.confirmed, true);
  assert.equal(agree.confidence, 'high');
  // Nothing read: the picture's card is offered, never ticked, and never counts as a vote.
  const alone = setModeVerdict({ match: null, confidence: 'low', candidates: [] }, picture);
  assert.equal(alone.match.tcgId, 'sv02-066');
  assert.equal(alone.confirmed, false);
  assert.equal(agreedMatch([{ tcgId: alone.match.tcgId, confidence: alone.confidence }]).confirmed, false);
  // A sure reading the picture contradicts is not confirmed.
  const electrode = { tcgId: 'sv02-067', name: 'Electrode' };
  const against = setModeVerdict({ match: electrode, confidence: 'high', candidates: [electrode] }, picture);
  assert.equal(against.confirmed, false);
  assert.equal(against.status, 'conflicting evidence');
  // A low reading is not lifted by an agreeing picture.
  assert.equal(setModeVerdict({ match: voltorb, confidence: 'low', candidates: [] }, picture).confirmed, false);
});

test('OCR workers: several on a computer, one on a phone', () => {
  assert.equal(ocrPoolSize({ cores: 12 }), 3);
  assert.equal(ocrPoolSize({ cores: 4 }), 2);
  assert.equal(ocrPoolSize({ cores: 2 }), 1);
  assert.equal(ocrPoolSize({ cores: 8, mobile: true }), 1);
});
