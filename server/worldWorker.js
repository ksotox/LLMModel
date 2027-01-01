// The Sanctuary's map worked out (public/js/sanctuary/mapDesk.js) away from the server's own thread: nobody else's
// request should wait for it. Started by server/mapWorker.js, and asked again and again: the land without edits, the
// slow half, is made once.

import crypto from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { createMapDesk } from '../public/js/sanctuary/mapDesk.js';

const desk = createMapDesk(workerData);
// Little-endian on every machine this runs on (x64, ARM), which is what the contract promises.
const bytesOf = (heights) => new Uint8Array(heights.buffer.slice(heights.byteOffset, heights.byteOffset + heights.byteLength)); // (a copy: the desk keeps its own)

const jobs = {
  /** A whole world: { world, bytes, sha256 }. */
  world({ map }) {
    const { world, heights } = desk.world(map);
    const bytes = bytesOf(heights);
    return { world, bytes, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  },
  /** One edit of a map, or going to another (`to`: undo): { problem } or { map, piece, target, lists, changes }. `check`: only whether it can be. */
  edit({ map, edit, to, check }) {
    const { doc, problem, piece = null, target = null } = to ? { doc: to } : desk.edit(map, edit);
    if (problem || check) return { problem };
    const changes = desk.changes(map, doc);
    if (changes.ground) changes.ground.heights = bytesOf(changes.ground.heights);
    return { map: doc, piece, target, lists: desk.lists(doc), changes };
  },
  lists: ({ map }) => desk.lists(map),
};

parentPort.on('message', ({ id, job, ...what }) => {
  try {
    parentPort.postMessage({ id, answer: jobs[job](what) });
  } catch (err) {
    parentPort.postMessage({ id, error: String(err?.stack ?? err) });
  }
});
