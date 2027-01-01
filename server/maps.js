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
import { changeCount, emptyMap, MAP_LIMITS, placeable } from '../public/js/sanctuary/mapEdits.js';
import { CHUNK_KEY, LAND } from '../public/js/sanctuary/landEdits.js';
import { sizesOf, WATER } from '../public/js/sanctuary/waterEdits.js';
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

/** The ground the owner moved (landEdits.js), checked: whole centimetres in range, in chunks on the map. */
function validLand(land) {
  if (land == null) return {};
  if (typeof land !== 'object' || Array.isArray(land)) throw error(400, 'The ground changes are not readable');
  const entries = Object.entries(land);
  if (entries.length > LAND.chunks) throw error(400, 'Too much ground changed');
  const out = {};
  for (const [key, cm] of entries) {
    const on = CHUNK_KEY.test(key) && key.split(',').every((v) => Number(v) >= -LAND.reach && Number(v) < LAND.reach);
    if (!on) throw error(400, 'The ground changes reach outside the map');
    if (!Array.isArray(cm) || cm.length !== LAND.chunk ** 2 || !cm.every((v) => Number.isInteger(v) && v >= -LAND.down * 100 && v <= LAND.up * 100)) {
      throw error(400, `The ground can be raised ${LAND.up} m and lowered ${LAND.down} m at most`);
    }
    out[key] = cm;
  }
  return out;
}

/** The dirt paths the owner drew, checked: points inside the map, not too many. */
function validPaths(paths) {
  if (paths == null) return [];
  if (!Array.isArray(paths)) throw error(400, 'The paths are not readable');
  if (paths.length > LAND.paths) throw error(400, `Too many paths: at most ${LAND.paths}`);
  const ids = new Set();
  return paths.map((p) => {
    const id = String(p?.id ?? '');
    if (!/^p\d{1,6}$/.test(id) || ids.has(id)) throw error(400, 'A path has a bad id');
    ids.add(id);
    if (!Array.isArray(p.points) || p.points.length < 2 || p.points.length > LAND.points) throw error(400, `A path needs 2 to ${LAND.points} points`);
    return { id, points: p.points.map((q) => {
      const x = num(q?.[0]);
      const z = num(q?.[1]);
      if (!inside(x, z)) throw error(400, 'A path goes outside the map');
      return [x, z];
    }) };
  });
}

/** The lake moved or resized (null: where the game puts it), or a pond: inside the map, a size in range. */
function validWater(w, id) {
  const [x, z, r] = [num(w?.x), num(w?.z), num(w?.r)];
  const [least, most] = sizesOf(id);
  if (!(r >= least && r <= most)) throw error(400, `${id === 'lake' ? 'The lake' : 'A pond'} can be ${least * 2} to ${most * 2} m across`);
  if (!inside(x, z)) throw error(400, `${id === 'lake' ? 'The lake' : 'A pond'} is outside the map`);
  return { x, z, r };
}
function validPonds(ponds) {
  if (ponds == null) return [];
  if (!Array.isArray(ponds)) throw error(400, 'The ponds are not readable');
  if (ponds.length > WATER.ponds) throw error(400, `Too many ponds: at most ${WATER.ponds}`);
  const ids = new Set();
  return ponds.map((p) => {
    const id = String(p?.id ?? '');
    if (!/^w\d{1,6}$/.test(id) || ids.has(id)) throw error(400, 'A pond has a bad id');
    ids.add(id);
    return { id, ...validWater(p, id) };
  });
}

/**
 * A map document as sent by the editor, checked: { removed, added, land, paths, lake, ponds } with only known models,
 * spots inside the map, sizes and heights in range and not too many. Returns the clean lists, or throws a
 * 400 saying what's wrong. (Saves from before the ground and the water could be edited have none.)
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
  return { removed: cleanRemoved, added: cleanAdded, land: validLand(body.land), paths: validPaths(body.paths), lake: body.lake == null ? null : validWater(body.lake, 'lake'), ponds: validPonds(body.ponds) };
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

/** The nature pack's roles, from its manifest ({} when it can't be read). */
export function natureRoles(file = MANIFEST) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).roles ?? {};
  } catch {
    return {};
  }
}

/** Reading the saved maps: { sanctuary(), arena(id) (null when there is none), arenaIds(), arenas() (a line about each, by name) }. */
export function createMapStore({ dataDir }) {
  const dir = path.join(dataDir, 'maps');
  const store = {
    sanctuary() {
      try {
        return { ...emptyMap(), ...JSON.parse(fs.readFileSync(path.join(dir, 'sanctuary.json'), 'utf8')) };
      } catch {
        return emptyMap();
      }
    },
    arena(id) {
      if (!ARENA_ID.test(id)) return null;
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, 'arenas', `${id}.json`), 'utf8'));
      } catch {
        return null;
      }
    },
    arenaIds() {
      try {
        return fs.readdirSync(path.join(dir, 'arenas')).map((f) => /^(.+)\.json$/.exec(f)?.[1]).filter((id) => id && ARENA_ID.test(id));
      } catch {
        return [];
      }
    },
    arenas() {
      return store.arenaIds().map((id) => {
        const a = store.arena(id);
        return a && { id, name: a.name, base: a.base, pieces: a.added?.length ?? 0, savedAt: a.savedAt ?? null };
      }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    },
  };
  return store;
}

/**
 * Saving maps, for the web app's editor (mapsRouter below) and the game's (server/mapsApi.js). Who may is the caller's to
 * ask. Each answers with what it saved, or throws: 400 what is wrong with it, 409 saved elsewhere meanwhile, 404.
 */
export function createMapSaver({ dataDir, models = natureModels(), triangles = natureTriangles() }) {
  const dir = path.join(dataDir, 'maps');
  const history = path.join(dir, 'history');
  const maps = createMapStore({ dataDir });
  const writeAtomic = (target, data) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`);
    fs.renameSync(tmp, target);
  };
  const kept = () => {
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
    for (const v of kept().slice(KEEP_VERSIONS)) fs.rmSync(path.join(history, `sanctuary-${v}.json`), { force: true });
    const map = { version: current.version + 1, savedAt: new Date().toISOString(), ...next };
    writeAtomic(path.join(dir, 'sanctuary.json'), map);
    return map;
  };
  return {
    sanctuary(body, baseVersion) {
      const current = maps.sanctuary();
      if (Number(baseVersion) !== current.version) throw error(409, 'The map was saved from another window: reload to see it');
      return save(current, validSanctuaryMap(body, models));
    },
    versions() {
      const list = kept().map((version) => {
        try {
          const m = JSON.parse(fs.readFileSync(path.join(history, `sanctuary-${version}.json`), 'utf8'));
          return { version, savedAt: m.savedAt ?? null, changes: changeCount(m) };
        } catch {
          return null;
        }
      }).filter(Boolean);
      return { current: maps.sanctuary().version, versions: list };
    },
    /** Going back to an earlier save is itself a new save (so it can be undone the same way). */
    restore(version) {
      let old;
      try {
        old = JSON.parse(fs.readFileSync(path.join(history, `sanctuary-${Math.trunc(Number(version))}.json`), 'utf8'));
      } catch {
        throw error(404, 'That earlier save is no longer kept');
      }
      return save(maps.sanctuary(), validSanctuaryMap(old, models));
    },
    /** A new arena (baseVersion 0) or a newer version of one; a stale save is refused. */
    arena(id, body, baseVersion) {
      if (!ARENA_ID.test(id)) throw error(404, 'No arena with that name');
      const current = maps.arena(id);
      const version = current?.version ?? 0;
      if (Number(baseVersion) !== version) throw error(409, current ? 'The arena was saved from another window: reload to see it' : 'That arena was deleted');
      if (!current && maps.arenaIds().length >= ARENA_LIMITS.arenas) throw error(400, `At most ${ARENA_LIMITS.arenas} arenas: delete one first`);
      const arena = { id, ...validArena(body, models, triangles), version: version + 1, savedAt: new Date().toISOString(), removed: [] };
      writeAtomic(path.join(dir, 'arenas', `${id}.json`), arena);
      return arena;
    },
    deleteArena(id) {
      if (!ARENA_ID.test(id)) throw error(404, 'No arena with that name');
      fs.rmSync(path.join(dir, 'arenas', `${id}.json`), { force: true });
    },
  };
}

export function mapsRouter({ dataDir, isOwner, models = natureModels(), triangles = natureTriangles() }) {
  const maps = createMapStore({ dataDir });
  const saver = createMapSaver({ dataDir, models, triangles });
  const ownerOnly = (req) => { if (!isOwner(req)) throw error(403, 'Only the owner profile can edit maps and arenas'); };

  const router = express.Router();
  router.get('/sanctuary', (req, res) => {
    res.json({ map: maps.sanctuary(), canEdit: isOwner(req) });
  });
  router.put('/sanctuary', (req, res) => {
    ownerOnly(req);
    res.json({ map: saver.sanctuary(req.body, req.body?.baseVersion) });
  });
  router.get('/sanctuary/versions', (req, res) => {
    ownerOnly(req);
    res.json(saver.versions());
  });
  router.post('/sanctuary/restore/:version', (req, res) => {
    ownerOnly(req);
    res.json({ map: saver.restore(req.params.version) });
  });

  // ---- Custom battle arenas ----
  router.get('/arenas', (req, res) => {
    res.json({ arenas: maps.arenas(), canEdit: isOwner(req) });
  });
  router.get('/arenas/:id', (req, res) => {
    if (!ARENA_ID.test(req.params.id)) throw error(404, 'No arena with that name');
    const arena = maps.arena(req.params.id);
    if (!arena) throw error(404, 'That arena was deleted');
    res.json({ arena, canEdit: isOwner(req) });
  });
  router.put('/arenas/:id', (req, res) => {
    ownerOnly(req);
    res.json({ arena: saver.arena(req.params.id, req.body, req.body?.baseVersion) });
  });
  router.delete('/arenas/:id', (req, res) => {
    ownerOnly(req);
    saver.deleteArena(req.params.id);
    res.json({ ok: true });
  });
  return router;
}
