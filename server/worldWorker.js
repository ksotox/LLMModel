// Builds the Sanctuary's world (public/js/sanctuary/worldPlan.js) away from the server's own thread: it
// takes about a second, and nobody else's request should wait for it. Started by server/gameApi.js.

import crypto from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { sanctuaryWorld } from '../public/js/sanctuary/worldPlan.js';

const { world, heights } = sanctuaryWorld(workerData.map, workerData.roles);
// Little-endian on every machine this runs on (x64, ARM), which is what the contract promises.
const bytes = new Uint8Array(heights.buffer);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
parentPort.postMessage({ world, bytes, sha256 }, [heights.buffer]);
