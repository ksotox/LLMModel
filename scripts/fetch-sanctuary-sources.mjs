// Downloads the source models for the Sanctuary revamp from Poly Haven (every asset CC0) as glTF with 2K
// textures, one zip per asset, for the asset build (scripts/build-sanctuary-assets.*). The owner chose
// these models (they shared the same Poly Haven .blend archives); the dev sandbox can't reach Poly Haven,
// so the "Sanctuary sources" workflow runs this on GitHub and attaches the zips to a pre-release.
// The raw sources never go into the repository.
//
//   node scripts/fetch-sanctuary-sources.mjs [outDir]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://api.polyhaven.com';
const OUT = path.resolve(process.argv[2] ?? 'sanctuary-sources');
const IDS = ['fir_tree_01', 'fir_sapling_medium', 'tree_small_02', 'jacaranda_tree', 'boulder_01', 'rock_face_01', 'grass_medium_01', 'fern_02'];

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'pokedex-sanctuary-sources' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
};

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const manifest = { source: 'Poly Haven (polyhaven.com)', licence: 'CC0 1.0', fetched: new Date().toISOString(), assets: {} };
for (const id of IDS) {
  const files = await (await get(`${API}/files/${id}`)).json();
  const res = ['2k', '1k'].find((r) => files.gltf?.[r]?.gltf);
  if (!res) { console.log(`- ${id}: no glTF; skipped`); continue; }
  const g = files.gltf[res].gltf;
  const dir = path.join(OUT, id);
  const all = [{ url: g.url, name: `${id}.gltf` }, ...Object.entries(g.include ?? {}).map(([rel, f]) => ({ url: f.url, name: rel }))];
  // The glTF's leaf and needle colours are JPEGs (no alpha): the cut-out masks are separate maps.
  for (const [key, byRes] of Object.entries(files)) {
    if (!/alpha|opac|mask/i.test(key)) continue;
    const pick = byRes?.['2k'] ?? byRes?.['1k'];
    const f = pick?.png ?? pick?.jpg;
    if (f) all.push({ url: f.url, name: `textures/${path.basename(new URL(f.url).pathname)}` });
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Object.keys(v ?? {})])), null, 1));
  let bytes = 0;
  for (const f of all) {
    const buf = Buffer.from(await (await get(f.url)).arrayBuffer());
    const file = path.join(dir, f.name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
    bytes += buf.length;
  }
  execFileSync('zip', ['-qr', `${id}.zip`, id], { cwd: OUT });
  fs.rmSync(dir, { recursive: true, force: true });
  manifest.assets[id] = { resolution: res, page: `https://polyhaven.com/a/${id}`, files: all.length, bytes };
  console.log(`✓ ${id}: ${res}, ${all.length} files, ${(bytes / 1e6).toFixed(1)} MB`);
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
