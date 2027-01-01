// Unity gives every file an id, kept beside it in <file>.meta; without one it makes its own on each PC, and
// what points at the file by id breaks. Run after adding files to the Unity project outside Unity:
//   node scripts/unity-metas.mjs
// Existing .meta files are never changed. The tests check that none is missing or left over.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT = fileURLToPath(new URL('../unity/Anthropomorphic/', import.meta.url));
/** Says that a picture is one; how it is read is up to Assets/Editor/ImportRules.cs. */
const PICTURE = 'TextureImporter:\n  serializedVersion: 13\n';
const FOLDERS = ['Assets', 'Packages/com.anthropomorphic.rules'];

/** Every file and folder Unity gives an id to, as paths in the project. (Assets/Generated is made on each PC.) */
export function assets(project = PROJECT) {
  const found = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(path.join(project, folder), { withFileTypes: true })) {
      const at = `${folder}/${entry.name}`;
      if (entry.name.startsWith('.') || entry.name.endsWith('~') || entry.name.endsWith('.meta') || at === 'Assets/Generated') continue;
      found.push({ path: at, folder: entry.isDirectory() });
      if (entry.isDirectory()) walk(at);
    }
  };
  FOLDERS.forEach(walk);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { path: at, folder } of assets()) {
    const meta = path.join(PROJECT, `${at}.meta`);
    if (fs.existsSync(meta)) continue;
    const guid = crypto.createHash('md5').update(`Anthropomorphic/${at}`).digest('hex');
    fs.writeFileSync(meta, `fileFormatVersion: 2\nguid: ${guid}\n${folder ? 'folderAsset: yes\n' : ''}${at.endsWith('.png') ? PICTURE : ''}`);
    console.log(at);
  }
}
