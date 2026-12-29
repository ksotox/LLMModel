// ✎ Arena editor (roadmap E2): the owner makes a custom battle arena from one of the built-in ones
// (Meadow, Night, Floating, League, Beach) and places trees, bushes, plants, rocks and stepping stones
// round the field with the Sanctuary's map editor (sanctuary/forge.js, given an arena store). The battle
// line and the battle camera's view stay clear (arenaPieces.js keepClear, shown in red); the server
// (server/maps.js) checks the same rules. Saved arenas are listed in battle setup for everyone, and their
// trunks and rocks are obstacles in real-time battles.
//
// Route: #/battles/arena/<id>, or #/battles/arena/new (a name and a base first).

import * as THREE from 'three';
import { api } from '../api.js';
import { clear, h, toast } from '../ui.js';
import { loadSettings } from '../game/settings.js';
import { createForge } from '../sanctuary/forge.js';
import { ARENA_BASES, ARENA_LIMITS, arenaId, keepClear, pieceFootprint } from './arenaPieces.js';
import { ENVIRONMENTS, environmentName } from './arenas.js';
import { BattleStage } from './scene.js';

const MANIFEST_URL = '/assets/sanctuary-nature/manifest.json';
const NEW = 'new';
const blankArena = (name, base) => ({ version: 0, savedAt: null, name, base, removed: [], added: [] });

export async function renderArenaEditor(root, id) {
  const [list, manifest, existing] = await Promise.all([
    api.arenas().catch(() => ({ arenas: [], canEdit: false })),
    fetch(MANIFEST_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    id === NEW ? Promise.resolve(null) : api.arena(id).then((r) => r.arena).catch(() => null),
  ]);
  const back = h('a.btn', { href: '#/battles' }, '← Back to PokéBattles');
  if (!list.canEdit) {
    clear(root, h('div.empty', h('h2', 'Only the owner profile makes arenas'), h('p.muted', 'Everyone can battle in the arenas it makes: pick one under Arena in battle setup.'), back));
    return;
  }
  if (!manifest) {
    clear(root, h('div.empty', h('h2', 'The nature pieces are missing'), h('p.muted', 'The trees and rocks didn’t load. Reload the page, or update the app.'), back));
    return;
  }
  if (id !== NEW && !existing) {
    clear(root, h('div.empty', h('h2', 'That arena was deleted'), back));
    return;
  }
  if (matchMedia('(pointer: coarse)').matches) {
    clear(root, h('div.empty', h('h2', 'Arenas are made on a computer'), h('p.muted', 'The editor needs a mouse and keyboard. Battles in your arenas work everywhere.'), back));
    return;
  }
  const taken = new Set(list.arenas.map((a) => a.id));
  if (existing) return openEditor(root, existing, { manifest, taken });

  // A new arena: its name and the arena it starts from first (the base can't change later: it's the
  // ground everything stands on).
  const name = h('input', { type: 'text', maxlength: String(ARENA_LIMITS.name), placeholder: 'Rock Garden', 'aria-label': 'Arena name', required: true });
  const base = h('select', { 'aria-label': 'Start from' },
    ENVIRONMENTS.filter((e) => ARENA_BASES[e.id]).map((e) => h('option', { value: e.id }, e.name)));
  const about = h('p.muted.small');
  const describe = () => { about.textContent = ENVIRONMENTS.find((e) => e.id === base.value)?.about ?? ''; };
  base.addEventListener('change', describe);
  describe();
  const form = h('form.card.arena-new',
    h('label.field', h('span', 'Name'), name),
    h('label.field', h('span', 'Start from'), base),
    about,
    h('p.muted.small', 'Then place trees, bushes, rocks and stepping stones round the field. The line where the Pokémon and trainers stand, and the battle camera’s view, stay clear. In real-time battles, trunks and rocks get in the way (a jump clears a rock).'),
    h('div.row', h('button.btn.primary', { type: 'submit' }, 'Start building'), back));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = name.value.trim();
    if (!n) { name.focus(); return; }
    if (list.arenas.length >= ARENA_LIMITS.arenas) { toast(`At most ${ARENA_LIMITS.arenas} arenas: delete one first`, 'error'); return; }
    openEditor(root, blankArena(n, base.value), { manifest, taken });
  });
  clear(root, h('div.page-head', h('h1', '✎ New arena'), h('p.muted', 'Your own battle arena, for everyone on this Pokédex.')), form);
  name.focus();
}

/** The editor itself: the arena drawn as in a battle, with the map editor's panel over it. */
function openEditor(root, doc, { manifest, taken }) {
  let id = doc.id ?? null;
  const base = doc.base;
  const radius = ARENA_BASES[base].radius;
  const host = h('div.stage-host');
  const el = h('div.arena-forge', host);
  clear(root, el);
  document.body.classList.add('in-arena-editor');

  const dark = document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const stage = new BattleStage(host, { mode: 'battle', dark, environment: base, arena: { added: doc.added ?? [], roles: manifest.roles ?? {} } });
  const { world, camera, scene, renderer } = stage;
  stage.freeCamera = true; // (the editor's fly camera moves it)

  // The name (an undoable edit like the pieces), what it starts from, and deleting it.
  const nameInput = h('input', { type: 'text', value: doc.name, maxlength: String(ARENA_LIMITS.name), 'aria-label': 'Arena name' });
  nameInput.addEventListener('input', () => forge.edit({ name: nameInput.value }));
  const del = h('button.btn.small.danger-text', { type: 'button', hidden: !id, onclick: () => remove() }, '🗑 Delete arena');
  const extra = h('div.forge-arena',
    h('label.forge-name', 'Name ', nameInput),
    h('p', `On: ${environmentName(base)} · red: kept clear for the battle`),
    h('div.forge-row', del));

  const store = {
    title: '✎ Arena editor',
    label: 'Arena editor',
    extra,
    load: async () => ({ map: doc, canEdit: true, roles: manifest.roles ?? {}, triangles: manifest.triangles ?? {} }),
    save: async (current) => {
      const name = String(current.name ?? '').trim();
      if (!name) throw new Error('Give the arena a name');
      const target = id ?? arenaId(name, taken);
      const { arena } = await api.saveArena(target, { baseVersion: current.version, name, base, added: current.added });
      if (!id) {
        id = target;
        taken.add(id);
        del.hidden = false;
        history.replaceState(null, '', `#/battles/arena/${encodeURIComponent(id)}`); // (no new visit: the editor stays)
      }
      return { map: arena };
    },
    radius,
    flyRadius: radius + 25,
    outside: 'Outside the arena',
    problem: (model, x, z, scale) => keepClear(x, z, pieceFootprint(model, scale)),
    budget: ARENA_LIMITS.triangles,
    maxPieces: ARENA_LIMITS.pieces,
    savedToast: 'Arena saved: everyone can battle in it now',
    notShown: 'The pieces are still loading: try again in a moment',
    onChange: (current) => { if (document.activeElement !== nameInput) nameInput.value = current.name ?? ''; },
    onClose: () => { location.hash = '#/battles'; },
  };
  const settings = loadSettings();
  const forge = createForge({ THREE, el, renderer, scene, camera, world, settings: () => settings, touch: false, toast: (t) => toast(t), store });
  const keep = keepClearOverlay(radius, world.groundAt);
  scene.add(keep.mesh);
  stage.beforeFrame = (dt) => forge.frame(dt);

  let disposed = false;
  const remove = async () => {
    if (!id || !confirm(`Delete the arena “${nameInput.value || doc.name}”? Battles can no longer use it.`)) return;
    try {
      await api.deleteArena(id);
      toast('Arena deleted');
      leave();
    } catch (err) {
      toast(err.message || 'The arena couldn’t be deleted', 'error');
    }
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    document.body.classList.remove('in-arena-editor');
    forge.dispose();
    keep.dispose();
    stage.dispose();
  };
  const leave = () => { dispose(); location.hash = '#/battles'; };
  window.addEventListener('hashchange', dispose, { once: true });

  // Open the editor once the pieces have loaded (their shaders are built in the background first).
  forge.load().then(async () => {
    const t0 = performance.now();
    while (!world.natureShown && !disposed && performance.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 100));
    if (disposed) return;
    if (!world.natureShown) { toast('The pieces didn’t load: reload the page', 'error'); return; }
    forge.open();
    forge.test.lookFrom(-radius * 0.55, radius * 0.75, Math.max(9, radius * 0.45), 0, 0);
    el.dataset.ready = 'true';
  });
  el.arenaEditor = { forge: forge.test, get id() { return id; }, get dirty() { return forge.dirty; }, world };
}

/**
 * The ground kept clear for the battle (keepClear), shaded red over the arena while editing: drawn from
 * the same rule the editor and the server check, so what's red is exactly what's refused.
 */
export function keepClearOverlay(radius, groundAt, cells = 160) {
  const size = radius * 2;
  const data = new Uint8Array(cells * cells * 4);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = -radius + ((i + 0.5) / cells) * size;
      const z = -radius + ((j + 0.5) / cells) * size;
      if (Math.hypot(x, z) > radius || !keepClear(x, z)) continue;
      data.set([220, 38, 38, 255], (j * cells + i) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, cells, cells);
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // A grid draped on the ground (the meadow and the beach aren't quite flat).
  const geo = new THREE.PlaneGeometry(size, size, 48, 48);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) pos.setY(k, groundAt(pos.getX(k), pos.getZ(k)) + 0.06);
  // (The texture's rows run along +z: flip the plane's v so row j sits at z = -radius + j·…)
  const uv = geo.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - uv.getY(k));
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.42, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'arena-keep-clear';
  mesh.renderOrder = 2;
  return { mesh, dispose: () => { mesh.removeFromParent(); geo.dispose(); mat.dispose(); tex.dispose(); } };
}
