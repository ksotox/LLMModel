// Profile & settings → Download my collection: one ZIP with a folder per official card, by set,
// holding its official data (card.json), its official picture, its flattened 3D Pop-out picture
// (made by the browser, popout.png) and its Pokémon's 3D model (model.glb).
//
// The pure parts live here (names, the card.json shape, the README), so tests can check them; the
// job and the routes are in app.js next to the card-images ZIP, whose helpers they share.

import { safeName } from './zip.js';

/** The file-safe key of an official card, as used for its picture: "sv02-066", "ja_SV2a-100". */
export const exportKey = (tcgId) => String(tcgId ?? '').replace(/[^\w.-]/g, '_');

/** "<Set name> (<CODE>)/<number> <Name>", unique (case-insensitively) among the names in `used`. */
export function cardFolder(card, used) {
  const set = safeName([card.set_name || 'Other cards', card.set_code ? `(${String(card.set_code).toUpperCase()})` : ''].filter(Boolean).join(' '));
  const base = `${set}/${safeName([card.number, card.name].filter(Boolean).join(' '))}`;
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
  used.add(name.toLowerCase());
  return name;
}

// Stored with each copy but not useful (or private) outside this app.
const INTERNAL = new Set(['user_id', 'scan_token', 'photo_path', 'official_image_path', 'official_image_url', 'deleted_at', 'tcg_id']);

/** One of your copies, as it goes in card.json: what you recorded about it, without app internals. */
export function yourCopy(row) {
  const out = {};
  for (const [k, v] of Object.entries(row ?? {})) {
    if (INTERNAL.has(k) || v === null || v === '' || typeof v === 'object') continue;
    out[k] = v;
  }
  out.has_photo = Boolean(row?.photo_path);
  return out;
}

const SOURCES = { tcgdex: 'TCGdex (tcgdex.dev)', dataset: 'Pokémon TCG dataset (PokemonTCG/pokemon-tcg-data)' };

/** The contents of a card's card.json. `saved` is the server's data/card-data record for the card. */
export function cardJson({ card, saved, copies, files }) {
  return {
    name: card.name,
    tcg_id: card.tcg_id,
    set: { name: card.set_name ?? null, code: card.set_code ? String(card.set_code).toUpperCase() : null, number: card.number ?? null, total: card.set_total ?? null },
    rarity: card.rarity ?? null,
    category: card.category ?? null,
    hp: card.hp ?? null,
    types: card.types ?? null,
    official_data_source: saved?.source ? SOURCES[saved.source] ?? saved.source : null,
    official_data_fetched: saved?.fetched_at ?? null,
    official: saved?.official ?? null,
    model: saved?.model ? { name: saved.model.name, form: saved.model.form, file: saved.model.file, from: saved.model.source } : null,
    files,
    your_copies: copies.map(yourCopy),
  };
}

/** README.txt at the top of the ZIP: what's inside, and what couldn't be included. */
export function readme({ date, cards, pictures, popouts, models, missing }) {
  const lines = [
    `Pokédex — my collection (${date})`,
    '',
    `${cards} card${cards === 1 ? '' : 's'}, one folder each, by set: "Set name (CODE)/number Name/".`,
    'In each folder:',
    '  card.json    the official card data (attacks, abilities, weakness, artist…) and your copies',
    '  official.*   the official card picture',
    '  popout.png   the 3D Pop-out picture, as in the gallery',
    '  model.glb    the Pokémon’s 3D model (opens in Windows 3D Viewer, Blender, or gltf-viewer.donmccurdy.com)',
    '',
    `Included: ${pictures} official pictures, ${popouts} pop-out pictures, ${models} 3D models.`,
    'Official card data from TCGdex or the Pokémon TCG dataset; models from the Pokémon 3D API, the',
    'Pokémon Champions backup (Nostalgia64) or made for this app. For personal use only.',
  ];
  const section = (title, list) => { if (list?.length) lines.push('', `${title} (${list.length}):`, ...list.map((s) => `  - ${s}`)); };
  section('No official picture found', missing.pictures);
  section('No official data found (offline, or the card isn’t in the sources)', missing.data);
  section('No pop-out picture (open Profile & settings on a computer with 3D graphics and prepare again)', missing.popouts);
  section('No 3D model yet (in neither the Pokémon 3D API nor the backup)', missing.models);
  section('Not linked to an official card, so left out (open each one and choose its card)', missing.unlinked);
  return `${lines.join('\r\n')}\r\n`;
}
