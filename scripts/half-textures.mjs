// node scripts/half-textures.mjs — the half-size (512 px) copies of the scenery's photo textures
// (public/assets/realism/<surface>/<map>-512.jpg), which phones and small machines load instead of the
// 1024 px ones: a quarter of the graphics memory (about 32 MB instead of 128 MB for the whole set), the
// usual reason an iPhone tab is reloaded mid-game. Run again after fetch-realism-assets.mjs.

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const BASE = new URL('../public/assets/realism/', import.meta.url).pathname;
let made = 0;
for (const dir of fs.readdirSync(BASE)) {
  for (const map of ['color', 'normal', 'rough']) {
    const from = path.join(BASE, dir, `${map}.jpg`);
    if (!fs.existsSync(from)) continue;
    // (Normals keep more quality: their blocks show as dents in the lighting.)
    await sharp(from).resize(512, 512, { kernel: 'lanczos3' }).jpeg({ quality: map === 'normal' ? 92 : 85, mozjpeg: true }).toFile(path.join(BASE, dir, `${map}-512.jpg`));
    made++;
  }
}
console.log(`${made} half-size textures written`);
