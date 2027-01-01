// Keys for programs that play with your collection but aren't this app in a browser (the planned Unity
// client): Profile → Connected programs makes one, shows it once, and can disconnect it any time.
// Only its SHA-256 is kept. A key reads /api/v1/game for its own profile and opens nothing else
// (createApp decides that): it can't change a card, see a price paid, or make more keys. Only one made with "May edit
// the map" ticked changes anything: the owner's map and arenas (server/mapsApi.js).

import crypto from 'node:crypto';
import express from 'express';

export const MAX_DEVICES = 20;
const PREFIX = 'pdx_'; // (so a key that leaks into a log or a repository can be recognised)
const SEEN_EVERY = 60 * 1000; // "last used" to the minute is plenty: not a write per request

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const error = (status, message) => Object.assign(new Error(message), { status, expose: true });

/** The key a request carries (Authorization: Bearer …), or null. */
export const bearerKey = (req) => /^Bearer\s+(\S{1,200})$/i.exec(req.get('authorization') ?? '')?.[1] ?? null;

/** Whose key this is: { user, device: { canEdit } }, noting that it was used; null when it is unknown or disconnected. */
export function holderOfKey(store, key) {
  if (!key?.startsWith(PREFIX)) return null;
  const device = store.deviceByHash(sha256(key));
  if (!device) return null;
  if (!device.last_used_at || Date.now() - Date.parse(device.last_used_at) > SEEN_EVERY) store.deviceSeen(device.id);
  return { user: store.getUser(device.user_id), device: { canEdit: Boolean(device.can_edit) } };
}

/** A new key for a profile: { device, key }. The key itself is said this once. */
export function makeDevice(store, userId, name, canEdit = false) {
  if (store.listDevices(userId).length >= MAX_DEVICES) throw error(400, `At most ${MAX_DEVICES} connected programs: disconnect one first`);
  const key = PREFIX + crypto.randomBytes(32).toString('base64url');
  return { device: store.createDevice(userId, name, sha256(key), canEdit), key };
}

/** /api/devices: the signed-in profile's own keys (needs the browser's sign-in, not a key). pairing: server/pairing.js. */
export function devicesRouter({ store, pairing }) {
  const json = (d) => ({ id: d.id, name: d.name, can_edit: Boolean(d.can_edit), created_at: d.created_at, last_used_at: d.last_used_at });
  const router = express.Router();
  router.get('/', (req, res) => res.json({ devices: store.listDevices(req.user.id).map(json) }));
  router.post('/', (req, res) => {
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) throw error(400, 'Name the program, so you can tell the keys apart');
    const { device, key } = makeDevice(store, req.user.id, name, req.body?.can_edit === true);
    res.set('Cache-Control', 'no-store').status(201).json({ device: json(device), key });
  });
  // A game that asked to connect: who it is, and your answer.
  router.get('/pairing/:code', (req, res) => res.set('Cache-Control', 'no-store').json(pairing.who(req.params.code)));
  router.post('/pairing/:code', (req, res) => {
    const allow = req.body?.allow === true;
    if (allow && store.listDevices(req.user.id).length >= MAX_DEVICES) throw error(400, `At most ${MAX_DEVICES} connected programs: disconnect one first`);
    pairing.answer(req.params.code, { allow, userId: req.user.id, canEdit: req.body?.can_edit === true });
    res.status(204).end();
  });
  router.delete('/:id', (req, res) => {
    if (!store.deleteDevice(Number(req.params.id), req.user.id)) throw error(404, 'Already disconnected');
    res.status(204).end();
  });
  return router;
}
