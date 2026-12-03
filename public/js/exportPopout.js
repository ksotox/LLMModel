// The flattened 3D Pop-out picture of each card, for Profile & settings → Download my collection.
// It's the gallery tile (css/pokemon-popout.css) drawn on one transparent PNG: the glow, the
// pedestal and sparkles, the tilted card and the Pokémon's 3D model stepping out of it, or the
// card's diorama / prepared scene. Drawn here (the server has no 3D graphics) and sent to the server,
// with the "recipe" it was drawn from, so a picture is drawn again only when what it shows changes.
// Pure helpers at the top (no DOM), so tests can import them.

import { api } from './api.js';
import { artworkForCard, hasPokemon } from './pokemon-popout.js';

const VERSION = 1; // raise when the drawing changes, so every picture is drawn again

// Each glow colour, as the tiles' --pfx (css/pokemon-popout.css).
export const GLOW = {
  holo: [139, 93, 246], fire: [255, 136, 41], water: [64, 189, 255], poison: [192, 65, 245], grass: [95, 229, 135],
  electric: [255, 222, 70], dark: [123, 104, 172], fighting: [230, 120, 70], metal: [170, 185, 205], dragon: [214, 170, 60],
};

// The tile's picture area (1 : 1.06), four times a gallery tile's CSS pixels, with room around it
// for what stands out of the tile (the model and scenes are drawn a little larger than it).
const K = 4; // CSS px → picture px
const TW = 960;
const TH = 1018;
const PAD_X = 64;
const PAD_Y = 72;
export const SIZE = { width: TW + 2 * PAD_X, height: TH + 2 * PAD_Y };

/** The card picture to draw: a same-origin address, so the drawing can be saved. */
export function faceUrl(card) {
  const url = String(card.official_url ?? '');
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  return card.tcg_id ? `/api/catalog/cards/${encodeURIComponent(card.tcg_id)}/scan-image` : null;
}

/**
 * What a card's picture shows, as in the gallery: its diorama or prepared scene; else its card face
 * (or prepared background) with the prepared Pokémon cut-out, or its 3D model's picture (`modelKey`).
 */
export function popoutRecipe(card, { diorama = null, modelKey = null } = {}) {
  const art = diorama ? { ...artworkForCard(card), scene: diorama } : artworkForCard(card);
  if (art.scene) return { effect: art.effect, scene: art.scene };
  return {
    effect: art.effect,
    face: art.background || faceUrl(card),
    foreground: art.foreground || null,
    model: !art.foreground && hasPokemon(card) ? modelKey : null,
  };
}

/** The recipe as the text stored with the picture. */
export const recipeText = (recipe) => `v${VERSION}:${JSON.stringify(recipe)}`;

/** Whether the card needs its 3D model's picture (no diorama, scene or prepared cut-out). */
export const wantsModel = (card, diorama) => !diorama && !artworkForCard(card).scene && !artworkForCard(card).foreground && hasPokemon(card);

// ---- drawing (browser only) ---------------------------------------------------------------

async function loadImage(src) {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  return img;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** `img` scaled to fit inside w × h (object-fit: contain), centred on (cx, cy). */
function drawContain(ctx, img, cx, cy, w, h) {
  const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
}

/** The card, rounded and turned a little (rotateY(-5deg) in perspective 650px), on its own canvas. */
function tiltedCard(img, w, h) {
  const flat = canvas(w, h);
  const f = flat.getContext('2d');
  f.beginPath();
  f.roundRect(0, 0, w, h, 11 * K);
  f.clip();
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight); // object-fit: cover
  f.drawImage(img, (w - img.naturalWidth * s) / 2, (h - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
  // Strip by strip: the right edge comes towards you, so it's drawn a little taller and wider.
  const p = 650 * K;
  const sin = Math.sin((5 * Math.PI) / 180);
  const cos = Math.cos((5 * Math.PI) / 180);
  const out = canvas(w * 1.08, h * 1.08);
  const o = out.getContext('2d');
  const step = 2;
  for (let x = 0; x < w; x += step) {
    const at = (lx) => { const s2 = p / (p - lx * sin); return { x: lx * cos * s2, s: s2 }; };
    const a = at(x - w / 2);
    const b = at(Math.min(x + step, w) - w / 2);
    const dh = h * a.s;
    o.drawImage(flat, x, 0, Math.min(step, w - x), h, out.width / 2 + a.x, out.height / 2 - dh / 2, b.x - a.x + 0.6, dh);
  }
  return out;
}

/**
 * Draw one picture. `recipe` from popoutRecipe; `modelUrl` is the model picture's address
 * (popoutRender.js) when the recipe has a model. Resolves to a PNG Blob.
 */
export async function drawPopout(recipe, modelUrl = null) {
  const out = canvas(SIZE.width, SIZE.height);
  const ctx = out.getContext('2d');
  ctx.translate(PAD_X, PAD_Y); // from here on, the tile's own coordinates (0…TW, 0…TH)
  const [r, g, b] = GLOW[recipe.effect] ?? GLOW.holo;
  const glow = (a) => `rgba(${r},${g},${b},${a})`;

  // The aura: a soft ellipse of the glow colour behind everything.
  ctx.save();
  ctx.filter = `blur(${15 * K}px)`;
  const ax = TW * 0.5;
  const ay = TH * (1 - 0.08 - 0.33);
  ctx.translate(ax, ay);
  ctx.scale(1, 0.33 / 0.45 * (TH / TW));
  const aura = ctx.createRadialGradient(0, 0, 0, 0, 0, TW * 0.45);
  aura.addColorStop(0, glow(0.29));
  aura.addColorStop(0.48, glow(0.09));
  aura.addColorStop(0.73, glow(0));
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, TW * 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (recipe.scene) {
    const scene = await loadImage(recipe.scene);
    ctx.save();
    ctx.shadowColor = 'rgba(31,23,66,.08)';
    ctx.shadowOffsetY = 11 * K;
    ctx.shadowBlur = 9 * K;
    drawContain(ctx, scene, TW / 2, TH / 2 - TH * 0.011, TW * 1.11, TH * 1.1);
    ctx.restore();
  } else {
    // The pedestal: a glowing disc, seen a little from above.
    ctx.save();
    const py = TH * (1 - 0.03 - 0.03);
    const ry = TH * 0.03 * Math.cos((22 * Math.PI) / 180);
    const ped = ctx.createLinearGradient(0, py - ry, 0, py + ry);
    ped.addColorStop(0.03, '#fff');
    ped.addColorStop(0.3, glow(0.9));
    ped.addColorStop(0.55, '#fff');
    ped.addColorStop(0.85, glow(0.48));
    ctx.shadowColor = glow(0.7);
    ctx.shadowBlur = 19 * K;
    ctx.fillStyle = ped;
    ctx.beginPath();
    ctx.ellipse(TW / 2, py, TW * 0.41, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // The sparkles.
    ctx.save();
    ctx.shadowColor = glow(0.8);
    ctx.shadowBlur = 5 * K;
    for (const [x, y, rad, colour] of [[0.09, 0.28, 1.6, glow(0.85)], [0.93, 0.35, 2.4, glow(0.8)], [0.14, 0.7, 3, glow(0.6)], [0.9, 0.68, 2.4, 'rgba(255,255,255,.93)']]) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(TW * x, TH * y, rad * K, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // The card, turned a little, with its shadow.
    if (recipe.face) {
      const face = await loadImage(recipe.face);
      const h = TH * 0.84;
      const card = tiltedCard(face, h * (63 / 88), h);
      ctx.save();
      ctx.shadowColor = 'rgba(38,31,72,.28)';
      ctx.shadowOffsetY = 17 * K;
      ctx.shadowBlur = 10 * K;
      ctx.drawImage(card, TW / 2 - card.width / 2, TH / 2 - card.height / 2 - h * 0.01);
      ctx.restore();
    }
    // The Pokémon: a prepared cut-out, or its 3D model's picture, standing out of the card.
    const subject = recipe.foreground || (recipe.model && modelUrl);
    if (subject) {
      const img = await loadImage(subject);
      const scale = recipe.foreground ? 1.09 : 1.06;
      const lift = recipe.foreground ? 0.03 : 0.02;
      // Two shadows (a drop shadow, then the coloured glow): the first on its own canvas.
      const layer = canvas(out.width, out.height);
      const l = layer.getContext('2d');
      l.translate(PAD_X, PAD_Y);
      l.shadowColor = 'rgba(36,32,55,.32)';
      l.shadowOffsetY = 10 * K;
      l.shadowBlur = 8 * K;
      drawContain(l, img, TW / 2, TH / 2 - TH * lift, TW * scale, TH * scale);
      ctx.save();
      ctx.resetTransform();
      if (!recipe.foreground) {
        ctx.shadowColor = glow(0.45);
        ctx.shadowBlur = 10 * K;
      }
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    }
  }
  return new Promise((resolve, reject) => out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the picture'))), 'image/png'));
}

/**
 * Draw and send the picture of every prepared card whose picture is missing or out of date.
 * `items` are the export job's ({ key, card, popout }); `onProgress(done, total)` after each one.
 */
export async function makePopouts(items, { onProgress = () => {} } = {}) {
  const [{ dioramaUrl, refreshDioramas }, { modelInfoFor, modelPictureUrl }] = await Promise.all([import('./dioramas.js'), import('./popoutRender.js')]);
  await refreshDioramas();
  let made = 0;
  let failed = 0;
  let done = 0;
  for (const item of items) {
    try {
      const { card } = item;
      const diorama = dioramaUrl(card);
      const m = wantsModel(card, diorama) ? await modelInfoFor(card) : null;
      let recipe = popoutRecipe(card, { diorama, modelKey: m ? `${m.form}/${m.id}` : null });
      if (recipe.scene || recipe.face) {
        if (item.popout !== recipeText(recipe)) {
          const modelUrl = recipe.model ? await modelPictureUrl(m) : null;
          if (recipe.model && !modelUrl) recipe = { ...recipe, model: null }; // no 3D graphics here: the card alone, drawn again elsewhere
          const text = recipeText(recipe);
          if (item.popout !== text) {
            await api.saveExportPopout(item.key, await drawPopout(recipe, modelUrl), text);
            item.popout = text;
            made++;
          }
        }
      } else failed++; // no picture of the card at all
    } catch (err) {
      console.warn(`Pop-out picture for ${item.name}:`, err?.message ?? err);
      failed++;
    }
    onProgress(++done, items.length);
  }
  return { made, failed };
}
