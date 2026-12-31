// Draws the game's icon: a ball upside down (its coloured half below), its skin a piece of deep space.
//
//   node apps/windows/build/icon.mjs      writes icon.png (1024) and icon.ico (16–256), both kept in the repository
//
// Our own drawing. Small sizes are drawn simpler (thicker band, fewer stars), not just shrunk.

import fs from 'node:fs';
import { createRequire } from 'node:module';

const sharp = createRequire(new URL('../../../package.json', import.meta.url))('sharp');
const here = (name) => new URL(name, import.meta.url);

/** The same stars every time (mulberry32). */
function randomiser(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawing(size) {
  const small = size <= 48;
  const tiny = size <= 24;
  const R = small ? 492 : 470;
  const band = tiny ? 104 : small ? 84 : 58; // the seam
  const button = tiny ? 190 : small ? 172 : 142;
  const random = randomiser(20261231);
  const stars = [];
  const count = tiny ? 0 : small ? 12 : 150;
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2;
    const d = Math.sqrt(random()) * R * 0.95;
    const r = small ? 9 + random() * 7 : 1.6 + random() ** 4 * 7;
    const tint = ['#ffffff', '#ffffff', '#cfe6ff', '#ffe9c9', '#f6d0ff'][Math.floor(random() * 5)];
    stars.push(`<circle cx="${(512 + Math.cos(a) * d).toFixed(1)}" cy="${(512 + Math.sin(a) * d).toFixed(1)}" r="${r.toFixed(1)}" fill="${tint}" opacity="${(0.55 + random() * 0.45).toFixed(2)}"/>`);
  }
  // A few bright stars with a glint.
  const glint = (x, y, s, o = 1) => `<path transform="translate(${x} ${y}) scale(${s})" opacity="${o}" fill="#fff" d="M0-34 C2-8 8-2 34 0 C8 2 2 8 0 34 C-2 8-8 2-34 0 C-8-2-2-8 0-34Z"/>`;
  const glints = small ? '' : glint(300, 720, 1.25) + glint(742, 828, 0.8, 0.9) + glint(690, 262, 0.8, 0.85) + glint(842, 640, 0.55, 0.9) + glint(236, 366, 0.55, 0.8);
  const half = (top) => `M${512 - R} 512 A${R} ${R} 0 0 ${top ? 1 : 0} ${512 + R} 512 Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">
  <defs>
    <radialGradient id="pale" cx="36%" cy="26%" r="85%" gradientUnits="objectBoundingBox">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="#dfe6f7"/><stop offset="1" stop-color="#8b93c4"/></radialGradient>
    <linearGradient id="deep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a1a86"/><stop offset="0.5" stop-color="#1b1558"/><stop offset="1" stop-color="#070a2c"/></linearGradient>
    <radialGradient id="pink"><stop offset="0" stop-color="#ff6fc4" stop-opacity="0.95"/><stop offset="0.45" stop-color="#c43fd0" stop-opacity="0.55"/><stop offset="1" stop-color="#7a2be0" stop-opacity="0"/></radialGradient>
    <radialGradient id="blue"><stop offset="0" stop-color="#6fe9ff" stop-opacity="0.9"/><stop offset="0.5" stop-color="#2f86ff" stop-opacity="0.45"/><stop offset="1" stop-color="#1c3bd6" stop-opacity="0"/></radialGradient>
    <radialGradient id="gold"><stop offset="0" stop-color="#fff3cf" stop-opacity="0.95"/><stop offset="0.4" stop-color="#ffb36b" stop-opacity="0.5"/><stop offset="1" stop-color="#ff7a59" stop-opacity="0"/></radialGradient>
    <radialGradient id="shade" cx="38%" cy="28%" r="78%"><stop offset="0.55" stop-color="#04051c" stop-opacity="0"/><stop offset="1" stop-color="#04051c" stop-opacity="0.72"/></radialGradient>
    <radialGradient id="knob" cx="36%" cy="28%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset="0.6" stop-color="#d9e3f8"/><stop offset="1" stop-color="#97a2d2"/></radialGradient>
    <filter id="cloud" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.0075" numOctaves="5" seed="11" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${small ? 0 : 210}" xChannelSelector="R" yChannelSelector="G"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="16"/></filter>
    <clipPath id="ball"><circle cx="512" cy="512" r="${R}"/></clipPath>
    <clipPath id="lower"><path d="${half(false)}"/></clipPath>
  </defs>
  <g clip-path="url(#ball)">
    <rect width="1024" height="1024" fill="url(#pale)"/>
    ${small ? '' : `<g opacity="0.34" filter="url(#cloud)"><ellipse cx="330" cy="300" rx="300" ry="90" fill="url(#pink)" transform="rotate(-24 330 300)"/><ellipse cx="720" cy="330" rx="280" ry="100" fill="url(#blue)" transform="rotate(16 720 330)"/></g>`}
    <g clip-path="url(#lower)">
      <rect y="500" width="1024" height="524" fill="url(#deep)"/>
      <g filter="url(#cloud)">
        <ellipse cx="300" cy="700" rx="370" ry="190" fill="url(#pink)" transform="rotate(20 300 700)"/>
        <ellipse cx="740" cy="690" rx="350" ry="190" fill="url(#blue)" transform="rotate(-26 740 690)"/>
        <ellipse cx="520" cy="860" rx="330" ry="110" fill="url(#pink)" transform="rotate(-8 520 860)" opacity="0.8"/>
        <ellipse cx="540" cy="770" rx="150" ry="70" fill="url(#gold)" transform="rotate(-14 540 770)"/>
      </g>
      ${stars.join('')}
    </g>
    ${glints}
    <circle cx="512" cy="512" r="${R}" fill="url(#shade)"/>
    <rect y="${512 - band / 2}" width="1024" height="${band}" fill="#080a24"/>
    ${small ? '' : `<rect y="${512 - band / 2}" width="1024" height="4" fill="#fff" opacity="0.35"/><rect y="${512 + band / 2 - 4}" width="1024" height="4" fill="#8fd8ff" opacity="0.4"/>
    <ellipse cx="350" cy="196" rx="150" ry="62" fill="#fff" opacity="0.75" transform="rotate(-32 350 196)" filter="url(#soft)"/>`}
  </g>
  <circle cx="512" cy="512" r="${R - (small ? 14 : 8)}" fill="none" stroke="#080a24" stroke-width="${tiny ? 56 : small ? 40 : 22}"/>
  <circle cx="512" cy="512" r="${button}" fill="#080a24"/>
  <circle cx="512" cy="512" r="${button - (tiny ? 62 : small ? 52 : 40)}" fill="url(#knob)"/>
  ${small ? '' : `<circle cx="512" cy="512" r="64" fill="none" stroke="#5a66a8" stroke-width="7" opacity="0.75"/><circle cx="512" cy="512" r="102" fill="none" stroke="#8fe9ff" stroke-width="5" opacity="0.8"/>`}
</svg>`;
}

const render = (size) => sharp(Buffer.from(drawing(size)), { density: 72 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

/** An .ico holding PNG pictures (Windows Vista and later). */
export function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    head[o] = head[o + 1] = size % 256; // (0 means 256)
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.png)]);
}

const pictures = [];
for (const size of [16, 24, 32, 48, 64, 128, 256]) pictures.push({ size, png: await render(size) });
fs.writeFileSync(here('icon.ico'), ico(pictures));
fs.writeFileSync(here('icon.png'), await render(1024));
console.log(`icon.ico ${fs.statSync(here('icon.ico')).size} bytes, icon.png ${fs.statSync(here('icon.png')).size} bytes`);
