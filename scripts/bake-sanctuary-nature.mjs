// Bakes far views of the Sanctuary's nature trees (public/assets/sanctuary-nature/nature.glb): each tree drawn
// from 8 directions at 4 elevations (0°, 25°, 50°, 75°) into one 1024 × 512 atlas, so beyond ~80 m a tree is
// two triangles that still look right from the ground, the lift and the glider (sanctuary/nature.js).
//
//   node scripts/bake-sanctuary-nature.mjs     (after scripts/build-sanctuary-nature.mjs)

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIR = path.join(ROOT, 'public/assets/sanctuary-nature');
const OUT = path.join(DIR, 'far');
const ATLAS = { cols: 8, rows: 4, tile: 128, elevations: [0, 25, 50, 75] };
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const TREES = ['tree', 'autumn', 'lilac', 'pine', 'twisted', 'dead'].flatMap((role) => manifest.roles[role] ?? []);

const three = path.join(ROOT, 'node_modules/three');
const PAGE = `<!doctype html><meta charset="utf-8"><body style="margin:0">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const A = ${JSON.stringify(ATLAS)};
const R = A.tile * 2; // rendered at twice the tile size, then halved (smooth edges)
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(R, R);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Even daylight from above (the same from every side, so the views match as the camera goes round).
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xf4f8ff, 0x6a6448, 2.2));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.4);
sun.position.set(0.15, 1, 0.1);
scene.add(sun);
const gltf = await new GLTFLoader().loadAsync('/nature.glb');
window.bake = (name) => {
  const tree = gltf.scene.getObjectByName(name).clone();
  tree.position.set(0, 0, 0);
  scene.add(tree);
  tree.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(tree);
  const size = box.getSize(new THREE.Vector3());
  const frame = Math.hypot(size.y, Math.max(size.x, size.z)) * 1.02;
  const cy = (box.min.y + box.max.y) / 2;
  const cam = new THREE.OrthographicCamera(-frame / 2, frame / 2, frame / 2, -frame / 2, 0.1, frame * 4);
  const atlas = document.createElement('canvas');
  atlas.width = A.cols * A.tile;
  atlas.height = A.rows * A.tile;
  const ctx = atlas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  for (let row = 0; row < A.rows; row++) {
    for (let col = 0; col < A.cols; col++) {
      const az = (col / A.cols) * Math.PI * 2;
      const el = (A.elevations[row] * Math.PI) / 180;
      const d = frame * 2;
      cam.position.set(Math.sin(az) * Math.cos(el) * d, cy + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
      cam.lookAt(0, cy, 0);
      renderer.render(scene, cam);
      ctx.drawImage(renderer.domElement, col * A.tile, row * A.tile, A.tile, A.tile);
    }
  }
  scene.remove(tree);
  // See-through pixels take their neighbours' colour (alpha stays 0): no dark fringe at a distance.
  const img = ctx.getImageData(0, 0, atlas.width, atlas.height);
  const p = img.data;
  const W = atlas.width;
  for (let pass = 0; pass < 8; pass++) {
    const src = new Uint8ClampedArray(p);
    for (let i = 0; i < p.length; i += 4) {
      if (src[i + 3] > 0 || p[i] + p[i + 1] + p[i + 2] > 0) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const o of [-4, 4, -W * 4, W * 4]) {
        const j = i + o;
        if (j >= 0 && j < p.length && (src[j + 3] > 0 || src[j] + src[j + 1] + src[j + 2] > 0)) { r += src[j]; g += src[j + 1]; b += src[j + 2]; n++; }
      }
      if (n) { p[i] = r / n; p[i + 1] = g / n; p[i + 2] = b / n; }
    }
  }
  ctx.putImageData(img, 0, 0);
  return { png: atlas.toDataURL('image/png'), height: size.y, frame, centre: cy };
};
window.ready = true;
</script>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') { res.setHeader('content-type', 'text/html'); return res.end(PAGE); }
  const file = url === '/nature.glb' ? path.join(DIR, 'nature.glb') : url.startsWith('/three/') ? path.join(three, url.slice(7)) : null;
  if (!file || !fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page:', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => window.ready, null, { timeout: 120000 });
fs.mkdirSync(OUT, { recursive: true });
const out = { atlas: ATLAS, trees: {} };
for (const name of TREES) {
  const r = await page.evaluate((n) => window.bake(n), name);
  const file = `${name}.webp`;
  await sharp(Buffer.from(r.png.split(',')[1], 'base64')).webp({ quality: 82, alphaQuality: 90 }).toFile(path.join(OUT, file));
  out.trees[name] = { file, height: +r.height.toFixed(3), frame: +r.frame.toFixed(3), centre: +r.centre.toFixed(3), bytes: fs.statSync(path.join(OUT, file)).size };
  console.log(`✓ ${name}: ${(out.trees[name].bytes / 1024).toFixed(0)} KB`);
}
fs.writeFileSync(path.join(OUT, 'far.json'), `${JSON.stringify(out, null, 2)}\n`);
await browser.close();
server.close();
