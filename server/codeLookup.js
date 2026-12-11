// "Add by card number": a typed or pasted list, one card per line ("PAL 66", "PAL 066/193 x3 rev",
// "sv02-066", "SV2a 100", "151 25/165", "Pikachu PAL 66"), turned into the cards themselves with their
// official pictures. Every line is what the user typed, so a line that fits one card exactly is that
// card; a line that fits several leaves the choice to the user, and nothing is guessed.

import { SET_CODES, hasJapanese, isJapaneseCode, sameNumber } from './setCodes.js';

export const MAX_LINES = 500;
const MAX_COPIES = 60;

const FINISHES = {
  rev: 'reverse-holo', reverse: 'reverse-holo', 'reverse-holo': 'reverse-holo', rh: 'reverse-holo',
  holo: 'holo', foil: 'holo', normal: 'normal', nonholo: 'normal', 'non-holo': 'normal',
  'full-art': 'full-art', fullart: 'full-art', promo: 'promo',
};
// A collector number: "66", "066/193", "TG05", "GG01/GG70", "SWSH050", "25/165".
const NUMBER = /^[A-Z]{0,5}\d{1,4}[A-Z]?(?:\/[A-Z]{0,3}\d{1,4})?$/i;
// A catalog id: a set id, a dash, a number with a digit in it ("sv02-066", "swsh12.5-GG01", "ja:SV2a-100").
// ("SV-P" is a Japanese set code, not an id: nothing after its dash is a digit.)
const CARD_ID = /^(?:ja:|ptcg:)?[A-Z][A-Z0-9.]*-[A-Z]*\d+[A-Z]*$/i;
// A TCGdex set id typed instead of the printed code ("sv02", "swsh12.5", "base1").
const SET_ID = /^[a-z]+\d+(?:\.\d+)?[a-z]*$/i;
const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const SET_NAMES = new Map(Object.entries(SET_CODES).map(([code, s]) => [squash(s.name), code]));

/** The printed set code a typed set (a code in any case, or a set's name: "151", "paldea evolved") stands for. */
function codeFor(text) {
  const up = text.toUpperCase();
  if (SET_CODES[up]) return up;
  // (Japanese set ids never start with a 0 after their letters: "sv02" is the English set id.)
  if (isJapaneseCode(text) && !/^[A-Z]+0\d/i.test(text)) return text;
  return SET_NAMES.get(squash(text)) ?? null;
}

/**
 * One line of the list (pure). Returns { line, id?, setCode?, setId?, number?, name?, qty, variant }
 * or null for a blank or comment line ("# box 2"). Spreadsheet columns (tabs, commas) count as spaces.
 */
export function parseCodeLine(line) {
  const text = String(line ?? '').trim();
  if (!text || text.startsWith('#')) return null;
  const out = { line: text.slice(0, 120), qty: 1, variant: null };
  const rest = [];
  for (const token of text.split(/[\s,;\t]+/).filter(Boolean)) {
    const copies = token.match(/^(?:[x×](\d{1,3})|(\d{1,3})[x×])$/i);
    if (copies) { out.qty = Math.max(1, Math.min(MAX_COPIES, Number(copies[1] ?? copies[2]))); continue; }
    const finish = FINISHES[token.toLowerCase()];
    if (finish) { out.variant = finish; continue; }
    if (!out.id && CARD_ID.test(token)) { out.id = token.startsWith('ja:') ? token : token.toLowerCase(); continue; }
    rest.push(token);
  }
  if (out.id) return out;
  // The number is the last token that looks like one ("151 25" is the set 151, card 25); the set is
  // a token (or the words) naming a set; anything left is the card's name.
  // (A token like "SV2a" or "151" looks like a number but names a set: the number is the other one.)
  const numbers = rest.map((t, i) => (NUMBER.test(t) ? i : -1)).filter((i) => i >= 0);
  const at = numbers.findLast((i) => !codeFor(rest[i])) ?? numbers.at(-1) ?? -1;
  if (at >= 0) out.number = rest.splice(at, 1)[0].toUpperCase();
  const code = rest.findIndex((t) => codeFor(t));
  if (code >= 0) out.setCode = codeFor(rest.splice(code, 1)[0]);
  else if (rest.length && codeFor(rest.join(' '))) { out.setCode = codeFor(rest.join(' ')); rest.length = 0; }
  else {
    const id = rest.findIndex((t) => SET_ID.test(t));
    if (id >= 0 && out.number) out.setId = rest.splice(id, 1)[0].toLowerCase();
  }
  if (rest.length) out.name = rest.join(' ');
  return out.number || out.name ? out : { ...out, invalid: true };
}

/** A card's stored details (catalog.details) in the shape search results have. */
export function briefFromDetails(d) {
  if (!d) return null;
  const image = d.official_image_url ?? null;
  return {
    tcgId: d.tcg_id, language: d.language ?? 'en', name: d.name, number: d.number, setId: d.set_id ?? null,
    setName: d.set_name ?? null, setCode: d.set_code ?? null, setTotal: d.set_total ?? null, rarity: d.rarity ?? null,
    image, thumb: image?.endsWith('/high.png') ? image.replace(/\/high\.png$/, '/low.webp') : image,
  };
}

const nameFits = (wanted, name) => {
  const a = squash(wanted);
  const b = squash(name);
  return Boolean(a && b) && (b.includes(a) || a.includes(b));
};

/** The cards one parsed line can be: [] when none. */
async function cardsFor(catalog, item) {
  if (item.id) return [briefFromDetails(await catalog.details(item.id))].filter(Boolean);
  if (item.setId) {
    const set = await catalog.tcgdex.set(item.setId);
    const card = set?.cards?.find((c) => sameNumber(c.localId, item.number));
    return card ? [briefFromDetails(await catalog.details(catalog.tcgdex.ownId(card.id)))].filter(Boolean) : [];
  }
  const lang = isJapaneseCode(item.setCode) || hasJapanese(item.name) ? 'ja' : undefined;
  if (item.setCode && item.number) return catalog.search({ setCode: item.setCode, number: item.number, ...(lang ? { lang } : {}) });
  if (item.number?.includes('/')) return catalog.search({ number: item.number, ...(item.name ? { name: item.name } : {}) });
  if (item.name) return catalog.search({ name: item.name, ...(item.setCode ? { setCode: item.setCode } : {}), ...(item.number ? { number: item.number } : {}), ...(lang ? { lang } : {}) });
  return [];
}

/** Run `fn` over `items`, `limit` at a time, keeping their order. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

/**
 * Look up a typed list of cards. `lines`: strings (at most MAX_LINES are read). Returns
 * [{ line, qty, variant, status: 'exact'|'choose'|'not found'|'unreadable'|'offline', match, candidates }]
 * in the list's order. 'exact' only when exactly one card fits what was typed (the name too, when one
 * was typed).
 */
export async function lookupCodes(catalog, lines, { concurrency = 6 } = {}) {
  const items = lines.slice(0, MAX_LINES).map(parseCodeLine).filter(Boolean);
  return mapLimit(items, concurrency, async (item) => {
    const base = { line: item.line, qty: item.qty, variant: item.variant, match: null, candidates: [] };
    if (item.invalid) return { ...base, status: 'unreadable' };
    let found;
    try {
      found = await cardsFor(catalog, item);
    } catch {
      return { ...base, status: 'offline' };
    }
    let candidates = (found ?? []).slice(0, 24);
    // A name typed with the code narrows several printings down (and must agree with a single one).
    if (item.name && (item.number || item.id)) {
      const fitting = candidates.filter((c) => nameFits(item.name, c.name));
      if (fitting.length) candidates = fitting;
      else if (candidates.length) return { ...base, candidates, status: 'choose' };
    }
    if (!candidates.length) return { ...base, status: 'not found' };
    const exact = candidates.length === 1 && Boolean(item.id || item.number);
    return { ...base, candidates, match: exact ? candidates[0] : null, status: exact ? 'exact' : 'choose' };
  });
}
