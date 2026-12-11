// Set mode: the user says every card in the pile comes from one set. The set's checklist is fetched
// once and each official picture hashed (the same artwork hash as the scanner's, scan/matching.js),
// so a card's picture is compared against the whole set at once, with no download per card, and the
// set stands in for the set code on /api/identify (server/identify.js `setHint`).

import { api } from '../api.js';
import { artworkHash } from './matching.js';
import { rankImages, imageEvidence } from './core.js';

/**
 * Build a set's picture index: { setId, code, total, name, cards, refs: [{ tcgId, hash }] }.
 * `progress(done, total)` reports as pictures come in. Pictures that can't be had are skipped.
 */
export async function buildSetIndex(set, { progress = () => {}, signal } = {}) {
  const checklist = await api.set('en', set.setId);
  const cards = (checklist.cards ?? []).map((c) => ({ tcgId: c.tcgId, name: c.name, number: c.number, setId: set.setId, setCode: set.code, setName: set.name, setTotal: set.total, image: c.imageLarge ?? c.image, thumb: c.image }));
  const refs = [];
  const queue = [...cards];
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length && !signal?.aborted) {
      const card = queue.shift();
      try {
        const res = await fetch(`/api/catalog/cards/${encodeURIComponent(card.tcgId)}/scan-image?small=1`, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error('no picture');
        const bitmap = await createImageBitmap(await res.blob());
        const c = document.createElement('canvas');
        c.width = bitmap.width;
        c.height = bitmap.height;
        c.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close?.();
        refs.push({ tcgId: card.tcgId, hash: artworkHash(c) });
        c.width = c.height = 0;
      } catch { /* this card is matched by its number only */ }
      progress(++done, cards.length);
    }
  }));
  return { setId: set.setId, code: set.code, total: set.total, name: set.name, cards, refs };
}

/** A card's artwork against the whole set: { evidence, bestId, card, ranked } (as compareArtwork gives). */
export function matchInSet(hash, index) {
  const ranked = rankImages(hash, index.refs);
  const evidence = imageEvidence(ranked);
  const bestId = ranked[0]?.tcgId ?? null;
  return { evidence, bestId, card: index.cards.find((c) => c.tcgId === bestId) ?? null, ranked: ranked.slice(0, 5).map(({ tcgId, distance }) => ({ tcgId, distance })) };
}

/** What /api/identify gets for the set: { setId, code, total }. */
export const setHintOf = (index) => (index ? { setId: index.setId, code: index.code ?? null, total: Number.isInteger(index.total) ? index.total : null } : null);
