// Gathers what the installed game needs into apps/windows/out/app, laid out as in this project, so every
// relative path (and the server's own code) works the same installed as it does here:
//
//   package.json · apps/windows (the window) · desktop/launcher.mjs · server · public · assets/card-effects
//   node_modules (the server's) · apps/windows/node_modules (the updater's)
//
// electron-builder (builder.config.mjs) turns that into the installer. Needs npm ci here and in the main folder.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(new URL('..', import.meta.url)); // apps/windows
const ROOT = path.resolve(HERE, '..', '..');
export const OUT = path.join(HERE, 'out', 'app');

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The packages a lock file installs without the development ones: ["node_modules/express", …]. Pure. */
export const runtimePackages = (lock) => Object.entries(lock.packages)
  .filter(([dir, p]) => dir && !p.dev && !p.devOptional && !p.link)
  .map(([dir]) => dir);

/**
 * Is a file of node_modules worth shipping? The big libraries bring every build they have; the pages load
 * only some (public/js/ai/runtime.js, the import map in the pages, ocr.js). `file`: "three/src/…". Pure.
 */
export function wanted(file) {
  if (/\.(map|d\.ts|d\.mts|d\.cts)$/.test(file)) return false;
  if (file.startsWith('@types/')) return false;
  if (file.startsWith('three/')) return !/^three\/(src|examples\/fonts)\/|^three\/build\/three\.(webgpu|tsl)|\.min\.js$/.test(file) || file.startsWith('three/examples/jsm/libs/');
  // (ort.min.js is what the package's name leads to, which is how the server finds the folder.)
  if (file.startsWith('onnxruntime-web/dist/')) return /\/(ort\.(webgpu|wasm)\.min\.mjs|ort(\.node)?\.min\.m?js|ort-wasm-simd-threaded(\.asyncify)?\.(mjs|wasm))$/.test(file);
  if (file.startsWith('onnxruntime-web/lib/')) return false;
  if (file.startsWith('tesseract.js-core/')) return !file.endsWith('.wasm'); // (the browser takes the ones with the program inside)
  return true;
}

function copyPackages(from, to) {
  const lock = json(path.join(from, 'package-lock.json'));
  for (const dir of runtimePackages(lock)) {
    const source = path.join(from, dir);
    if (!fs.existsSync(source)) {
      if (lock.packages[dir].optional) continue;
      throw new Error(`${source} is missing: run npm ci in ${from} first`);
    }
    const name = dir.replaceAll('\\', '/').replace(/^.*?node_modules\//, '');
    fs.cpSync(source, path.join(to, dir), {
      recursive: true, dereference: true,
      filter: (file) => {
        const inside = path.relative(source, file).replaceAll('\\', '/');
        if (inside.split('/').includes('node_modules')) return false; // (nested packages have their own entry)
        return !inside || fs.statSync(file).isDirectory() || wanted(`${name}/${inside}`);
      },
    });
  }
}

export function stage() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const game = json(path.join(HERE, 'package.json'));
  const copy = (rel) => fs.cpSync(path.join(ROOT, rel), path.join(OUT, rel), { recursive: true });
  ['server', 'public', 'assets/card-effects', 'desktop/launcher.mjs'].forEach(copy);
  ['main.js', 'preload.cjs', 'starting.html', 'package.json', 'lib', 'build/icon.ico', 'build/icon.png'].forEach((f) => copy(`apps/windows/${f}`));
  copyPackages(ROOT, OUT);
  copyPackages(HERE, path.join(OUT, 'apps', 'windows'));
  fs.writeFileSync(path.join(OUT, 'package.json'), `${JSON.stringify({
    name: game.name, version: game.version, description: game.description, author: game.author, private: true, type: 'module', main: 'apps/windows/main.js',
  }, null, 2)}\n`);
  return OUT;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`staged in ${stage()}`);
