// A small ZIP writer (stored, no compression: the files are images and models, already compressed),
// streamed one file at a time so a big collection never sits in memory. Past 4 GB or 65 535 files it
// switches to ZIP64 (a whole-collection download copies each Pokémon's model into every card's folder).

import fs from 'node:fs';
import zlib from 'node:zlib';

const MAX = 0xffffffff;

/** A file-safe name part: no path separators, reserved characters or control characters. */
export function safeName(text, max = 80) {
  const clean = String(text ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/\s+/g, ' ').trim()
    .replace(/^\.+/, '').replace(/[. ]+$/, '');
  return [...clean].slice(0, max).join('') || '_';
}

function dosTime(date) {
  const d = date.getFullYear() < 1980 ? new Date(1980, 0, 1) : date;
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** The bytes of one entry ({ name, file } on disk, or { name, data } made in memory). */
const sizeOf = (e) => (e.data != null ? Buffer.byteLength(e.data) : fs.statSync(e.file).size);

/**
 * Where everything goes: each entry's offset, whether its central record needs the ZIP64 offset,
 * and whether the end needs the ZIP64 records. `limit` / `countLimit` are lowered by tests only.
 */
function layout(entries, { limit = MAX, countLimit = 0xffff } = {}) {
  let offset = 0;
  let dirSize = 0;
  const parts = entries.map((e) => {
    const size = sizeOf(e);
    if (size >= MAX) throw Object.assign(new Error(`${e.name} is too big for a ZIP`), { status: 413 });
    const nameLen = Buffer.byteLength(e.name);
    const part = { size, offset, far: offset >= limit };
    offset += 30 + nameLen + (part.far ? 20 : 0) + size;
    dirSize += 46 + nameLen + (part.far ? 12 : 0);
    return part;
  });
  const big = entries.length >= countLimit || offset >= limit || dirSize >= limit;
  return { parts, dirStart: offset, dirSize, big, total: offset + dirSize + (big ? 56 + 20 : 0) + 22, limit };
}

/** The exact size of the ZIP of these entries (for Content-Length). */
export function zipSize(entries, opts) {
  return layout(entries, opts).total;
}

/** @deprecated name kept for callers: the ZIP's size (ZIP64 removes the old 4 GB limit). */
export const checkZipSize = zipSize;

/**
 * Write a ZIP of `entries` ({ name: path inside the ZIP, file: path on disk } or { name, data }) to a
 * writable stream. Resolves when the last byte is handed to the stream (it isn't ended).
 */
export async function writeZip(out, entries, opts) {
  const write = (buf) => new Promise((resolve, reject) => {
    if (out.destroyed) return reject(new Error('The download was cancelled'));
    if (out.write(buf)) resolve();
    else { out.once('drain', resolve); out.once('close', resolve); }
  });
  const { parts, dirStart, dirSize, big, limit } = layout(entries, opts);
  const central = [];
  for (const [i, entry] of entries.entries()) {
    const { offset, far } = parts[i];
    const data = entry.data != null ? Buffer.from(entry.data) : await fs.promises.readFile(entry.file);
    const name = Buffer.from(entry.name, 'utf8');
    const crc = zlib.crc32(data);
    const { time, date } = dosTime(entry.data != null ? new Date() : fs.statSync(entry.file).mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(far ? 45 : 20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names in UTF-8
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(far ? MAX : data.length, 18);
    local.writeUInt32LE(far ? MAX : data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(far ? 20 : 0, 28);
    // Past the limit, the local header gets a ZIP64 extra too (its sizes), so it matches the central one.
    const localExtra = Buffer.alloc(far ? 20 : 0);
    if (far) {
      localExtra.writeUInt16LE(0x0001, 0);
      localExtra.writeUInt16LE(16, 2);
      localExtra.writeBigUInt64LE(BigInt(data.length), 4);
      localExtra.writeBigUInt64LE(BigInt(data.length), 12);
    }
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4); // made by
    head.writeUInt16LE(far ? 45 : 20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(0, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt16LE(far ? 12 : 0, 30); // (comment, disk, attributes: 0)
    head.writeUInt32LE(far ? MAX : offset, 42);
    central.push(head, name);
    if (far) { // ZIP64 extra field: just the offset, the one value that didn't fit
      const extra = Buffer.alloc(12);
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(8, 2);
      extra.writeBigUInt64LE(BigInt(offset), 4);
      central.push(extra);
    }
    await write(Buffer.concat([local, name, localExtra]));
    await write(data);
  }
  const tail = [Buffer.concat(central)];
  if (big) {
    const rec = Buffer.alloc(56);
    rec.writeUInt32LE(0x06064b50, 0);
    rec.writeBigUInt64LE(44n, 4);
    rec.writeUInt16LE(45, 12);
    rec.writeUInt16LE(45, 14);
    rec.writeBigUInt64LE(BigInt(entries.length), 24);
    rec.writeBigUInt64LE(BigInt(entries.length), 32);
    rec.writeBigUInt64LE(BigInt(dirSize), 40);
    rec.writeBigUInt64LE(BigInt(dirStart), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(dirStart + dirSize), 8);
    locator.writeUInt32LE(1, 16);
    tail.push(rec, locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  const count = big ? 0xffff : entries.length;
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(big && dirSize >= limit ? MAX : dirSize, 12);
  end.writeUInt32LE(big ? MAX : dirStart, 16);
  tail.push(end);
  await write(Buffer.concat(tail));
}
