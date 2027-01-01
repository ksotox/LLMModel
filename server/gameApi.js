// /api/v1/game: what a game needs from this server, for clients that aren't this app's own pages (the
// planned Unity client). Documented in contracts/openapi.yaml, and every answer is tested against it.
//
// It reads (only /maps changes something: server/mapsApi.js), and it is a promise: the web app's own routes may change with the web app, these may
// only gain things within version 1. So answers are built field by field here, never passed through from
// the database (a card's price paid, notes and storage place are nobody else's business).
//
// Signing in: the app's cookie, or a device key (server/devices.js), which opens nothing but this.

import express from 'express';
import { ENVIRONMENTS } from '../public/js/battle/arenas.js';
import { arenaObstacles } from '../public/js/battle/arenaPieces.js';
import { ARENA_RULES } from '../public/js/battle/realtime.js';
import { GAME_NAME } from '../public/js/game/name.js';
import { habitatFor } from '../public/js/sanctuary/zoo.js';
import { createAssetList } from './gameAssets.js';
import { pngModel, pngPicture } from './glbPictures.js';
import { mapsApiRouter } from './mapsApi.js';
import { createMapWorker } from './mapWorker.js';
import { speciesForCardName } from './species.js';
import { builtinTrainers } from './trainers.js';

/** Grows by the rules of semver: a new field is a minor version; removing or changing one would be /api/v2. */
export const CONTRACT_VERSION = '1.4.0';
export const GAME_API = '/api/v1/game';

const error = (status, message) => Object.assign(new Error(message), { status, expose: true });
const typesOf = (card) => String(card.types ?? '').split(',').map((t) => t.trim()).filter(Boolean);
const number = (v) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) ? n : null; };

/** The Sanctuary's world for a map, built once per saved version. build(map): server/mapWorker.js's world. */
export function createWorlds({ build }) {
  let last = null; // { key, promise }
  return (map) => {
    const key = `${map.version}:${map.savedAt}`;
    if (last?.key !== key) {
      const promise = build(map);
      last = { key, promise };
      promise.catch(() => { if (last?.promise === promise) last = null; }); // (a failure is tried again)
    }
    return last.promise;
  };
}

/**
 * kit: { store, maps (createMapStore), saver (createMapSaver), nature: { roles, models, triangles }, canEdit(req), findCard(id, req), pokemonCards(userId),
 * cardForBattle(card), modelFile(form, file), pictureFile(card) (its official picture on disk, or null), ownTrainers(userId) (server/trainers.js) }
 */
export function gameApiRouter({ store, maps, saver, nature, canEdit, findCard, pokemonCards, cardForBattle, modelFile, pictureFile, ownTrainers, desk = createMapWorker({ roles: nature.roles, triangles: nature.triangles }), worlds = createWorlds({ build: desk.world }), assetList = createAssetList() }) {
  const router = express.Router();
  router.use('/maps', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, mapsApiRouter({ maps, saver, desk, nature, canEdit }));
  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next(error(405, 'This part of the game API only reads'));
    res.set('Cache-Control', 'private, no-cache'); // (kept, but asked for again: a 304 when nothing changed)
    next();
  });

  const cardJson = (card) => ({
    id: card.id,
    name: card.name,
    types: typesOf(card),
    hp: number(card.hp),
    rarity: card.rarity ?? null,
    set: { code: card.set_code ?? null, name: card.set_name ?? null, number: card.number ?? null },
    picture: pictureFile(card) ? `${GAME_API}/cards/${card.id}/picture` : null,
  });

  router.get('/', (req, res) => {
    res.json({
      contract: CONTRACT_VERSION,
      game: GAME_NAME,
      canEdit: canEdit(req),
      profile: { name: store.getUser(req.user.id)?.display_name ?? '' },
      links: { roster: `${GAME_API}/roster`, sanctuary: `${GAME_API}/world/sanctuary`, arenas: `${GAME_API}/arenas`, assets: `${GAME_API}/assets`, trainers: `${GAME_API}/trainers`, maps: `${GAME_API}/maps` },
    });
  });

  router.get('/roster', (req, res) => {
    res.json({
      cards: pokemonCards(req.user.id).map((c) => ({
        ...cardJson(c), copies: c.quantity ?? 1, habitat: habitatFor(c).id, species: speciesForCardName(c.name), battle: `${GAME_API}/cards/${c.id}/battle`,
      })),
    });
  });

  router.get('/cards/:id/battle', async (req, res) => {
    const card = findCard(req.params.id, req);
    const { battle, species, models } = await cardForBattle(card);
    res.json({
      card: cardJson(card),
      battle: {
        fromCard: battle.fromCard, hp: battle.hp, types: battle.types, stage: battle.stage, retreat: battle.retreat,
        attacks: battle.attacks, abilities: battle.abilities, weaknesses: battle.weaknesses, resistances: battle.resistances,
      },
      species,
      models: {
        default: models.default ?? null,
        forms: models.forms.map((f) => ({ form: f.form, name: f.name, url: `${GAME_API}/models/${f.form}/${f.file}`, species: f.species })),
      },
    });
  });

  router.get('/cards/:id/picture', async (req, res) => {
    const file = pictureFile(findCard(req.params.id, req));
    if (!file) throw error(404, 'No picture of this card on the server yet');
    const converted = req.query.pictures === 'png' ? await pngPicture(file) : null;
    if (converted) res.type('png').send(converted);
    else res.sendFile(file, { cacheControl: false });
  });

  router.get('/models/:form/:file', modelFile);

  // ---- the Sanctuary ----
  const sanctuary = () => worlds(maps.sanctuary());
  router.get('/world/sanctuary', async (_req, res) => {
    const { world, sha256, bytes } = await sanctuary();
    const { ground, ...rest } = world;
    res.json({ ...rest, ground: { ...ground, heights: { url: `${GAME_API}/world/sanctuary/heights?v=${sha256.slice(0, 12)}`, format: 'float32-le', bytes: bytes.length, sha256 } } });
  });
  router.get('/world/sanctuary/heights', async (_req, res) => {
    const { bytes, sha256 } = await sanctuary();
    res.set('ETag', `"${sha256}"`);
    res.type('application/octet-stream').send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length));
  });

  // ---- battle arenas ----
  const rulesOf = (base) => {
    const { radius, wall, shrink = [] } = ARENA_RULES[base] ?? ARENA_RULES.meadow;
    return { radius, wall, shrink: shrink.map(([at, to]) => ({ at, radius: to })) };
  };
  router.get('/arenas', (_req, res) => {
    res.json({
      builtIn: ENVIRONMENTS.map((e) => ({ id: e.id, name: e.name, about: e.about, rules: rulesOf(e.id) })),
      custom: maps.arenas().map((a) => ({ ...a, url: `${GAME_API}/arenas/${a.id}` })),
    });
  });
  router.get('/arenas/:id', (req, res) => {
    const arena = maps.arena(req.params.id);
    if (!arena) throw error(404, 'No arena with that name');
    res.json({
      id: arena.id, name: arena.name, base: arena.base, version: arena.version, savedAt: arena.savedAt ?? null, rules: rulesOf(arena.base),
      pieces: arena.added.map(({ id, model, x, z, scale, turn }) => ({ id, model, x, z, scale, turn })),
      // (JSON has no infinity: null is "as high as anyone can jump".)
      obstacles: arenaObstacles(arena.added, nature.models, arena.base).map((o) => ({ x: o.x, z: o.z, radius: o.r, height: Number.isFinite(o.h) ? o.h : null })),
    });
  });

  // ---- the trainers you can walk around as: the app's, and the ones this profile added ----
  router.get('/trainers', (req, res) => {
    const about = (t, url) => ({ id: t.id, name: t.name, url, licence: t.licence || null, credit: [t.title, t.author].filter(Boolean).join(' by ') || null });
    res.json({
      trainers: [
        ...builtinTrainers().map((t) => about(t, `/assets/trainers/${t.file}`)),
        ...ownTrainers(req.user.id).list.map((t) => about(t, `${GAME_API}/trainers/${t.id}/model`)),
      ],
    });
  });
  router.get('/trainers/:id/model', async (req, res) => {
    const file = ownTrainers(req.user.id).file(req.params.id);
    if (!file) throw error(404, 'No trainer with that name');
    res.type('model/gltf-binary').sendFile(req.query.pictures === 'png' ? await pngModel(file) : file, { cacheControl: false });
  });

  router.get('/assets', async (_req, res) => { res.json({ assets: await assetList() }); });

  return router;
}
