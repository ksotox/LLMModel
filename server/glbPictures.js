// A 3D model (binary glTF) with its WebP pictures turned into PNG, for clients that can't read WebP (Unity).
// Everything else in the file (shapes, bones, animations, Draco data) stays byte for byte the same. A card's picture can be turned too.

import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const deflate = promisify(zlib.deflate);
const WEBP = 'EXT_texture_webp';
const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** WebP bytes → { width, height, data } (RGBA). Loaded the first time it is needed. */
async function decodeWebp(bytes) {
  const { default: decode } = await import('@jsquash/webp/decode.js');
  return decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

/** Raw pixels (RGBA) as a PNG file. Alpha is left out when nothing is see-through. */
export async function png({ width, height, data }) {
  let alpha = false;
  for (let i = 3; i < data.length && !alpha; i += 4) alpha = data[i] < 255;
  const n = alpha ? 4 : 3;
  const stride = width * n;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const out = y * (stride + 1) + 1;
    rows[out - 1] = 1; // each byte as the difference from the pixel to its left: smaller, and cheap to undo
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < n; c++) {
        const at = (y * width + x) * 4 + c;
        rows[out + x * n + c] = data[at] - (x ? data[at - 4] : 0);
      }
    }
  }
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, alpha ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', await deflate(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

const isWebp = (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';

/** A picture file's bytes as PNG, or null when it isn't WebP (use the file as it is). */
export async function pngPicture(file, decode = decodeWebp) {
  const bytes = await fs.readFile(file);
  return isWebp(bytes) ? png(await decode(bytes)) : null;
}

/** The model with PNG pictures, or null when it has no WebP ones (use the file as it is). Throws on a broken file. */
export async function withPngPictures(glb, decode = decodeWebp) {
  if (glb.length < 20 || glb.readUInt32LE(0) !== GLB || glb.readUInt32LE(16) !== JSON_CHUNK) throw new Error('Not a binary glTF file');
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, jsonEnd));
  const hasBin = glb.length >= jsonEnd + 8 && glb.readUInt32LE(jsonEnd + 4) === BIN_CHUNK;
  const bin = hasBin ? glb.subarray(jsonEnd + 8, jsonEnd + 8 + glb.readUInt32LE(jsonEnd)) : Buffer.alloc(0);

  const added = [];
  let end = json.buffers?.[0]?.byteLength ?? 0;
  let changed = false;
  for (const image of json.images ?? []) {
    const view = json.bufferViews?.[image.bufferView];
    if (!view) continue;
    const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    if (!isWebp(bytes)) continue;
    const picture = await png(await decode(bytes));
    const start = end + ((4 - (end % 4)) % 4);
    added.push(Buffer.alloc(start - end), picture);
    end = start + picture.length;
    json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: picture.length });
    image.bufferView = json.bufferViews.length - 1;
    image.mimeType = 'image/png';
    changed = true;
  }
  if (!changed) return null;
  for (const texture of json.textures ?? []) {
    const webp = texture.extensions?.[WEBP];
    if (!webp) continue;
    texture.source = webp.source;
    delete texture.extensions[WEBP];
    if (!Object.keys(texture.extensions).length) delete texture.extensions;
  }
  for (const list of ['extensionsUsed', 'extensionsRequired']) {
    if (!json[list]) continue;
    json[list] = json[list].filter((e) => e !== WEBP);
    if (!json[list].length) delete json[list];
  }
  const before = json.buffers[0].byteLength;
  json.buffers[0].byteLength = end;
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const text = pad(Buffer.from(JSON.stringify(json)), ' ');
  const data = pad(Buffer.concat([bin.subarray(0, before), ...added]), 0);
  const head = Buffer.alloc(20);
  [GLB, 2, 28 + text.length + data.length, text.length, JSON_CHUNK].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(data.length, 0);
  binHead.writeUInt32LE(BIN_CHUNK, 4);
  return Buffer.concat([head, text, binHead, data]);
}

const working = new Map(); // file → promise: asked for twice at once, converted once

/** The file to send for a model: itself, or a converted copy kept beside it (png/<n>.glb) while it is newer than the model. */
export function pngModel(file) {
  if (!working.has(file)) working.set(file, convert(file).finally(() => working.delete(file)));
  return working.get(file);
}
async function convert(file) {
  const copy = path.join(path.dirname(file), 'png', path.basename(file));
  const [model, kept] = await Promise.all([fs.stat(file), fs.stat(copy).catch(() => null)]);
  if (kept && kept.mtimeMs >= model.mtimeMs) return copy;
  const glb = await withPngPictures(await fs.readFile(file));
  if (!glb) return file;
  await fs.mkdir(path.dirname(copy), { recursive: true });
  await fs.writeFile(`${copy}.part`, glb);
  await fs.rename(`${copy}.part`, copy);
  return copy;
}
