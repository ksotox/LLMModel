// The owner's edits to the Sanctuary's map (✎ Edit map, public/js/sanctuary/forge.js). The nature is
// generated in the browser from a seed; this keeps only the owner's changes on top of it
// (public/js/sanctuary/mapEdits.js describes the document) in <data>/maps/sanctuary.json, with the 20
// saves before it in <data>/maps/history/ to go back to. Everyone signed in reads it (they all see the
// owner's map); only the owner saves.
//
// Custom battle arenas (the arena editor, roadmap E2) live beside it: one file each in
// <data>/maps/arenas/<id>.json (public/js/battle/arenaPieces.js describes them). Everyone signed in
// lists them and battles in them; only the owner saves or deletes one.

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { emptyMap, MAP_LIMITS, placeable } from '../public/js/sanctuary/mapEdits.js';
import { ARENA_BASES, ARENA_ID, ARENA_LIMITS, arenaProblem, editableBase } from '../public/js/battle/arenaPieces.js';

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

/** Triangles of each model (for an arena's budget), from the manifest. */
export function natureTriangles(file = MANIFEST) {
  try {
    return new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')).triangles ?? {}));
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

/**
 * An arena as sent by the editor, checked: a name, an editable base, and pieces that are known, inside
 * the arena, off the battle line and out of the camera's view, within the piece and triangle budgets.
 * Returns { name, base, added }, or throws a 400 saying what's wrong.
 */
export function validArena(body, models, triangles = new Map()) {
  const name = String(body?.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw error(400, 'Give the arena a name');
  if (name.length > ARENA_LIMITS.name) throw error(400, `The name is too long (at most ${ARENA_LIMITS.name} letters)`);
  const base = String(body?.base ?? '');
  if (!editableBase(base)) throw error(400, `Arenas can start from: ${Object.keys(ARENA_BASES).join(', ')}`);
  const added = Array.isArray(body?.added) ? body.added : null;
  if (!added) throw error(400, 'The arena’s pieces are missing');
  if (added.length > ARENA_LIMITS.pieces) throw error(400, `Too many pieces: at most ${ARENA_LIMITS.pieces}`);
  const ids = new Set();
  let tris = 0;
  const clean = added.map((a) => {
    const x = num(a?.x);
    const z = num(a?.z);
    const scale = num(a?.scale);
    const turn = num(a?.turn);
    const id = String(a?.id ?? '');
    if (!models.has(a?.model)) throw error(400, `Unknown piece: ${String(a?.model).slice(0, 40)}`);
    if (!(scale >= MAP_LIMITS.scaleMin && scale <= MAP_LIMITS.scaleMax) || !Number.isFinite(turn)) throw error(400, 'A piece has a size or turn out of range');
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw error(400, 'A piece is outside the arena');
    const problem = arenaProblem(base, x, z, a.model, scale);
    if (problem) throw error(400, `A ${a.model.replace(/_/g, ' ')} can’t stand there: ${problem}`);
    if (!/^a\d{1,6}$/.test(id) || ids.has(id)) throw error(400, 'A piece has a bad id');
    ids.add(id);
    tris += triangles.get(a.model) ?? 0;
    return { id, model: a.model, x, z, scale, turn };
  });
  if (tris > ARENA_LIMITS.triangles) throw error(400, 'Too much detail for a battle: use fewer or smaller trees');
  return { name, base, added: clean };
}

export function mapsRouter({ dataDir, isOwner, models = natureModels(), triangles = natureTriangles() }) {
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
  const ownerOnly = (req) => { if (!isOwner(req)) throw error(403, 'Only the owner profile can edit maps and arenas'); };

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

  // ---- Custom battle arenas ----
  const arenaDir = path.join(dir, 'arenas');
  const arenaFile = (id) => {
    if (!ARENA_ID.test(id)) throw error(404, 'No arena with that name');
    return path.join(arenaDir, `${id}.json`);
  };
  const readArena = (id) => {
    try {
      return JSON.parse(fs.readFileSync(arenaFile(id), 'utf8'));
    } catch (err) {
      if (err.status) throw err;
      return null;
    }
  };
  const arenaIds = () => {
    try {
      return fs.readdirSync(arenaDir).map((f) => /^(.+)\.json$/.exec(f)?.[1]).filter((id) => id && ARENA_ID.test(id));
    } catch {
      return [];
    }
  };
  router.get('/arenas', (req, res) => {
    const arenas = arenaIds().map((id) => {
      const a = readArena(id);
      return a && { id, name: a.name, base: a.base, pieces: a.added?.length ?? 0, savedAt: a.savedAt ?? null };
    }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ arenas, canEdit: isOwner(req) });
  });
  router.get('/arenas/:id', (req, res) => {
    const arena = readArena(req.params.id);
    if (!arena) throw error(404, 'That arena was deleted');
    res.json({ arena, canEdit: isOwner(req) });
  });
  // Saving a new arena (baseVersion 0) or a newer version of one; a stale save is refused.
  router.put('/arenas/:id', (req, res) => {
    ownerOnly(req);
    const id = req.params.id;
    const target = arenaFile(id);
    const current = readArena(id);
    const version = current?.version ?? 0;
    if (Number(req.body?.baseVersion) !== version) {
      throw error(409, current ? 'The arena was saved from another window: reload to see it' : 'That arena was deleted');
    }
    if (!current && arenaIds().length >= ARENA_LIMITS.arenas) throw error(400, `At most ${ARENA_LIMITS.arenas} arenas: delete one first`);
    const clean = validArena(req.body, models, triangles);
    const arena = { id, ...clean, version: version + 1, savedAt: new Date().toISOString(), removed: [] };
    writeAtomic(target, arena);
    res.json({ arena });
  });
  router.delete('/arenas/:id', (req, res) => {
    ownerOnly(req);
    fs.rmSync(arenaFile(req.params.id), { force: true });
    res.json({ ok: true });
  });
  return router;
}
