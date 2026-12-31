// The game's connection to the Pokédex's server: use the one that's running, else start one on the same
// collection (docs/adr/0002: one server per collection). It works without Electron, so the tests run it.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claimStart, holdLease, isUp, startServer, stopServer, untilAlone, waitUntilUp } from '../../../desktop/launcher.mjs';
import { codeFor } from './find.js';

/** This copy of the project (the server and the game's pages that come with the game). */
export const OWN_CODE = fileURLToPath(new URL('../../..', import.meta.url));

/** Is there a server at `url` that knows the game's page? 'yes' | 'old' (a Pokédex from before it) | 'no'. */
async function look(url, timeoutMs = 3000) {
  if (!(await isUp(url, { timeoutMs }))) return 'no';
  const page = await fetch(`${url}/game.html`, { signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
  return page?.ok ? 'yes' : 'old';
}

/**
 * Connect to `target` (find.js). Returns { url, started (we run the server), leave({ cancelled }), stop() }.
 * `onLost()`: the server went away while the game was using it (then call connect again).
 */
export async function connect(target, { log, onLost = () => {}, ownCode = OWN_CODE, watchMs = 5000, leaseMs = undefined, alone = {} } = {}) {
  if (target.kind === 'remote') {
    const state = await look(target.url, 10000);
    if (state === 'no') throw new Error(`Your Pokédex at ${target.url} isn’t answering. Is this PC connected to it (Tailscale), and is the server running?`);
    if (state === 'old') throw new Error(`Your Pokédex at ${target.url} is too old for the game. It updates itself within half an hour; try again then.`);
    return { url: target.url, started: false, leave: async () => true, stop: async () => {} };
  }

  const url = `http://127.0.0.1:${target.port}`;
  let child = null;
  // Never while the Pokédex is starting or updating: that moves the collection (desktop/launcher.mjs).
  if (target.kind === 'own') fs.mkdirSync(target.dataDir, { recursive: true });
  const letGo = target.kind === 'installed' ? await claimStart(target.launcherDir) : () => {};
  try {
    const state = await look(url);
    if (state === 'old') throw new Error('Your Pokédex is open, but it’s an older version without the game. Close it and open it again: it updates itself when it starts. Then start the game.');
    if (state === 'yes') log(`using the Pokédex already running at ${url}`);
    else {
      const appDir = codeFor(target, { ownCode, exists: fs.existsSync });
      log(`starting the server (${appDir}) on ${target.dataDir}`);
      child = startServer({
        appDir, port: target.port, log,
        // (Under Electron the program is the game itself: this makes it run as plain Node.)
        env: { DATA_DIR: target.dataDir, HOST: '127.0.0.1', ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) },
      });
      if (!(await waitUntilUp(url, { child }))) {
        await stopServer(child);
        throw new Error(`The game’s server didn’t start. Another program may be using port ${target.port}.`);
      }
    }
  } finally {
    letGo();
  }

  const hold = () => holdLease(url, 'game', leaseMs ? { everyMs: leaseMs } : {});
  let lease = hold();
  await lease.ready;
  let over = false;
  let misses = 0;
  const lost = (why) => {
    if (over) return;
    over = true;
    clearInterval(watch);
    lease.release();
    log(`the server went away (${why})`);
    onLost();
  };
  child?.once('exit', (code) => lost(`exit ${code}`));
  // Someone else's server: look now and then whether it's still there.
  const watch = child ? null : setInterval(async () => {
    if (await isUp(url)) misses = 0;
    else if (++misses >= 2) lost('no answer');
  }, watchMs);

  const stop = async () => {
    over = true;
    clearInterval(watch);
    await lease.release();
    if (child) await stopServer(child);
  };
  return {
    url,
    started: Boolean(child),
    stop,
    /**
     * The game's window closed: stop the server we started, once the Pokédex doesn't use it any more.
     * False when `cancelled()` said the game was opened again meanwhile: the connection is still good then.
     */
    async leave({ cancelled = () => false } = {}) {
      if (child) {
        await lease.release();
        if (!(await untilAlone(url, { ...alone, cancelled }))) {
          lease = hold();
          return false;
        }
      }
      await stop();
      return true;
    },
  };
}

/** What the log is called, in the game's own folder. */
export const logFile = (dir) => path.join(dir, 'game.log');
