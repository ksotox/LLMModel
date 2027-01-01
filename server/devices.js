// Keys for programs that play with your collection but aren't this app in a browser (the planned Unity
// client): Profile → Connected programs makes one, shows it once, and can disconnect it any time.
// Only its SHA-256 is kept. A key reads /api/v1/game for its own profile and opens nothing else
// (createApp decides that): it can't change a card, see a price paid, or make more keys.

import crypto from 'node:crypto';
import express from 'express';

export const MAX_DEVICES = 20;
const PREFIX = 'pdx_'; // (so a key that leaks into a log or a repository can be recognised)
const SEEN_EVERY = 60 * 1000; // "last used" to the minute is plenty: not a write per request

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const error = (status, message) => Object.assign(new Error(message), { status, expose: true });

/** The key a request carries (Authorization: Bearer …), or null. */
export const bearerKey = (req) => /^Bearer\s+(\S{1,200})$/i.exec(req.get('authorization') ?? '')?.[1] ?? null;

/** Whose key this is (the profile), noting that it was used; null when it is unknown or disconnected. */
export function userForKey(store, key) {
  if (!key?.startsWith(PREFIX)) return null;
  const device = store.deviceByHash(sha256(key));
  if (!device) return null;
  if (!device.last_used_at || Date.now() - Date.parse(device.last_used_at) > SEEN_EVERY) store.deviceSeen(device.id);
  return store.getUser(device.user_id);
}

/** /api/devices: the signed-in profile's own keys (needs the browser's sign-in, not a key). */
export function devicesRouter({ store }) {
  const json = (d) => ({ id: d.id, name: d.name, created_at: d.created_at, last_used_at: d.last_used_at });
  const router = express.Router();
  router.get('/', (req, res) => res.json({ devices: store.listDevices(req.user.id).map(json) }));
  router.post('/', (req, res) => {
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) throw error(400, 'Name the program, so you can tell the keys apart');
    if (store.listDevices(req.user.id).length >= MAX_DEVICES) throw error(400, `At most ${MAX_DEVICES} connected programs: disconnect one first`);
    const key = PREFIX + crypto.randomBytes(32).toString('base64url');
    const device = store.createDevice(req.user.id, name, sha256(key));
    res.set('Cache-Control', 'no-store').status(201).json({ device: json(device), key });
  });
  router.delete('/:id', (req, res) => {
    if (!store.deleteDevice(Number(req.params.id), req.user.id)) throw error(404, 'Already disconnected');
    res.status(204).end();
  });
  return router;
}
