// The thread that works out the Sanctuary's maps (server/worldWorker.js): started when first asked, kept while it is
// being used (an edit then takes a few hundredths of a second instead of one), and let go after a while without work.

import { Worker } from 'node:worker_threads';

/** kit: { roles, triangles } of the nature manifest (plain objects). Returns { world(map), edit({ map, edit | to, check? }), lists(map), close() }. */
export function createMapWorker(kit, { idleMs = 5 * 60 * 1000 } = {}) {
  let worker = null;
  let idle = null;
  let count = 0;
  const waiting = new Map();

  const close = () => {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
  };
  const start = () => {
    const mine = new Worker(new URL('./worldWorker.js', import.meta.url), { workerData: kit });
    mine.on('message', ({ id, answer, error }) => {
      const job = waiting.get(id);
      waiting.delete(id);
      if (!waiting.size) rest();
      if (error) job?.reject(new Error(error)); else job?.resolve(answer);
    });
    const broke = (err) => {
      if (worker === mine) worker = null;
      for (const [id, job] of waiting) if (job.worker === mine) { waiting.delete(id); job.reject(err); }
    };
    mine.on('error', broke);
    mine.on('exit', () => broke(new Error('The map was not worked out')));
    return mine;
  };
  // (Waiting for work, it doesn't keep the program from ending.)
  const rest = () => {
    worker?.unref();
    clearTimeout(idle);
    idle = setTimeout(close, idleMs);
    idle.unref();
  };
  const ask = (job, what) => new Promise((resolve, reject) => {
    worker ??= start();
    worker.ref();
    clearTimeout(idle);
    const id = ++count;
    waiting.set(id, { resolve, reject, worker });
    worker.postMessage({ id, job, ...what });
  });
  return { world: (map) => ask('world', { map }), edit: (what) => ask('edit', what), lists: (map) => ask('lists', { map }), close };
}
