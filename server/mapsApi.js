// /api/v1/game/maps: editing the Sanctuary's map and making battle arenas from a game that isn't this app's own page
// (contracts/openapi.yaml). The rules stay here: the game says what the player did and is told what changed, or why it
// can't be (public/js/sanctuary/mapDesk.js). Nothing is kept until a save.
//
// Only the owner's profile edits, and with a device key only when that key was made with "may edit the map" ticked
// (server/devices.js). Deleting an arena stays in the web app: there is no going back from it.

import express from 'express';
import { ARENA_BASES, ARENA_LIMITS, arenaId, KEEP_CLEAR } from '../public/js/battle/arenaPieces.js';
import { environmentName } from '../public/js/battle/arenas.js';
import { LAND } from '../public/js/sanctuary/landEdits.js';
import { editArena } from '../public/js/sanctuary/mapDesk.js';
import { MAP_LIMITS, PALETTE, pieceName } from '../public/js/sanctuary/mapEdits.js';
import { WATER } from '../public/js/sanctuary/waterEdits.js';
import { validSanctuaryMap } from './maps.js';

const error = (status, message) => Object.assign(new Error(message), { status, expose: true });
const BRUSH_NAMES = [['raise', 'Raise'], ['lower', 'Lower'], ['flatten', 'Flatten'], ['smooth', 'Smooth'], ['original', 'Original']];

/** An arena as clients see it: its pieces are `pieces` (the saved file calls them `added`, as a map's). */
const arenaOf = ({ id = null, name, base, version = 0, savedAt = null, added = [] }) => ({
  id, name, base, version, savedAt, pieces: added.map(({ id: piece, model, x, z, scale, turn }) => ({ id: piece, model, x, z, scale, turn })),
});

/** kit: { maps (createMapStore), saver (createMapSaver), desk (createMapWorker), nature: { roles, models, triangles }, canEdit(req) } */
export function mapsApiRouter({ maps, saver, desk, nature, canEdit }) {
  const router = express.Router();
  const roles = nature.roles ?? {};
  const kit = {
    palette: PALETTE.map(([title, of]) => ({ title, pieces: of.flatMap((role) => roles[role] ?? []).map((model) => ({ model, name: pieceName(model) })) })).filter((p) => p.pieces.length),
    brushes: BRUSH_NAMES.map(([id, name]) => ({ id, name })),
    sizes: { piece: [MAP_LIMITS.scaleMin, MAP_LIMITS.scaleMax], brush: [LAND.brushMin, LAND.brushMax], lake: [WATER.lakeMin, WATER.lakeMax], pond: [WATER.pondMin, WATER.pondMax] },
    arenas: { bases: Object.entries(ARENA_BASES).map(([id, { radius }]) => ({ id, name: environmentName(id), radius })), keepClear: KEEP_CLEAR, nameLength: ARENA_LIMITS.name },
  };
  router.get('/', (req, res) => { res.json({ canEdit: canEdit(req), ...kit }); });

  router.use((req, _res, next) => next(canEdit(req) ? undefined
    : error(403, req.device ? 'This key can’t change the map. In the Pokédex: Profile → Connected programs, make a key with “May edit the map” ticked (owner profile only).' : 'Only the owner profile can edit maps and arenas')));

  /** A map a client sent, checked; its version goes along (a save is refused when another came first). */
  const sent = (map) => ({ version: Math.max(0, Math.trunc(Number(map?.version)) || 0), savedAt: typeof map?.savedAt === 'string' ? map.savedAt : null, ...validSanctuaryMap(map, nature.models) });
  const state = async (map) => ({ map, ...(await desk.lists(map)) });

  router.get('/sanctuary', async (_req, res) => { const map = maps.sanctuary(); res.json(await state(sent(map))); });
  router.put('/sanctuary', async (req, res) => { res.json(await state(saver.sanctuary(req.body?.map, req.body?.map?.version))); });
  router.get('/sanctuary/versions', (_req, res) => { res.json(saver.versions()); });
  router.post('/sanctuary/restore/:version', async (req, res) => { res.json(await state(saver.restore(req.params.version))); });

  router.post('/sanctuary/edit', async (req, res) => {
    const map = sent(req.body?.map);
    const to = req.body?.to ? sent(req.body.to) : null;
    if (!to && !req.body?.edit) throw error(400, 'Say what to change');
    const check = req.body.check === true;
    const answer = await desk.edit({ map, edit: req.body.edit, to, check });
    let problem = answer.problem ?? null;
    if (!problem && !check) {
      try { validSanctuaryMap(answer.map, nature.models); } catch (err) { if (err.status !== 400) throw err; problem = err.message; } // (too many pieces…)
    }
    if (problem || check) return res.json({ problem });
    const { ground } = answer.changes;
    return res.json({
      problem: null, map: answer.map, piece: answer.piece, target: answer.target, ...answer.lists,
      changes: { ...answer.changes, ground: ground && { ...ground, heights: Buffer.from(ground.heights).toString('base64') } },
    });
  });

  // ---- battle arenas ----
  const sentArena = (a) => {
    if (!Array.isArray(a?.pieces) || !Object.hasOwn(ARENA_BASES, a?.base ?? '') || a.pieces.length > ARENA_LIMITS.pieces) throw error(400, 'That arena can’t be read');
    return { id: a.id ?? null, name: String(a.name ?? ''), base: a.base, version: Number(a.version) || 0, savedAt: a.savedAt ?? null, removed: [], added: a.pieces };
  };
  router.post('/arenas/edit', (req, res) => {
    const { doc, problem, piece = null } = editArena(sentArena(req.body?.arena), req.body?.edit, nature);
    res.json(problem ? { problem } : { problem: null, arena: arenaOf(doc), piece });
  });
  router.post('/arenas', (req, res) => {
    const arena = sentArena(req.body?.arena);
    res.status(201).json({ arena: arenaOf(saver.arena(arenaId(arena.name, new Set(maps.arenaIds())), arena, 0)) });
  });
  router.put('/arenas/:id', (req, res) => {
    const arena = sentArena(req.body?.arena);
    res.json({ arena: arenaOf(saver.arena(req.params.id, arena, arena.version)) });
  });
  return router;
}
