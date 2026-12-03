// 3D models for PokéBattles, from the open-source Pokémon 3D API (github.com/Pokemon-3D-api).
//
// Its model list (MergedOpt.json) maps each National Pokédex number to its forms (regular, shiny,
// mega, gmax, regional…) and a .glb file on GitHub. The list is cached for a day in memory and
// kept on disk so it works offline. Models are downloaded on first use, checked (glTF, ≤ 20 MB)
// and cached under data/models3d, then served by this app — only files the list names, and only
// from the Pokémon 3D API's own GitHub address, are ever downloaded.
//
// Backup: when the Pokémon 3D API lists a model but doesn't have the file (404, mostly the newest
// Pokémon), the same Pokémon and form is looked for in Nostalgia64's "Pokémon Champions" catalogue
// (MODELS3D_BACKUP_URL; empty turns it off). Its sitemap says which Pokémon it has; the Pokémon's
// page gives its game id (checked against the Pokédex number) and its .glb on Nostalgia64's CDN.
// Backup files are kept apart, in data/models3d/backup/<form>/<file>, and served at the same address
// as the file they stand in for. Files missing from the API are remembered (missing.json) for a week.
//
// Made here: models neither source has are built for this app in Blender (tools/blender/*.py) and
// shipped in public/assets/models3d/<form>/<file>; they're used only when neither source's copy is on disk.
//
// The models are © Nintendo / Creatures / GAME FREAK, shared by non-commercial fan projects; they
// are downloaded for personal use and never stored in this repository (only the ones made here are).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_INDEX_URL = 'https://raw.githubusercontent.com/Pokemon-3D-api/api-server/main/server/json/MergedOpt.json';
export const DEFAULT_ASSET_PREFIX = 'https://raw.githubusercontent.com/Pokemon-3D-api/';
export const DEFAULT_BACKUP_URL = 'https://www.nostalgia64.com/assets/pokemon-champions/models/';
export const DEFAULT_BACKUP_FILES = 'https://cdn.nostalgia64.xyz/assets/pokemon-champions/models/';
const MISSING_FOR = 7 * DAY; // ask the Pokémon 3D API again for a missing file after a week
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_MODEL_BYTES = 20 * 1024 * 1024; // the largest in the list (Zygarde, Lugia) are 15–16 MB
const MODEL_PATH = /\/models\/opt\/([A-Za-z][\w-]{0,30})\/([\w-]{1,60}\.glb)$/;

// Words on cards that aren't part of the Pokémon's name.
const SUFFIXES = /\s+(ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.?\s?X|Prime|LEGEND|δ|☆|◇|Star|Prism Star)$/;
const PREFIXES = /^(Mega|M|Dark|Light|Radiant|Shining|Alolan|Galarian|Hisuian|Paldean|Team Rocket's|Rocket's|Shadow|Ancient|Origin Forme?)\s+/i;
const OWNER = /^[A-Z][\w.]*(?:\s[A-Z][\w.]*)?['’]s\s+/; // "Misty's Psyduck", "Lt. Surge's Raichu"

export function cleanName(name) {
  let s = String(name ?? '').normalize('NFKC').trim();
  for (let i = 0; i < 4; i++) {
    const before = s;
    s = s.replace(SUFFIXES, '').replace(OWNER, '').replace(PREFIXES, '').trim();
    if (s === before) break;
  }
  return s.toLowerCase();
}

/** The backup catalogue's page name for a form: "Shiny Mr. Mime" → "mr-mime-shiny", "Mega Charizard X" → "mega-charizard-x". */
export function backupSlug(name) {
  let s = String(name ?? '').trim();
  const shiny = /^shiny\s+/i.test(s);
  if (shiny) s = s.replace(/^shiny\s+/i, '');
  s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'.]/g, '').replace(/♀/g, '-f').replace(/♂/g, '-m')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s && (shiny ? `${s}-shiny` : s);
}

/** Which form fits the card best: "Mega …" → mega, "Alolan …" → alolan, VMAX → gmax, shiny rarities → shiny. */
export function preferredForm(card, forms) {
  const name = String(card?.name ?? '');
  const shiny = /shiny|radiant/i.test(String(card?.rarity ?? '')) || /^shining\s/i.test(name);
  const wants = [];
  if (/^(mega|m)\s/i.test(name)) wants.push(shiny ? 'megaShiny' : 'mega', 'mega');
  if (/^alolan\s/i.test(name)) wants.push('alolan');
  if (/^galarian\s/i.test(name)) wants.push('galar');
  if (/^hisuian\s/i.test(name)) wants.push('hisuian');
  if (/\bvmax\b/i.test(name)) wants.push('gmax');
  if (shiny) wants.push('shiny');
  wants.push('regular');
  const have = new Set(forms.map((f) => f.form));
  return wants.find((w) => have.has(w)) ?? forms[0]?.form ?? null;
}

export class Models3D {
  constructor({
    dataDir, indexUrl = process.env.MODELS3D_INDEX_URL || DEFAULT_INDEX_URL, assetPrefix = process.env.MODELS3D_ASSET_PREFIX || DEFAULT_ASSET_PREFIX,
    backupUrl = process.env.MODELS3D_BACKUP_URL ?? DEFAULT_BACKUP_URL, backupFiles = process.env.MODELS3D_BACKUP_FILES || DEFAULT_BACKUP_FILES,
    bundledDir = fileURLToPath(new URL('../public/assets/models3d/', import.meta.url)),
    fetchImpl = globalThis.fetch, timeoutMs = 20000,
  } = {}) {
    this.dir = path.resolve(dataDir, 'models3d');
    this.bundledDir = bundledDir ? path.resolve(bundledDir) : null; // models made for this app
    this.indexUrl = indexUrl;
    this.assetPrefix = assetPrefix;
    this.backupUrl = backupUrl ? String(backupUrl).replace(/\/?$/, '/') : ''; // '' = no backup
    this.backupFiles = backupFiles;
    this.backupSlugs = null; // { at, slugs: Set }
    this.backupPagesPending = null;
    this.missing = null; // { 'regular/918.glb': when the API answered 404 }
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.loaded = null; // { at, byId: Map, byFile: Map, byName: Map }
    this.pending = new Map();
  }

  #build(json) {
    const byId = new Map();
    const byFile = new Map();
    const byName = new Map();
    for (const p of Array.isArray(json?.pokemon) ? json.pokemon : []) {
      const id = Number(p?.id);
      if (!Number.isInteger(id) || id < 1) continue;
      const forms = [];
      for (const f of Array.isArray(p.forms) ? p.forms : []) {
        const url = String(f?.model ?? '');
        const m = url.match(MODEL_PATH);
        if (!m || !url.startsWith(this.assetPrefix)) continue;
        const [, form, file] = m;
        const key = `${form}/${file}`;
        if (byFile.has(key) && byFile.get(key).id !== id) continue;
        byFile.set(key, { id, url, name: String(f.name ?? '') });
        forms.push({ form, name: String(f.name ?? '').slice(0, 60), file, url: `/api/battles/models/${form}/${file}` });
        if (form === 'regular') byName.set(cleanName(f.name), id);
      }
      if (forms.length) byId.set(id, forms);
    }
    return { byId, byFile, byName };
  }

  /** The model list (memory → network → the copy on disk). */
  async index() {
    if (this.loaded && Date.now() - this.loaded.at < DAY) return this.loaded;
    const disk = path.join(this.dir, 'index.json');
    try {
      const res = await this.fetch(this.indexUrl, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) throw new Error(`model list responded ${res.status}`);
      const text = await res.text();
      const built = this.#build(JSON.parse(text));
      if (!built.byId.size) throw new Error('empty model list');
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(`${disk}.tmp`, text);
      fs.renameSync(`${disk}.tmp`, disk);
      this.loaded = { at: Date.now(), ...built };
    } catch (err) {
      if (!this.loaded) {
        try {
          this.loaded = { at: Date.now() - DAY + 10 * 60 * 1000, ...this.#build(JSON.parse(fs.readFileSync(disk, 'utf8'))) }; // retry online in 10 min
        } catch {
          throw new Error(`The 3D model list isn't available (${err.message})`);
        }
      }
    }
    return this.loaded;
  }

  /** The forms for a card: by its Pokédex number, else by its (English) name. */
  async forCard(card, dexIds = []) {
    let idx;
    try { idx = await this.index(); } catch { return { dexId: dexIds[0] ?? null, forms: [], default: null, available: false }; }
    const dexId = dexIds.find((d) => idx.byId.has(d)) ?? idx.byName.get(cleanName(card.name)) ?? dexIds[0] ?? null;
    const forms = (dexId && idx.byId.get(dexId)) || [];
    return { dexId, forms, default: preferredForm(card, forms), available: forms.length > 0 };
  }

  /** The model file on disk, from the Pokémon 3D API, the backup or made for this app, or null (no network). */
  localPath(form, file) {
    if (!/^[A-Za-z][\w-]{0,30}$/.test(form) || !/^[\w-]{1,60}\.glb$/.test(file)) return null;
    const places = [path.join(this.dir, form, file), path.join(this.dir, 'backup', form, file)];
    if (this.bundledDir) places.push(path.join(this.bundledDir, form, file));
    return places.find((f) => fs.existsSync(f)) ?? null;
  }

  /** Whether a model file is already downloaded (no network). */
  has(form, file) {
    return this.localPath(form, file) !== null;
  }

  /** Whether a downloaded file came from the backup catalogue. */
  isBackup(local) {
    return path.relative(this.dir, local).split(path.sep)[0] === 'backup';
  }

  /** Whether a file is one made for this app (shipped with it). */
  isBundled(local) {
    if (!this.bundledDir) return false;
    const rel = path.relative(this.bundledDir, local);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); // (another drive on Windows: absolute)
  }

  /**
   * The local path of a model file, downloading it once if needed. Only files the model list
   * names are allowed. Throws an error with `status` for the route.
   */
  async file(form, file) {
    const ready = this.localPath(form, file); // on disk already (or made for this app): no model list needed
    if (ready) return ready;
    const idx = await this.index();
    const entry = idx.byFile.get(`${form}/${file}`);
    if (!entry || !/^[A-Za-z][\w-]{0,30}$/.test(form) || !/^[\w-]{1,60}\.glb$/.test(file)) {
      throw Object.assign(new Error('No such model'), { status: 404 });
    }
    const key = `${form}/${file}`;
    if (!this.pending.has(key)) {
      this.pending.set(key, this.#fetchEither(key, entry, path.join(this.dir, form, file), path.join(this.dir, 'backup', form, file))
        .finally(() => this.pending.delete(key)));
    }
    return this.pending.get(key);
  }

  /** The Pokémon 3D API's file; when it doesn't have it (404), the backup catalogue's. */
  async #fetchEither(key, entry, local, backup) {
    if (!this.#isMissing(key)) {
      try {
        await this.#download(entry.url, local, this.assetPrefix);
        return local;
      } catch (err) {
        if (err.status !== 404) throw err;
        this.#markMissing(key);
      }
    }
    const url = await this.#backupFileUrl(entry);
    if (!url) throw Object.assign(new Error(`No 3D model of ${entry.name || 'this Pokémon'} yet (not in the Pokémon 3D API or the backup)`), { status: 404, unavailable: true });
    await this.#download(url, backup, this.backupFiles);
    return backup;
  }

  #missingFile() { return path.join(this.dir, 'missing.json'); }

  #isMissing(key) {
    if (!this.missing) {
      try { this.missing = JSON.parse(fs.readFileSync(this.#missingFile(), 'utf8')) ?? {}; } catch { this.missing = {}; }
    }
    return Date.now() - (Number(this.missing[key]) || 0) < MISSING_FOR;
  }

  #markMissing(key) {
    this.#isMissing(key); // loads the list
    this.missing[key] = Date.now();
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(`${this.#missingFile()}.tmp`, JSON.stringify(this.missing));
      fs.renameSync(`${this.#missingFile()}.tmp`, this.#missingFile());
    } catch { /* remembered in memory */ }
  }

  async #text(url, max) {
    let res;
    try {
      res = await this.fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw Object.assign(new Error('Couldn’t reach the backup 3D model catalogue (offline?)'), { status: 503 });
    }
    if (res.status === 404) return null;
    if (!res.ok) throw Object.assign(new Error(`The backup 3D model catalogue responded ${res.status}`), { status: 502 });
    const text = await res.text();
    return text.length > max ? null : text;
  }

  /** The Pokémon the backup catalogue has (its page names), from its sitemap: a day in memory, kept on disk. */
  async #backupPages() {
    if (this.backupSlugs && Date.now() - this.backupSlugs.at < DAY) return this.backupSlugs.slugs;
    // Lookups at the same moment (a collection download runs 4 at a time) share one sitemap request.
    this.backupPagesPending ??= this.#loadBackupPages().finally(() => { this.backupPagesPending = null; });
    return this.backupPagesPending;
  }

  async #loadBackupPages() {
    const disk = path.join(this.dir, 'backup-pages.json');
    const { origin, pathname } = new URL(this.backupUrl);
    try {
      const xml = await this.#text(`${origin}/sitemap.xml`, 8 * MAX_PAGE_BYTES);
      const escaped = pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const slugs = new Set([...String(xml ?? '').matchAll(new RegExp(`${escaped}([a-z0-9-]{1,80})/`, 'g'))].map((m) => m[1]));
      if (!slugs.size) throw new Error('empty');
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(disk, JSON.stringify([...slugs]));
      this.backupSlugs = { at: Date.now(), slugs };
    } catch (err) {
      if (!this.backupSlugs) {
        try {
          this.backupSlugs = { at: Date.now() - DAY + 10 * 60 * 1000, slugs: new Set(JSON.parse(fs.readFileSync(disk, 'utf8'))) };
        } catch {
          throw Object.assign(new Error(`The backup 3D model catalogue isn’t available (${err.message})`), { status: err.status ?? 503 });
        }
      }
    }
    return this.backupSlugs.slugs;
  }

  /** The backup .glb for a form the Pokémon 3D API lacks, or null. Its page must name the same Pokédex number. */
  async #backupFileUrl(entry) {
    if (!this.backupUrl) return null;
    const slug = backupSlug(entry.name);
    if (!slug || !(await this.#backupPages()).has(slug)) return null;
    const page = await this.#text(`${this.backupUrl}${slug}/`, MAX_PAGE_BYTES);
    const game = page?.match(/data-download-model-id="[a-z]+-pm(\d{4})-/);
    if (!game || Number(game[1]) !== entry.id) return null;
    const escaped = this.backupFiles.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const url = page.match(new RegExp(`${escaped}[\\w%().-]{1,120}\\.glb`))?.[0];
    return url && !url.includes('..') ? url : null;
  }

  async #download(url, local, prefix) {
    if (!url.startsWith(prefix)) throw Object.assign(new Error('Model address not allowed'), { status: 404 });
    let res;
    try {
      res = await this.fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw Object.assign(new Error('Couldn’t download the 3D model (offline?)'), { status: 503 });
    }
    if (!res.ok) throw Object.assign(new Error(`The 3D model isn’t available (${res.status})`), { status: res.status === 404 ? 404 : 502 });
    const declared = Number(res.headers.get('content-length'));
    if (declared > MAX_MODEL_BYTES) throw Object.assign(new Error('The 3D model is too large'), { status: 502 });
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_MODEL_BYTES) throw Object.assign(new Error('The 3D model is too large'), { status: 502 });
    if (buf.length < 20 || buf.toString('latin1', 0, 4) !== 'glTF') {
      throw Object.assign(new Error('That download isn’t a 3D model'), { status: 502 });
    }
    fs.mkdirSync(path.dirname(local), { recursive: true });
    const tmp = `${local}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, local);
  }
}
