// Big script and WebAssembly files from a folder, gzipped once and kept in memory (no extra dependency).
// The card finder's OpenCV is 10.8 MB as it ships; gzipped it is a few MB, which matters over a phone's
// connection (a Tailscale relay especially). Anything else, or a browser that doesn't take gzip, falls
// through to express.static.

import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const gzip = promisify(zlib.gzip);
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const MIN = 64 * 1024; // smaller files aren't worth it

/** Express middleware for `dir`: gzipped .js/.mjs/.wasm/.json/.css of MIN bytes or more. */
export function gzipStatic(dir, { maxAge = 30 * 24 * 3600 } = {}) {
  const root = path.resolve(dir);
  const cache = new Map(); // file → Promise<{ body, mtime }>
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!/\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) return next();
    const type = TYPES[path.extname(req.path).toLowerCase()];
    if (!type) return next();
    let rel;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep)) return next();
    let stat;
    try { stat = fs.statSync(file); } catch { return next(); }
    if (!stat.isFile() || stat.size < MIN) return next();
    let entry = cache.get(file);
    if (!entry || entry.mtime !== stat.mtimeMs) {
      entry = { mtime: stat.mtimeMs, body: fs.promises.readFile(file).then((b) => gzip(b, { level: 9 })) };
      cache.set(file, entry);
    }
    let body;
    try { body = await entry.body; } catch { cache.delete(file); return next(); }
    res.set({ 'Content-Type': type, 'Content-Encoding': 'gzip', 'Content-Length': String(body.length), Vary: 'Accept-Encoding', 'Cache-Control': `public, max-age=${maxAge}`, 'Last-Modified': stat.mtime.toUTCString() });
    if (req.method === 'HEAD') return res.end();
    res.end(body);
  };
}
