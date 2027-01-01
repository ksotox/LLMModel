// The owner's changes to the Sanctuary's map (the ✎ Edit map mode, sanctuary/forge.js). The nature is
// generated from a seed (natureLayout.js planNature), so what is stored is only what the owner changed on
// top of it, a small document:
//
//   { version, savedAt, removed: [{ model, x, z }], added: [{ id, model, x, z, scale, turn }],
//     land, paths,    (the ground moved and the dirt paths drawn: landEdits.js)
//     lake, ponds }   (the lake moved or resized, and ponds: waterEdits.js)
//
// Deleting a generated tree or rock removes it (by model and spot); moving, turning or resizing one
// removes it and adds the changed copy; the owner's own pieces are changed in place. Heights are never
// stored: they come from the ground when the edits are applied, so a game update that reshapes the land
// keeps the pieces on it, and one that moves the forest only leaves a few removals unmatched (counted,
// never an error). Pure (no three.js): tested in Node, and server/maps.js checks a saved map with the same
// rules.

import { MAX_SLOPE, TRUNK } from './natureLayout.js';
import { WIDTH as PATH_WIDTH } from './paths.js';

/** Limits for a saved map (the server refuses more). */
export const MAP_LIMITS = { added: 2000, removed: 2000, radius: 290, scaleMin: 0.2, scaleMax: 4 };
/** How near (m) a removal must be to the generated piece it removes. */
export const MATCH = 0.6;
/** Metres a side of the land blocks the nature draws by (nature.js BLOCK). */
export const MAP_BLOCK = 64;
/** An edited block may hold this much more than the busiest generated block (which phones already draw). */
export const BUDGET_FACTOR = 1.3;

/** Which list of the nature plan each placeable role goes in. (Grass and flower clumps come per cell: not placeable.) */
export const KIND_OF_ROLE = {
  tree: 'trees', autumn: 'trees', lilac: 'trees', pine: 'trees', twisted: 'trees', dead: 'trees',
  bush: 'plants', fern: 'plants', plant: 'plants', mushroom: 'plants',
  rock: 'rocks', stone: 'stones',
};
const KINDS = ['trees', 'plants', 'rocks', 'stones'];

/** The palette, in order: a heading and the manifest roles it shows. */
export const PALETTE = [
  ['Trees', ['tree']], ['Autumn trees', ['autumn']], ['Lilac trees', ['lilac']], ['Pines', ['pine']],
  ['Twisted and dead', ['twisted', 'dead']], ['Bushes', ['bush']], ['Ferns, plants, mushrooms', ['fern', 'plant', 'mushroom']],
  ['Rocks', ['rock']], ['Stepping stones', ['stone']],
];

/** A friendly name for a pack model: 'CommonTree_3_Autumn' → 'Tree 3 (autumn)'. */
export function pieceName(model) {
  const m = /^(CommonTree|Pine|TwistedTree|DeadTree)_(\d)(?:_(\w+))?$/.exec(model);
  if (m) {
    if (m[1] === 'TwistedTree' || m[1] === 'DeadTree') return m[1] === 'TwistedTree' ? 'Twisted tree' : 'Dead tree'; // (one of each)
    return `${m[1] === 'Pine' ? 'Pine' : 'Tree'} ${m[2]}${m[3] ? ` (${m[3].toLowerCase()})` : ''}`;
  }
  return {
    Bush_Common: 'Bush', Bush_Common_Flowers: 'Flowering bush', Fern_1: 'Fern', Plant_1_Big: 'Big plant', Mushroom_Common: 'Mushrooms',
    Rock_Medium_1: 'Rock 1', Rock_Medium_2: 'Rock 2', RockPath_Round_Wide: 'Stepping stone', Pebble_Round_1: 'Pebble',
  }[model] ?? model.replace(/_/g, ' ');
}

/** model → role, for the placeable models of the pack's manifest roles. */
export function placeable(roles) {
  const out = new Map();
  for (const [role, models] of Object.entries(roles ?? {})) {
    if (!KIND_OF_ROLE[role]) continue;
    for (const m of models) out.set(m, role);
  }
  return out;
}

/** The plan list ('trees', 'plants', 'rocks', 'stones') a model goes in, or null. */
export const kindOf = (model, models) => KIND_OF_ROLE[models.get(model)] ?? null;

/** How far a piece sits into the ground, as planNature sets them (trunks and rocks sink in a little). */
export function sinkFor(kind, model, scale) {
  if (kind === 'trees') return 0.2;
  if (kind === 'rocks') return 0.4 * scale;
  if (kind === 'stones') return -0.02;
  return model === 'Mushroom_Common' ? 0 : 0.05;
}

export const emptyMap = () => ({ version: 0, savedAt: null, removed: [], added: [], land: {}, paths: [], lake: null, ponds: [] });

const round = (v, step) => Math.round(v / step) * step;
const clean = (it) => ({
  model: it.model,
  x: round(it.x, 0.01),
  z: round(it.z, 0.01),
  scale: round(Math.min(MAP_LIMITS.scaleMax, Math.max(MAP_LIMITS.scaleMin, it.scale ?? 1)), 0.001),
  turn: round((((it.turn ?? 0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), 0.001),
});

/** A spatial lookup of the generated pieces by model, in 1 m cells, for matching removals. */
function lookup(items) {
  const cells = new Map();
  for (const it of items) {
    const k = `${it.model}|${Math.floor(it.x)}|${Math.floor(it.z)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  return (model, x, z, taken) => {
    let best = null;
    let bestD = MATCH;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const it of cells.get(`${model}|${Math.floor(x) + i}|${Math.floor(z) + j}`) ?? []) {
          const d = Math.hypot(it.x - x, it.z - z);
          if (d <= bestD && !taken.has(it)) { best = it; bestD = d; }
        }
      }
    }
    return best;
  };
}

/**
 * The generated plan with the edits applied: { plan: { trees, plants, rocks, stones }, skipped } where
 * skipped counts removals that no longer match a piece. The generated plan is not changed; the owner's
 * pieces carry their `id`. groundAt(x, z): the ground's drawn height. shift(x, z): how far the owner moved
 * the ground there (the generated pieces ride on it). pathDistance(x, z): metres to the nearest path the
 * owner drew (generated pieces make way for it, as they do for the built-in ones; the owner's own stay).
 * makesWay(kind, piece, trunk radius, own): whether a piece, the owner's too, is left out for the water.
 */
export function applyEdits(base, edits, { groundAt, roles, shift = null, pathDistance = null, makesWay = null }) {
  const models = placeable(roles);
  const plan = {};
  let skipped = 0;
  for (const kind of KINDS) {
    const list = base[kind] ?? [];
    const gone = new Set();
    const find = lookup(list);
    for (const r of edits?.removed ?? []) {
      if (kindOf(r.model, models) !== kind) continue;
      const hit = find(r.model, r.x, r.z, gone);
      if (hit) gone.add(hit); else skipped++;
    }
    const onPath = (it) => kind !== 'stones' && pathDistance(it.x, it.z) < PATH_WIDTH + (kind === 'trees' ? 2 : 0.8) + (TRUNK[it.model] ?? 0) * it.scale * 0.6;
    plan[kind] = list.filter((it) => !gone.has(it) && !(pathDistance && onPath(it)));
    if (shift) {
      plan[kind] = plan[kind].map((it) => {
        const d = shift(it.x, it.z);
        return d ? { ...it, y: it.y + d } : it;
      });
    }
  }
  const trunk = (it) => (TRUNK[it.model] ?? 0) * it.scale;
  if (makesWay) for (const kind of KINDS) plan[kind] = plan[kind].filter((it) => !makesWay(kind, it, trunk(it), false));
  for (const a of edits?.added ?? []) {
    const kind = kindOf(a.model, models);
    if (!kind || makesWay?.(kind, a, trunk(a), true)) continue;
    plan[kind].push({ id: a.id, model: a.model, x: a.x, y: groundAt(a.x, a.z) - sinkFor(kind, a.model, a.scale), z: a.z, scale: a.scale, turn: a.turn });
  }
  return { plan, skipped };
}

const nextId = (doc) => doc.added.reduce((n, a) => Math.max(n, Number(String(a.id).slice(1)) || 0), 0) + 1;

/** A new document with one more piece; returns { doc, id }. */
export function addItem(doc, item) {
  const id = `a${nextId(doc)}`;
  return { doc: { ...doc, added: [...doc.added, { id, ...clean(item) }] }, id };
}

/**
 * A new document with a piece changed (moved, turned, resized): one of the owner's in place, a generated
 * one removed and added back changed. Returns { doc, id } (the id the piece has now).
 */
export function updateItem(doc, item, changes) {
  if (item.id) {
    const added = doc.added.map((a) => (a.id === item.id ? { id: a.id, ...clean({ ...a, ...changes }) } : a));
    return { doc: { ...doc, added }, id: item.id };
  }
  const removed = [...doc.removed, { model: item.model, x: item.x, z: item.z }];
  return addItem({ ...doc, removed }, { ...item, ...changes });
}

/** A new document without the piece: one of the owner's dropped, a generated one removed. */
export function deleteItem(doc, item) {
  if (item.id) return { ...doc, added: doc.added.filter((a) => a.id !== item.id) };
  return { ...doc, removed: [...doc.removed, { model: item.model, x: item.x, z: item.z }] };
}

/** How many changes a document holds (for the status line): each piece, path and pond, the lake moved, and the reshaped ground as one. */
export const changeCount = (doc) => (doc.added?.length ?? 0) + (doc.removed?.length ?? 0) + (doc.paths?.length ?? 0)
  + (doc.ponds?.length ?? 0) + (doc.lake ? 1 : 0)
  + (Object.keys(doc.land ?? {}).length ? 1 : 0);

/**
 * The piece nearest (x, z) that a click there picks: within its trunk (or about a metre for small pieces),
 * trees first, then rocks, plants and stones. { item, kind } or null.
 */
export function itemAt(plan, x, z) {
  let best = null;
  let bestD = Infinity;
  for (const kind of ['trees', 'rocks', 'plants', 'stones']) {
    for (const it of plan[kind] ?? []) {
      const reach = Math.max(0.9, (TRUNK[it.model] ?? 0.4) * it.scale * 1.6);
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < reach && d < bestD) { best = { item: it, kind }; bestD = d; }
    }
    if (best) return best;
  }
  return null;
}

/** Undo and redo over whole documents (they're small). */
export function createHistory(doc, cap = 200) {
  let past = [];
  let future = [];
  let current = doc;
  let saved = doc;
  return {
    get current() { return current; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** Changes since the last save. */
    get dirty() { return current !== saved; },
    do(next) {
      if (next === current) return current;
      past.push(current);
      if (past.length > cap) past = past.slice(-cap);
      future = [];
      current = next;
      return current;
    },
    undo() {
      if (!past.length) return current;
      future.push(current);
      current = past.pop();
      return current;
    },
    redo() {
      if (!future.length) return current;
      past.push(current);
      current = future.pop();
      return current;
    },
    /** After a save (or a load): this is what's on the server; the history stays, so undo still works. */
    markSaved(next = current) { saved = next; current = next; },
    /** Start over from this document (discard, restore). */
    reset(next) { past = []; future = []; current = next; saved = next; },
  };
}

export const blockKey = (x, z) => `${Math.floor(x / MAP_BLOCK)},${Math.floor(z / MAP_BLOCK)}`;

/** Triangles per land block: Map key → triangles. `triangles`: the manifest's model → triangles. */
export function blockLoad(plan, triangles) {
  const out = new Map();
  for (const kind of KINDS) {
    for (const it of plan[kind] ?? []) {
      const k = blockKey(it.x, it.z);
      out.set(k, (out.get(k) ?? 0) + (triangles[it.model] ?? 0));
    }
  }
  return out;
}

/**
 * Why `piece` ({ model, x, z, scale }) can't go where it is, or null. Both editors ask this (forge.js, and mapDesk.js
 * for the Unity game). kit: { models, triangles, radius, outside, own(model, x, z, scale) (a rule of the place's),
 * wet(x, z, r), groundAt(x, z), solid(x, z, r) }, and how full it may get: { load, limit } (triangles by land
 * block) or { budget, maxPieces, added } (an arena's). `ignore`: the piece itself, when it is being moved.
 */
export function pieceProblem({ model, x, z, scale }, kit, ignore = null) {
  const kind = kindOf(model, kit.models);
  if (Math.hypot(x, z) > kit.radius) return kit.outside ?? 'Outside the map';
  const own = kit.own?.(model, x, z, scale);
  if (own) return own;
  const trunk = (TRUNK[model] ?? 0) * scale;
  if (kit.wet?.(x, z, trunk)) return 'Not in the water or on the ski lift';
  if (kind === 'trees' || kind === 'rocks') {
    const g = kit.groundAt;
    if (Math.hypot(g(x + 1, z) - g(x - 1, z), g(x, z + 1) - g(x, z - 1)) / 2 > MAX_SLOPE) return 'Too steep here';
    if (trunk && !ignore && kit.solid(x, z, trunk)) return 'Too close to a trunk or rock';
  }
  const more = kit.triangles[model] ?? 0;
  if (kit.budget) {
    if (ignore) return null;
    if (kit.added.length >= (kit.maxPieces ?? Infinity)) return 'No more pieces fit in a battle';
    return kit.added.reduce((t, a) => t + (kit.triangles[a.model] ?? 0), more) > kit.budget ? 'Too much detail for a battle (more would slow phones down)' : null;
  }
  const k = blockKey(x, z);
  const extra = ignore && blockKey(ignore.x, ignore.z) === k ? 0 : more;
  return (kit.load.get(k) ?? 0) + extra > kit.limit ? 'This area is full (more would slow phones down)' : null;
}

/** The most an edited block may hold: BUDGET_FACTOR × the busiest block of the generated map. */
export function blockLimit(base, triangles) {
  let most = 0;
  for (const v of blockLoad(base, triangles).values()) most = Math.max(most, v);
  return Math.round(most * BUDGET_FACTOR);
}

/**
 * Where a ray from the camera (origin o, direction d: { x, y, z }) first meets the ground, or null within
 * `max` metres: stepped, then halved down to a few centimetres. groundAt(x, z): the ground's height.
 */
export function groundHit(o, d, groundAt, { max = 600, step = 1 } = {}) {
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  const dx = d.x / len;
  const dy = d.y / len;
  const dz = d.z / len;
  const above = (t) => o.y + dy * t - groundAt(o.x + dx * t, o.z + dz * t);
  if (above(0) < 0) return null;
  let prev = 0;
  for (let t = step; t <= max; t += step) {
    if (above(t) >= 0) { prev = t; continue; }
    let lo = prev;
    let hi = t;
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (above(mid) >= 0) lo = mid; else hi = mid; }
    return { x: o.x + dx * hi, z: o.z + dz * hi, distance: hi };
  }
  return null;
}

/** How tall and wide a piece is for picking it with a click (its upright axis, at scale 1). */
const PICK_SHAPE = { trees: [5, 1.1], rocks: [1.2, 1.3], plants: [0.9, 0.6], stones: [0.25, 0.7] };

/**
 * The piece a click picks: the one whose upright axis passes nearest the ray (within its width), the
 * nearest to the camera when several do. { item, kind } or null.
 */
export function pickAlongRay(plan, o, d, { max = 400 } = {}) {
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  const dir = { x: d.x / len, y: d.y / len, z: d.z / len };
  let best = null;
  let bestT = Infinity;
  for (const kind of ['trees', 'rocks', 'plants', 'stones']) {
    const [height, width] = PICK_SHAPE[kind];
    for (const it of plan[kind] ?? []) {
      // The closest points of the ray o + t·dir (t ≥ 0) and the segment from the piece's foot straight up.
      const wx = o.x - it.x;
      const wy = o.y - it.y;
      const wz = o.z - it.z;
      const b = dir.y;
      const dd = dir.x * wx + dir.y * wy + dir.z * wz;
      const e = wy;
      const denom = 1 - b * b;
      const h = height * it.scale;
      let s = denom > 1e-6 ? (e - b * dd) / denom : 0;
      s = Math.max(0, Math.min(h, s));
      const t = Math.max(0, b * s - dd);
      if (t > max || t >= bestT) continue;
      const gap = Math.hypot(o.x + dir.x * t - it.x, o.y + dir.y * t - (it.y + s), o.z + dir.z * t - it.z);
      if (gap <= width * Math.max(0.6, it.scale)) { best = { item: it, kind }; bestT = t; }
    }
  }
  return best;
}
