// The app's own 3D and picture files as one list, for clients that aren't web pages: each file's address,
// size, checksum, licence and credit (contracts/openapi.yaml, AssetList). `fanContent` marks what shows
// someone else's character: fine for playing at home, never for another project's repository.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const ASSETS = fileURLToPath(new URL('../public/assets/', import.meta.url));
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(path.join(ASSETS, file), 'utf8')); } catch { return null; } };
const filesIn = (dir) => {
  try {
    return fs.readdirSync(path.join(ASSETS, dir), { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
      .map((f) => path.relative(ASSETS, path.join(f.parentPath, f.name)).split(path.sep).join('/')).sort();
  } catch {
    return [];
  }
};

/** What each file is: [{ id, kind, file, licence, credit, source, fanContent }], from the folders' manifests. */
export function describeAssets() {
  const out = [];
  const add = (file, kind, info) => out.push({ id: file.replace(/\.[^.]+$/, ''), kind, file, ...info });
  const nature = readJson('sanctuary-nature/manifest.json');
  for (const file of nature ? filesIn('sanctuary-nature') : []) {
    if (/\.glb$/.test(file)) add(file, 'nature-models', { licence: nature.licence, credit: nature.source, source: 'https://quaternius.com', fanContent: false });
    else if (/\.webp$/.test(file)) add(file, 'nature-far-view', { licence: nature.licence, credit: nature.source, source: 'https://quaternius.com', fanContent: false });
  }
  const realism = readJson('realism/manifest.json');
  for (const [name, asset] of Object.entries(realism?.assets ?? {})) {
    const kind = { hdris: 'sky', textures: 'texture', models: 'scenery-model' }[asset.type] ?? 'scenery';
    for (const file of filesIn(`realism/${name}`)) add(file, kind, { licence: realism.licence, credit: `${asset.name}, ${realism.source}`, source: asset.page, fanContent: false });
  }
  for (const t of readJson('trainers/manifest.json')?.trainers ?? []) {
    add(`trainers/${t.file}`, 'trainer', { licence: t.licence, credit: `${t.title} by ${t.author}`, source: t.source, fanContent: true });
  }
  for (const file of filesIn('models3d').filter((f) => /\.glb$/.test(f))) {
    add(file, 'creature', { licence: 'Fan-made for this app; no licence to reuse', credit: 'Made for this app (tools/blender)', source: null, fanContent: true });
  }
  return out;
}

/** The list with sizes and checksums; files are read once (again only when one changes). */
export function createAssetList() {
  const known = new Map(); // file → { stamp, sha256 }
  let pending = null;
  const build = async () => {
    const assets = [];
    for (const { file, ...asset } of describeAssets()) {
      const full = path.join(ASSETS, file);
      let stat;
      try { stat = fs.statSync(full); } catch { continue; } // (listed in a manifest, but not here)
      const stamp = `${stat.size}:${stat.mtimeMs}`;
      if (known.get(file)?.stamp !== stamp) {
        const hash = crypto.createHash('sha256');
        await pipeline(fs.createReadStream(full), hash);
        known.set(file, { stamp, sha256: hash.digest('hex') });
      }
      assets.push({ ...asset, url: `/assets/${file}`, bytes: stat.size, sha256: known.get(file).sha256 });
    }
    return assets;
  };
  return () => (pending ??= build().finally(() => { pending = null; }));
}
