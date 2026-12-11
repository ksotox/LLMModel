// The owner's edits to the Sanctuary's map (✎ Edit map, public/js/sanctuary/forge.js). The nature is
// generated in the browser from a seed; this keeps only the owner's changes on top of it
// (public/js/sanctuary/mapEdits.js describes the document) in <data>/maps/sanctuary.json, with the 20
// saves before it in <data>/maps/history/ to go back to. Everyone signed in reads it (they all see the
// owner's map); only the owner saves.

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { emptyMap, MAP_LIMITS, placeable } from '../public/js/sanctuary/mapEdits.js';

const MANIFEST = new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url);
/** Saves kept to go back to. */
export const KEEP_VERSIONS = 20;

const error = (status, message) => Object.assign(new Error(message), { status, expose: true });

/** The pack's placeable models (model → role), from its manifest. */
export function natureModels(file = MANIFEST) {
  try {
    return placeable(JSON.parse(fs.readFileSync(file, 'utf8')).roles);
  } catch {
    return new Map();
  }
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const inside = (x, z) => Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z) <= MAP_LIMITS.radius;

/**
 * A map document as sent by the editor, checked: { removed, added } with only known models, spots inside
 * the map, sizes in range and not too many. Returns the clean lists, or throws a 400 saying what's wrong.
 */
export function validSanctuaryMap(body, models) {
  const removed = Array.isArray(body?.removed) ? body.removed : null;
  const added = Array.isArray(body?.added) ? body.added : null;
  if (!removed || !added) throw error(400, 'The map edits are missing');
  if (removed.length > MAP_LIMITS.removed || added.length > MAP_LIMITS.added) {
    throw error(400, `Too many changes: at most ${MAP_LIMITS.added} placed and ${MAP_LIMITS.removed} removed pieces`);
  }
  const cleanRemoved = removed.map((r) => {
    const x = num(r?.x);
    const z = num(r?.z);
    if (!models.has(r?.model) || !inside(x, z)) throw error(400, 'A removed piece is not one of the map’s');
    return { model: r.model, x, z };
  });
  const ids = new Set();
  const cleanAdded = added.map((a) => {
    const x = num(a?.x);
    const z = num(a?.z);
    const scale = num(a?.scale);
    const turn = num(a?.turn);
    const id = String(a?.id ?? '');
    if (!models.has(a?.model)) throw error(400, `Unknown piece: ${String(a?.model).slice(0, 40)}`);
    if (!inside(x, z)) throw error(400, 'A piece is outside the map');
    if (!(scale >= MAP_LIMITS.scaleMin && scale <= MAP_LIMITS.scaleMax) || !Number.isFinite(turn)) throw error(400, 'A piece has a size or turn out of range');
    if (!/^a\d{1,6}$/.test(id) || ids.has(id)) throw error(400, 'A piece has a bad id');
    ids.add(id);
    return { id, model: a.model, x, z, scale, turn };
  });
  return { removed: cleanRemoved, added: cleanAdded };
}

export function mapsRouter({ dataDir, isOwner, models = natureModels() }) {
  const dir = path.join(dataDir, 'maps');
  const file = path.join(dir, 'sanctuary.json');
  const history = path.join(dir, 'history');
  const read = () => {
    try {
      const map = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ...emptyMap(), ...map };
    } catch {
      return emptyMap();
    }
  };
  const writeAtomic = (target, data) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`);
    fs.renameSync(tmp, target);
  };
  const versions = () => {
    try {
      return fs.readdirSync(history)
        .map((f) => /^sanctuary-(\d+)\.json$/.exec(f)?.[1]).filter(Boolean).map(Number)
        .sort((a, b) => b - a);
    } catch {
      return [];
    }
  };
  /** Save `next` as the new version, keeping the one before it (and the 20 newest) in history. */
  const save = (current, next) => {
    if (current.version > 0) writeAtomic(path.join(history, `sanctuary-${current.version}.json`), current);
    for (const v of versions().slice(KEEP_VERSIONS)) fs.rmSync(path.join(history, `sanctuary-${v}.json`), { force: true });
    const map = { version: current.version + 1, savedAt: new Date().toISOString(), removed: next.removed, added: next.added };
    writeAtomic(file, map);
    return map;
  };
  const ownerOnly = (req) => { if (!isOwner(req)) throw error(403, 'Only the owner profile can edit the map'); };

  const router = express.Router();
  router.get('/sanctuary', (req, res) => {
    res.json({ map: read(), canEdit: isOwner(req) });
  });
  router.put('/sanctuary', (req, res) => {
    ownerOnly(req);
    const current = read();
    if (Number(req.body?.baseVersion) !== current.version) throw error(409, 'The map was saved from another window: reload to see it');
    res.json({ map: save(current, validSanctuaryMap(req.body, models)) });
  });
  router.get('/sanctuary/versions', (req, res) => {
    ownerOnly(req);
    const list = versions().map((version) => {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(history, `sanctuary-${version}.json`), 'utf8'));
        return { version, savedAt: m.savedAt ?? null, changes: (m.added?.length ?? 0) + (m.removed?.length ?? 0) };
      } catch {
        return null;
      }
    }).filter(Boolean);
    res.json({ current: read().version, versions: list });
  });
  // Going back to an earlier save is itself a new save (so it can be undone the same way).
  router.post('/sanctuary/restore/:version', (req, res) => {
    ownerOnly(req);
    const version = Number(req.params.version);
    let old;
    try {
      old = JSON.parse(fs.readFileSync(path.join(history, `sanctuary-${Math.trunc(version)}.json`), 'utf8'));
    } catch {
      throw error(404, 'That earlier save is no longer kept');
    }
    res.json({ map: save(read(), validSanctuaryMap(old, models)) });
  });
  return router;
}
