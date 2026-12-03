// A small ZIP writer (stored, no compression: the files are images, already compressed), streamed
// one file at a time so a big collection never sits in memory. No ZIP64: up to 65 535 files and 4 GB.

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

/** Whether these files (each { name, file }) fit in one ZIP; throws an Error with status 413 if not. */
export function checkZipSize(entries) {
  let total = 22;
  for (const e of entries) total += 30 + 46 + 2 * Buffer.byteLength(e.name) + fs.statSync(e.file).size;
  if (entries.length > 0xffff || total > MAX) throw Object.assign(new Error('Too many images for one ZIP (over 4 GB)'), { status: 413 });
  return total;
}

/**
 * Write a ZIP of `entries` ({ name: path inside the ZIP, file: path on disk }) to a writable stream.
 * Resolves when the last byte is handed to the stream (it isn't ended).
 */
export async function writeZip(out, entries) {
  const write = (buf) => new Promise((resolve, reject) => {
    if (out.destroyed) return reject(new Error('The download was cancelled'));
    if (out.write(buf)) resolve();
    else { out.once('drain', resolve); out.once('close', resolve); }
  });
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const data = await fs.promises.readFile(entry.file);
    const name = Buffer.from(entry.name, 'utf8');
    const crc = zlib.crc32(data);
    const { time, date } = dosTime(fs.statSync(entry.file).mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names in UTF-8
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4); // made by
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(0, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42); // (extra, comment, disk, attributes: 0)
    central.push(head, name);
    await write(Buffer.concat([local, name]));
    await write(data);
    offset += local.length + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  await write(Buffer.concat([dir, end]));
}
