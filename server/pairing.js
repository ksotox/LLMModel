// Connecting a game without copying a key. The game asks (POST /api/v1/game/connect) and opens the Pokédex at
// /#/connect/<code>; whoever is signed in there sees the game's name and the same code, and says yes or no; the game,
// which alone knows the secret, then collects its key once.
//
// Anyone who reaches this server can ask, so asking gives nothing: only the signed-in profile's yes makes a key
// (server/devices.js). Requests live in memory, for ten minutes, a few per address; only the secret's SHA-256 is kept.

import crypto from 'node:crypto';

export const PAIRING = { minutes: 10, perAddress: 10, most: 200, nameLength: 60 };
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // (none that look like another: no I, L, O, 0, 1)

const error = (status, message) => Object.assign(new Error(message), { status, expose: true });
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const tidy = (s) => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, PAIRING.nameLength);

/** "ABCD-2345" from what someone typed. */
export const pairingCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');

/** makeKey({ userId, name, canEdit }) -> the new key, or throws. */
export function createPairing({ makeKey, now = Date.now }) {
  const asked = new Map(); // code -> { code, secret (hashed), name, address, until, answer: null | { userId, canEdit } | 'no' }
  const sweep = () => { for (const [code, r] of asked) if (r.until <= now()) asked.delete(code); };
  const known = (code) => {
    sweep();
    const r = asked.get(pairingCode(code));
    if (!r || r.answer) throw error(404, 'This code has run out or was used already. Ask for a new one in the game.');
    return r;
  };
  return {
    /** A game asks. → { code, secret, seconds } */
    ask(name, address) {
      sweep();
      if ([...asked.values()].filter((r) => r.address === address).length >= PAIRING.perAddress) throw error(429, 'Too many requests to connect. Wait a few minutes and try again.');
      if (asked.size >= PAIRING.most) asked.delete(asked.keys().next().value); // (the oldest)
      let code;
      do { code = pairingCode(Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')); } while (asked.has(code));
      const secret = crypto.randomBytes(32).toString('base64url');
      asked.set(code, { code, secret: sha256(secret), name: tidy(name) || 'A game', address, until: now() + PAIRING.minutes * 60_000, answer: null });
      return { code, secret, seconds: PAIRING.minutes * 60 };
    },
    /** Who is asking, for the page where you say yes or no. */
    who(code) {
      const { name, code: written } = known(code);
      return { name, code: written };
    },
    /** The signed-in profile's answer. */
    answer(code, { allow, userId, canEdit = false }) {
      const r = known(code);
      r.answer = allow ? { userId, canEdit } : 'no';
    },
    /** The game asks what came of it. The key is made, and given, once. → { state: 'waiting' | 'refused' | 'gone' | 'ready', key? } */
    collect(secret) {
      sweep();
      const hash = sha256(secret);
      const r = [...asked.values()].find((a) => a.secret === hash);
      if (!r) return { state: 'gone' };
      if (!r.answer) return { state: 'waiting' };
      asked.delete(r.code);
      if (r.answer === 'no') return { state: 'refused' };
      return { state: 'ready', key: makeKey({ ...r.answer, name: r.name }) };
    },
  };
}
