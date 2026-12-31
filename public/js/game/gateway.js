// The game's one way to the server: your Pokémon, battle data, trainer models, the Sanctuary's map and
// the custom arenas. The game's pages ask here and never fetch anything themselves, so what the game needs
// from the server is this list and nothing else. (Files the renderer loads by address, such as models,
// textures and the nature pack, are the asset loaders' job: modelLoader.js, assets.js, nature.js.)

import { request } from '../api.js';

const id = encodeURIComponent;

export const gateway = {
  /** Your Pokémon cards (copies grouped), each with its species' real size and build. */
  roster: () => request('GET', '/api/battles/fighters').then((r) => r.cards),
  /** One card ready to battle: { card, battle, species, models }. */
  battleCard: (cardId) => request('GET', `/api/battles/cards/${id(cardId)}`),

  /** The trainer models: the app's own and the ones you added. */
  trainers: () => request('GET', '/api/trainers').then((r) => r.trainers ?? []),
  trainerUrl: (trainerId) => `/api/trainers/${id(trainerId)}.glb`,
  addTrainer: (file) => {
    const form = new FormData();
    form.append('model', file);
    return request('POST', '/api/trainers', form);
  },
  removeTrainer: (trainerId) => request('DELETE', `/api/trainers/${id(trainerId)}`),

  /** The owner's edits to the Sanctuary's map (everyone reads them, the owner saves). */
  sanctuaryMap: () => request('GET', '/api/maps/sanctuary'),
  saveSanctuaryMap: (map) => request('PUT', '/api/maps/sanctuary', map),
  sanctuaryMapVersions: () => request('GET', '/api/maps/sanctuary/versions'),
  restoreSanctuaryMap: (version) => request('POST', `/api/maps/sanctuary/restore/${id(version)}`),

  /** Custom battle arenas (everyone lists them and battles in them, the owner saves). */
  arenas: () => request('GET', '/api/maps/arenas'),
  arena: (arenaId) => request('GET', `/api/maps/arenas/${id(arenaId)}`),
  saveArena: (arenaId, arena) => request('PUT', `/api/maps/arenas/${id(arenaId)}`, arena),
  deleteArena: (arenaId) => request('DELETE', `/api/maps/arenas/${id(arenaId)}`),

  /** The nature pack's pieces: { roles, triangles, … }, or null when it can't be read. */
  natureManifest: () => request('GET', '/assets/sanctuary-nature/manifest.json').catch(() => null),
};
