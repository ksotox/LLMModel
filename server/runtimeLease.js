// Which of this PC's apps are using the server right now: the Pokédex window and the Windows game share
// one server (docs/adr/0002), and whichever opened first started it. Each app renews its lease while it's
// open, so the one that started the server knows not to stop it, or update it, under the other.

const APPS = ['pokedex', 'game'];
const ID = /^[\w-]{8,64}$/;
/** An app that crashed stops counting after this long. (They renew every 10 s: desktop/launcher.mjs.) */
export const LEASE_MS = 35_000;
const MOST = 32;

export function createLeases({ now = () => Date.now(), ms = LEASE_MS } = {}) {
  const held = new Map(); // id → { app, until }
  const sweep = () => { for (const [id, l] of held) if (l.until <= now()) held.delete(id); };
  return {
    /** Start or renew a lease. False when the request makes no sense. */
    hold({ id, app } = {}) {
      sweep();
      if (!ID.test(String(id ?? '')) || !APPS.includes(app)) return false;
      if (!held.has(id) && held.size >= MOST) return false;
      held.set(id, { app, until: now() + ms });
      return true;
    },
    release(id) { return held.delete(String(id ?? '')); },
    /** The apps open now, one entry each: ['pokedex', 'game']. */
    apps() { sweep(); return [...held.values()].map((l) => l.app); },
  };
}

/** Did the request come from a program on this PC itself, not through a proxy or from the network? */
export function fromThisPc(req) {
  const address = req.socket?.remoteAddress ?? '';
  const loopback = address === '::1' || /^(::ffff:)?127\./.test(address);
  return loopback && !req.headers['x-forwarded-for'] && !req.headers.forwarded;
}
