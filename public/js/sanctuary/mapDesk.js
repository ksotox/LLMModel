// Map editing for a client that leaves the rules to the server (the Unity game): it says what the player did, and
// gets the changed map back, or why it can't be. The web page's editor (forge.js) asks the same functions directly.
// Pure (no three.js, no DOM): server/worldWorker.js runs it away from the server's own thread.
//
// An edit is one of:
//   { kind: 'place', model, x, z, scale, turn }        { kind: 'remove', piece }
//   { kind: 'change', piece, x?, z?, scale?, turn? }   (piece: { id } or, one that was generated, { model, x, z })
//   { kind: 'brush', brush, radius, strength, dabs: [[x, z, seconds], …], target? }   (target: going on with a stroke)
//   { kind: 'path', points: [[x, z], …] }              { kind: 'removePath', id }
//   { kind: 'water', id, x, z, radius }                (id: 'new' (a pond), 'lake' or a pond's) 
//   { kind: 'removeWater', id }                        (the lake: back where the game puts it)
//   { kind: 'rename', name }                           (an arena)

import { addPath, brush, BRUSHES, dabAmount, deletePath, drawnLine, FIXED_GROUND, LAND, landField, lineLength, lineProblem, packLand, steepest } from './landEdits.js';
import { addItem, blockLimit, blockLoad, deleteItem, kindOf, MAP_LIMITS, pieceProblem, placeable, updateItem } from './mapEdits.js';
import { solidIndex } from './natureLayout.js';
import { MOVE } from './player.js';
import { lakeFill, landKeep, terrainHeight } from './terrain.js';
import { addPond, removeWater, updateWater, WATER } from './waterEdits.js';
import { describeWorld, lakeBlocked, pathWet, pieceWet, shapeWorld, waterPlaceProblem, worldBase } from './worldPlan.js';
import { ARENA_BASES, ARENA_LIMITS, keepClear, pieceFootprint } from '../battle/arenaPieces.js';

/** Most spots of one brush stroke (at 30 a second: over a minute). */
export const MAX_DABS = 2400;
const KEPT = 3; // maps remembered
const MATCH = 0.02;
const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const problem = (text) => ({ problem: text });
const same = (a, piece) => (piece?.id ? a.id === piece.id : !a.id && a.model === piece?.model && Math.hypot(a.x - piece.x, a.z - piece.z) < MATCH);

/** What an edit is about must at least be numbers in reach; the rest is asked below. */
const spot = (e) => Number.isFinite(number(e.x)) && Number.isFinite(number(e.z));
const size = (v) => number(v) >= MAP_LIMITS.scaleMin && number(v) <= MAP_LIMITS.scaleMax;

/** Placing, changing and removing pieces, the same on a map and in an arena. `pieces`: all that stand there. */
function pieceEdit(doc, edit, pieces, why) {
  if (edit.kind === 'place') {
    if (!spot(edit) || !size(edit.scale) || !Number.isFinite(number(edit.turn))) return problem('That piece can’t be read');
    const no = why(edit);
    if (no) return problem(no);
    const { doc: next, id } = addItem(doc, edit);
    return { doc: next, piece: id };
  }
  const item = pieces.find((p) => same(p, edit.piece));
  if (!item) return problem('That piece is no longer there');
  if (edit.kind === 'remove') return { doc: deleteItem(doc, item), piece: null };
  const to = { x: edit.x ?? item.x, z: edit.z ?? item.z, scale: edit.scale ?? item.scale, turn: edit.turn ?? item.turn };
  if (!spot(to) || !size(to.scale) || !Number.isFinite(number(to.turn))) return problem('That change can’t be read');
  const no = edit.x != null || edit.z != null ? why({ ...to, model: item.model }, item) : null; // (turned or resized: it stands there already)
  if (no) return problem(no);
  const { doc: next, id } = updateItem(doc, item, to);
  return { doc: next, piece: id };
}

/**
 * The desk for the Sanctuary's map. kit: { roles, triangles } of the nature manifest. Making one takes about a second
 * (the land without edits); after that a map takes a few hundredths.
 */
export function createMapDesk({ roles, triangles = {} }) {
  const models = placeable(roles);
  const base = worldBase();
  const limit = blockLimit(base.nature, triangles);
  // The last maps looked at, worked out: an edit is asked of the map the one before it made.
  const views = new Map();
  const open = (doc) => {
    const key = JSON.stringify([doc.removed, doc.added, doc.land, doc.paths, doc.lake, doc.ponds]);
    const view = views.get(key) ?? { shaped: shapeWorld(doc, roles, base) };
    views.delete(key);
    views.set(key, view);
    if (views.size > KEPT) views.delete(views.keys().next().value);
    return view;
  };
  const worldOf = (doc) => {
    const view = open(doc);
    return view.described ??= describeWorld(view.shaped);
  };
  const heights = new Map();
  /** The land without the owner's brushes (what they work on). */
  const landBase = (moved) => (x, z) => {
    const k = `${moved}${x},${z}`;
    if (!heights.has(k)) { if (heights.size > 2e5) heights.clear(); heights.set(k, terrainHeight(x, z) + (moved ? lakeFill(x, z) : 0)); }
    return heights.get(k);
  };

  const pieceWhy = (view) => {
    const { shaped } = view;
    view.load ??= blockLoad(shaped.plan, triangles);
    view.solid ??= solidIndex([...shaped.plan.trees, ...shaped.plan.rocks]);
    return (piece, ignore) => pieceProblem(piece, {
      models, triangles, radius: MAP_LIMITS.radius, groundAt: shaped.drawnAt, solid: view.solid, load: view.load, limit,
      wet: (x, z, r) => pieceWet(shaped.waters, shaped.builtAt, x, z, r),
    }, ignore);
  };

  const edits = {
    brush(doc, { shaped }, { brush: kind, radius, strength, dabs, target }) {
      if (!BRUSHES.includes(kind) || !(radius >= LAND.brushMin && radius <= LAND.brushMax) || !(strength >= 1 && strength <= 15)) return problem('That brush can’t be read');
      if (!Array.isArray(dabs) || !dabs.length || dabs.length > MAX_DABS || !dabs.every((d) => Array.isArray(d) && d.length === 3 && d.every((v) => Number.isFinite(number(v))) && Math.hypot(d[0], d[1]) < 320)) return problem('That stroke can’t be read');
      const { waters } = shaped;
      const [x0, z0] = dabs[0];
      const goesOn = Number.isFinite(number(target));
      if (!goesOn && (waters.under(x0, z0) || landKeep(x0, z0, !waters.lake.moved) < 0.05)) return problem(FIXED_GROUND);
      const field = landField(doc.land);
      const baseAt = landBase(waters.lake.moved);
      const level = goesOn ? target : shaped.drawnAt(x0, z0);
      for (const [x, z, seconds] of dabs) brush(field, { kind, x, z, radius, amount: dabAmount(kind, strength, Math.min(0.1, Math.max(0, seconds))), target: level, baseAt });
      return { doc: { ...doc, land: packLand(field, doc.land) }, target: level };
    },
    path(doc, { shaped }, { points }) {
      if (!Array.isArray(points) || points.length < 2 || points.length > LAND.points || !points.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(number(v))))) return problem('A path needs at least two spots');
      if ((doc.paths?.length ?? 0) >= LAND.paths) return problem(`At most ${LAND.paths} paths: delete one first`);
      const kit = { radius: MAP_LIMITS.radius, wetAt: (x, z) => pathWet(shaped.waters, shaped.drawnAt, x, z), groundAt: shaped.drawnAt, maxClimb: MOVE.maxClimb };
      const outside = points.find(([x, z]) => Math.hypot(x, z) > MAP_LIMITS.radius);
      const no = outside ? 'Outside the map' : lineProblem(points, kit);
      return no ? problem(no) : { doc: addPath(doc, points).doc };
    },
    removePath: (doc, _view, { id }) => ({ doc: deletePath(doc, id) }),
    water(doc, { shaped }, { id, x, z, radius }) {
      if (!spot({ x, z }) || !Number.isFinite(number(radius))) return problem('That water can’t be read');
      if (id === 'new' ? (doc.ponds?.length ?? 0) >= WATER.ponds : id !== 'lake' && !doc.ponds?.some((p) => p.id === id)) return problem(id === 'new' ? `At most ${WATER.ponds} ponds: delete one first` : 'That pond is no longer there');
      const [least, most] = id === 'lake' ? [WATER.lakeMin, WATER.lakeMax] : [WATER.pondMin, WATER.pondMax];
      const w = { id, x, z, r: Math.min(most, Math.max(least, radius)) };
      const no = waterPlaceProblem(shaped.waters, shaped.own, w);
      if (no) return problem(no);
      return { doc: id === 'new' ? addPond(doc, w).doc : updateWater(doc, id, w) };
    },
    removeWater(doc, { shaped }, { id }) {
      if (id === 'lake' && lakeBlocked(shaped.waters)) return problem('A pond is where the lake was: move it first');
      return { doc: removeWater(doc, id) };
    },
  };

  return {
    /** The map as a client sees it: { world, heights } (worldPlan.js). */
    world: worldOf,
    /** What is different in the world of map `b` from map `a`'s (worldChanges below). */
    changes: (a, b) => worldChanges(worldOf(a), worldOf(b)),
    /** { doc, piece } (the map with the edit, and the piece it was about), or { problem }. */
    edit(doc, edit) {
      if (['place', 'change', 'remove'].includes(edit?.kind)) {
        const view = open(doc);
        if (edit.kind === 'place' && !kindOf(edit.model, models)) return problem('That piece can’t be read');
        return pieceEdit(doc, edit, Object.values(view.shaped.plan).flat(), pieceWhy(view));
      }
      return Object.hasOwn(edits, edit?.kind) ? edits[edit.kind](doc, open(doc), edit) : problem('That change can’t be read');
    },
    /** The owner's paths and the map's waters, as a list to pick from. */
    lists(doc) {
      const { waters, drawnAt } = open(doc).shaped;
      return {
        paths: (doc.paths ?? []).map((p) => {
          const line = drawnLine(p.points);
          return { id: p.id, length: Math.round(lineLength(line)), steep: steepest(line, drawnAt) > MOVE.maxClimb };
        }),
        waters: [{ id: 'lake', x: waters.lake.x, z: waters.lake.z, radius: waters.lake.shore, moved: waters.lake.moved }, ...(doc.ponds ?? []).map((p) => ({ id: p.id, x: p.x, z: p.z, radius: p.r, moved: false }))],
      };
    },
  };
}

const sameText = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What a client that shows world `a` ({ world, heights }) has to do to show `b`: { ground, nature: { gone, came }, waters,
 * paths, habitats, props }. ground: the part that moved, { i, j, width, depth, heights } (a Float32Array of those points, row by row),
 * or null. gone ({ model, x, z }) goes before came; a piece that only sits higher is in both. waters, paths, habitats (the
 * shore goes with the lake), props: all of them, or null when they are the same.
 */
export function worldChanges(a, b) {
  const { points } = b.world.ground;
  let [i0, i1, j0, j1] = [points, -1, points, -1];
  for (let j = 0, p = 0; j < points; j++) {
    for (let i = 0; i < points; i++, p++) {
      if (a.heights[p] === b.heights[p]) continue;
      if (i < i0) i0 = i;
      if (i > i1) i1 = i;
      if (j < j0) j0 = j;
      j1 = j;
    }
  }
  let ground = null;
  if (i1 >= 0) {
    const width = i1 - i0 + 1;
    const depth = j1 - j0 + 1;
    const heights = new Float32Array(width * depth);
    for (let j = 0; j < depth; j++) heights.set(b.heights.subarray((j0 + j) * points + i0, (j0 + j) * points + i1 + 1), j * width);
    ground = { i: i0, j: j0, width, depth, heights };
  }
  const gone = {};
  const came = {};
  const key = (p) => `${p.id ?? ''}|${p.model}|${p.x}|${p.y}|${p.z}|${p.scale}|${p.turn}`;
  for (const kind of Object.keys(b.world.nature)) {
    const before = new Set(a.world.nature[kind].map(key));
    const after = new Set(b.world.nature[kind].map(key));
    gone[kind] = a.world.nature[kind].filter((p) => !after.has(key(p))).map(({ model, x, z }) => ({ model, x, z }));
    came[kind] = b.world.nature[kind].filter((p) => !before.has(key(p)));
  }
  const changed = (name) => (sameText(a.world[name], b.world[name]) ? null : b.world[name]);
  return { ground, nature: { gone, came }, waters: changed('waters'), paths: changed('paths'), habitats: changed('habitats'), props: changed('props') };
}

/** An edit of an arena (arenaPieces.js): { doc, piece } or { problem }, as above. kit: { roles, triangles }. */
export function editArena(doc, edit, { roles, triangles = {} }) {
  const models = placeable(roles);
  if (edit?.kind === 'rename') {
    const name = String(edit.name ?? '').trim().replace(/\s+/g, ' ');
    return !name ? problem('Give the arena a name') : name.length > ARENA_LIMITS.name ? problem(`The name is too long (at most ${ARENA_LIMITS.name} letters)`) : { doc: { ...doc, name } };
  }
  if (!['place', 'change', 'remove'].includes(edit?.kind) || (edit.kind === 'place' && !kindOf(edit.model, models))) return problem('That change can’t be read');
  const trees = doc.added.filter((a) => ['trees', 'rocks'].includes(kindOf(a.model, models)));
  return pieceEdit(doc, edit, doc.added, (piece, ignore) => pieceProblem(piece, {
    models, triangles, radius: ARENA_BASES[doc.base].radius, outside: 'Outside the arena', groundAt: () => 0, solid: solidIndex(trees),
    own: (model, x, z, scale) => keepClear(x, z, pieceFootprint(model, scale)), budget: ARENA_LIMITS.triangles, maxPieces: ARENA_LIMITS.pieces, added: doc.added,
  }, ignore));
}
