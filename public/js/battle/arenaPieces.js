// Custom battle arenas (the owner's ✎ arena editor, roadmap E2): a base arena plus pieces of the nature
// pack placed round the field. Plain data and maths (no DOM, no three.js), shared by the editor, the
// battle, the server's checks (server/maps.js) and the tests.
//
// An arena document: { id, name, base, version, savedAt, removed: [], added: [{ id, model, x, z, scale, turn }] }
// (the same shape as the Sanctuary's map edits, sanctuary/mapEdits.js, so the same editor works on it;
// a base arena's own scenery isn't removable, so `removed` stays empty).

import { TRUNK } from '../sanctuary/natureLayout.js';
import { kindOf } from '../sanctuary/mapEdits.js';
import { ARENA_RULES } from './realtime.js';

/** The base arenas a custom one can start from, and how far out pieces may go (m from the centre). */
export const ARENA_BASES = {
  meadow: { radius: 34 }, // the grass round the field, short of the lake
  night: { radius: 19.5 }, // the pitch, inside the stadium's wall
  league: { radius: 18.5 }, // the paving, inside the coliseum's wall
  floating: { radius: 10.8 }, // the deck (beyond it is the pit)
  beach: { radius: 12.5 }, // the sand, short of the sea
};

export const ARENA_LIMITS = {
  pieces: 300,
  triangles: 500000, // all pieces together (a battle is drawn on phones too)
  arenas: 50,
  name: 40, // characters
};

/** Where the Pokémon start and the trainers stand: a line across the field kept clear of pieces. */
const LINE = { half: 7.2, width: 1.7 };
const LINE_DIR = [Math.SQRT1_2, -Math.SQRT1_2]; // from Player 1's corner (−x, +z) to the opponent's (+x, −z)
/** The battle camera looks across the field from this side (scene.js camBase): nothing tall in its way. */
const CAMERA_DIR = (() => { const l = Math.hypot(-4.4, 6.4); return [-4.4 / l, 6.4 / l]; })();
const CAMERA_CONE = Math.cos((30 * Math.PI) / 180);

/** The same as plain numbers, for a client that shows it: the line (a to b, `width` either side) and the view (a cone from the middle, past `from` metres). */
export const KEEP_CLEAR = {
  line: { ax: -LINE.half * LINE_DIR[0], az: -LINE.half * LINE_DIR[1], bx: LINE.half * LINE_DIR[0], bz: LINE.half * LINE_DIR[1], width: LINE.width },
  view: { x: CAMERA_DIR[0], z: CAMERA_DIR[1], cos: CAMERA_CONE, from: 3.5 },
};

/**
 * Why nothing may stand at (x, z) with radius r in a battle arena (null: it may): the battle line where
 * the Pokémon start and the trainers stand, and the view from the battle camera.
 */
export function keepClear(x, z, r = 0) {
  const along = Math.max(-LINE.half, Math.min(LINE.half, x * LINE_DIR[0] + z * LINE_DIR[1]));
  if (Math.hypot(x - along * LINE_DIR[0], z - along * LINE_DIR[1]) < LINE.width + r) return 'On the battle line (the Pokémon and trainers stand there)';
  const d = Math.hypot(x, z);
  if (d > KEEP_CLEAR.view.from && (x * CAMERA_DIR[0] + z * CAMERA_DIR[1]) / d > CAMERA_CONE) return 'In front of the battle camera';
  return null;
}

/** Whether a base arena can have pieces (the Reef, under the sea, can't yet). */
export const editableBase = (base) => Object.hasOwn(ARENA_BASES, base);

/** How much ground a piece covers (m): its trunk for trees and rocks, a little for the rest. */
export const pieceFootprint = (model, scale) => Math.max(0.15, (TRUNK[model] ?? 0.25) * scale);

/**
 * Why a piece can't stand at (x, z) in an arena on `base` (null: it can). The editor shows it and the
 * server (server/maps.js) refuses a save with it, so the two always agree.
 */
export function arenaProblem(base, x, z, model, scale = 1) {
  if (!editableBase(base)) return 'This arena can’t have pieces yet';
  if (!(Math.hypot(x, z) <= ARENA_BASES[base].radius)) return 'Outside the arena';
  return keepClear(x, z, pieceFootprint(model, scale));
}

/**
 * The pieces a real-time battle bumps into: circles { x, z, r, h } for tree trunks (any height: they
 * stop everything) and rocks (low: a jump clears them), only those reaching into the field. Plants,
 * bushes and stepping stones are walked through.
 */
export function arenaObstacles(added, models, arena = 'meadow') {
  const field = (ARENA_RULES[arena] ?? ARENA_RULES.meadow).radius;
  const out = [];
  for (const it of added ?? []) {
    const kind = kindOf(it.model, models);
    if (kind !== 'trees' && kind !== 'rocks') continue;
    const r = Math.max(0.2, (TRUNK[it.model] ?? 0.3) * (kind === 'rocks' ? 0.8 : 1) * it.scale);
    if (Math.hypot(it.x, it.z) - r > field) continue;
    out.push({ x: it.x, z: it.z, r, h: kind === 'rocks' ? 0.9 * it.scale : Infinity });
  }
  return out;
}

/** A short id for a new arena from its name ('Rock Garden' → 'rock-garden'), unique among `taken`. */
export function arenaId(name, taken = new Set()) {
  const base = String(name ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'arena';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export const ARENA_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
