// npm run bench:3d [-- --level high|standard|basic] [--size 1280x720] [--software] [--json] [--edits 500]
//
// Frame times in the 3D pages, the same way every time, to compare before and after a change:
// a small collection, then a fixed walk through the Sanctuary (meadow, forest, along the lake,
// turning round) and a swim in the Reef. For each it prints the median, 99th-percentile and slowest
// frame, the "1% low" frame rate and how many frames the screen had to show twice.
//
// The numbers depend on the machine: compare runs on the same one. `--software` draws without the
// graphics card (SwiftShader, as on the cloud machines): much slower, so it defaults to Standard at
// 640×360, and only good for comparing. `--edits N`: N extra trees placed along the walk with the map editor
// (✎ Edit map), to see what an edited map costs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';
import { Models3D } from '../server/models3d.js';
import { mockCatalog, startMockSources } from '../tests/helpers/mock-sources.js';
import { frameStats } from '../public/js/battle/frameMeter.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const software = args.includes('--software');
const level = opt('level', software ? 'standard' : 'high');
const [width, height] = opt('size', software ? '640x360' : '1280x720').split('x').map(Number);
const json = args.includes('--json');
const seconds = Number(opt('seconds', software ? 6 : 5)); // per leg of the walk

const mock = await startMockSources();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokedex-bench3d-'));
const models3d = new Models3D({ dataDir, indexUrl: mock.models3dIndexUrl, assetPrefix: mock.models3dAssetPrefix, backupUrl: mock.models3dBackupUrl, backupFiles: mock.models3dBackupFiles });
const app = createApp({ dataDir, catalog: mockCatalog(mock), models3d, requireLogin: false });
const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
let browser;
try {
  const form = new FormData();
  form.append('cards', JSON.stringify(['Pikachu', 'Charizard', 'Bulbasaur', 'Squirtle', 'Eevee', 'Gyarados', 'Psyduck', 'Snorlax'].map((name) => ({ name }))));
  const added = await fetch(`${base}/api/cards`, { method: 'POST', body: form, headers: { origin: base } });
  if (!added.ok) throw new Error(`Adding the cards: ${added.status} ${await added.text()}`);
  const edits = Number(opt('edits', 0));
  if (edits > 0) {
    // Trees in rings round the plaza (where the walk goes), the way the editor saves them.
    const models = ['Pine_1', 'CommonTree_1', 'CommonTree_3', 'Pine_2'];
    const trees = Array.from({ length: Math.min(2000, edits) }, (_, i) => {
      const a = i * 2.39996;
      const d = 24 + (i % 40) * 4;
      return { id: `a${i + 1}`, model: models[i % 4], x: Math.round(Math.cos(a) * d * 100) / 100, z: Math.round(Math.sin(a) * d * 100) / 100, scale: 1.5, turn: a % 6 };
    });
    const res = await fetch(`${base}/api/maps/sanctuary`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ baseVersion: 0, removed: [], added: trees }) });
    if (!res.ok) throw new Error(`Saving the map edits: ${res.status} ${await res.text()}`);
  }

  browser = await chromium.launch({ args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist', '--enable-gpu'] });
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  // A fixed level and full resolution (no dynamic resolution), so runs compare.
  await page.evaluate((lv) => {
    localStorage.setItem('pokedex.battleGraphics', lv);
    localStorage.setItem('pokedex.gameSettings', JSON.stringify({ mouse: { look: 'drag' }, video: { renderScale: 1 } }));
  }, level);
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no WebGL';
  });

  // Frame intervals from requestAnimationFrame, between start() and stop().
  const record = () => page.evaluate(() => {
    window.__bench = { ms: [], calls: 0, triangles: 0, on: true, last: performance.now() };
    const tick = (now) => {
      const b = window.__bench;
      if (!b.on) return;
      const el = document.querySelector('.sanc');
      const drawn = el?.sanctuary?.drawn ?? el?.reef?.drawn;
      if (drawn) { b.calls += drawn.calls; b.triangles += drawn.triangles; }
      b.ms.push(now - b.last);
      b.last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const stop = () => page.evaluate(() => { window.__bench.on = false; const { ms, calls, triangles } = window.__bench; return { ms, calls: calls / ms.length, triangles: triangles / ms.length }; });
  const measure = async (name, run) => {
    await record();
    await run();
    const got = await stop();
    const ms = got.ms.slice(1);
    const s = frameStats(ms);
    const sorted = [...ms].sort((a, b) => a - b);
    results.push({ name, frames: ms.length, median: Math.round(sorted[Math.floor(ms.length / 2)] * 10) / 10, p99: s.p99, worst: s.worst, low1: s.low1, fps: s.fps, long: s.long, calls: Math.round(got.calls), triangles: Math.round(got.triangles) });
  };

  // The Sanctuary.
  await page.goto(`${base}/#/sanctuary`);
  await page.waitForFunction(() => document.querySelector('.sanc')?.sanctuary?.creatures.length > 0, null, { timeout: 180000 });
  await page.waitForTimeout(software ? 8000 : 4000); // models, nature and shaders settle
  const sanc = (fn, arg) => page.evaluate(fn, arg);
  // Each leg: from a spot, facing a way, walk on (W held) while the view turns slowly.
  const legs = [
    { name: 'meadow walk', x: 0, z: 30, yaw: Math.PI, turn: 0.15 },
    { name: 'forest walk', x: -15, z: -3, yaw: 1.88, turn: -0.1 },
    { name: 'turning round', x: 40, z: -40, yaw: 0, turn: 1.2 },
    { name: 'far view', x: -60, z: 60, yaw: -0.8, turn: 0.3 },
  ];
  for (const leg of legs) {
    await sanc((l) => {
      const s = document.querySelector('.sanc').sanctuary;
      Object.assign(s.player, { x: l.x, z: l.z, vx: 0, vz: 0 });
      s.look.yaw = l.yaw;
    }, leg);
    await page.waitForTimeout(1500); // (the nature round the new spot fills in: not part of the walk)
    await measure(leg.name, async () => {
      await sanc((turn) => {
        const s = document.querySelector('.sanc').sanctuary;
        let last = performance.now();
        const spin = (now) => { if (!window.__bench.on) return; s.look.yaw += turn * ((now - last) / 1000); last = now; requestAnimationFrame(spin); };
        requestAnimationFrame(spin);
      }, leg.turn);
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(seconds * 1000);
      await page.keyboard.up('KeyW');
    });
  }

  // The Reef.
  await page.goto(`${base}/#/sanctuary/reef`);
  await page.waitForFunction(() => document.querySelector('.sanc.reef')?.reef?.creatures?.length > 0, null, { timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(software ? 8000 : 4000);
  await measure('reef swim', async () => {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(seconds * 1000);
    await page.keyboard.up('KeyW');
  });

  if (json) console.log(JSON.stringify({ level, software, renderer, results, errors }, null, 2));
  else {
    console.log(`3D benchmark · level ${level} · ${renderer} · ${width}×${height}`);
    console.log('                 frames  median   p99    slowest  1% low  long   draws  triangles');
    for (const r of results) {
      console.log(`${r.name.padEnd(16)} ${String(r.frames).padStart(6)}  ${String(r.median).padStart(5)} ms ${String(r.p99).padStart(5)} ms ${String(r.worst).padStart(6)} ms ${String(r.low1).padStart(4)} fps ${String(r.long).padStart(4)} ${String(r.calls).padStart(7)} ${String(r.triangles).padStart(10)}`);
    }
    if (errors.length) console.log('Page errors:', errors.join(' | '));
  }
} finally {
  await browser?.close();
  server.close();
  await mock.close?.();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
process.exit(0);
