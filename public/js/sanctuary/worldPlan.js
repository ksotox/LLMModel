// The Sanctuary's whole world as data: the ground, water, paths, habitats and nature, with the owner's map
// edits applied. Two users: battle/world.js draws with these rules, and the server (server/worldWorker.js)
// runs sanctuaryWorld() to hand the same world to a client that isn't a web page (contracts/).
// Pure (no three.js, no DOM). Metres, y up, the plaza at the origin, north towards -z.

import { drawnLine, landField, steepest } from './landEdits.js';
import { onMesh } from './landShape.js';
import { applyEdits, changeCount } from './mapEdits.js';
import { planNature, TRUNK } from './natureLayout.js';
import { pathLookup, shoreLine } from './paths.js';
import { MOVE } from './player.js';
import { addTraversalLedge, moveShore, planHabitats } from './habitatPlan.js';
import {
  inLakeWater, LAKE, lakeDistance, lakeFill, landKeep, LIFT, liftLineDistance, meshHeight, PATH_WIDTH, pathDistance, PATHS,
  SHORE_SAND, shoreRadius, TERRAIN_SIZE, terrainHeight, WATER_KEEP_OUT,
} from './terrain.js';
import { createWaters, WATER, waterProblem, watersOf } from './waterEdits.js';
import { HABITATS } from './zoo.js';

/** The plaza's radius. */
export const PLAZA_R = 6.2;
/** Squares a side of the ground's mesh on a computer (phones draw a coarser one). */
export const GROUND_SEGMENTS = 340;
export const LIFT_PADS = [LIFT.base, LIFT.top];
/** The built-in paths without the one to the lake's own place, for when the owner moved the lake. */
export const INLAND_PATHS = pathLookup(PATHS.lines.filter((l) => l.id !== 'shore'));

/** Where no generated tree, plant or rock may stand within r of (x, z). */
export const natureClear = (x, z, r) => Math.hypot(x, z) < PLAZA_R + 13 + r
  || lakeDistance(x, z) < SHORE_SAND + r
  || liftLineDistance(x, z) < 8.5 + r
  || LIFT_PADS.some((p) => Math.hypot(x - p.x, z - p.z) < 9 + r)
  || HABITATS.some((h) => h.id !== 'meadow' && Math.hypot(x - h.x, z - h.z) < h.r * (h.id === 'woods' ? 0.55 : 0.85) + r)
  || pathDistance(x, z) < PATH_WIDTH + 1 + r; // (the paths stay open)

/** The Sanctuary's water and the ground as it shapes it (waterEdits.js), with the game's own lake. */
export const sanctuaryWaters = () => createWaters({
  home: { x: LAKE.x, z: LAKE.z, level: LAKE.level, shore: shoreRadius() }, homeReach: SHORE_SAND + 10,
  baseAt: terrainHeight, fill: lakeFill, keep: landKeep,
});

/** The owner's waters that still fit (the game may have moved something there in an update). */
export const fittingWaters = (list) => list.filter((w) => !waterProblem(w, { circles: WATER_KEEP_OUT, lift: liftLineDistance }));

/** The level of the water deep enough to swim in at (x, z), or null. shift(x, z): how far the ground moved. */
export function waterLevelAt(waters, shift, x, z) {
  if (!waters.lake.moved && inLakeWater(x, z)) return LAKE.level;
  const w = waters.under(x, z);
  return w && terrainHeight(x, z) + shift(x, z) < w.level - 0.15 ? w.level : null;
}

/**
 * Whether a piece makes way for the owner's water: in it, on the moved lake's beach (what was generated
 * there), or a stepping stone of the path to the lake's old place.
 */
export function makesWay(waters, kind, { x, z }, trunk, own) {
  if (waters.under(x, z, 0.5 + trunk)) return true;
  if (own || !waters.lake.moved) return false;
  if (kind === 'stones') return pathDistance(x, z) < PATH_WIDTH + 0.5 && INLAND_PATHS.distance(x, z) > PATH_WIDTH + 0.5;
  return waters.under(x, z, WATER.beach + trunk)?.id === 'lake';
}

/**
 * The paths the owner drew, as lines; and with the lake moved, one from the plaza to its new sign, where
 * one can be walked straight there. drawnAt(x, z): the ground as drawn.
 */
export function ownPathLines(paths, waters, drawnAt) {
  const lines = paths.map((p) => ({ id: p.id, points: drawnLine(p.points) })).filter((l) => l.points.length > 1);
  if (waters.lake.moved) {
    const line = shoreLine(waters.lake);
    const open = line.points.every(([x, z]) => !waters.under(x, z, PATH_WIDTH + 1) && liftLineDistance(x, z) > PATH_WIDTH + 3
      && !WATER_KEEP_OUT.some((c) => c.name !== 'the plaza' && Math.hypot(x - c.x, z - c.z) < c.r * 0.75));
    if (open && steepest(line.points, drawnAt) < MOVE.maxClimb) lines.push(line);
  }
  return lines;
}

/** Where the habitats' trees, rocks and ruins stand (the lake where the game puts it: moveShore() follows a move). */
export const sanctuaryHabitats = (inWater, lake) => planHabitats({ inWater, lake, onPath: (x, z, room) => pathDistance(x, z) < PATH_WIDTH + room });

const round = (v, step) => (Math.round(v / step) * step || 0); // (|| 0: no -0)
const mm = (v) => Number(round(v, 0.001).toFixed(3));
const fine = (v) => Number(round(v, 0.0001).toFixed(4));

/**
 * The world with this map (mapEdits.js emptyMap) applied: { world, heights }. `world` is plain data, as
 * contracts/openapi.yaml describes it (SanctuaryWorld, without the addresses); `heights` a Float32Array of
 * the ground as drawn, row by row from (-size/2, -size/2), x running fastest. `roles`: the nature
 * manifest's. Takes about a second.
 */
export function sanctuaryWorld(map, roles) {
  const points = GROUND_SEGMENTS + 1;
  const spacing = TERRAIN_SIZE / GROUND_SEGMENTS;
  const half = TERRAIN_SIZE / 2;
  const waters = sanctuaryWaters();
  const field = landField(map.land);
  waters.setLand(field, []);
  waters.set(fittingWaters(watersOf(map)));

  // The ground, at the mesh's points (rounded as the graphics card holds them).
  const heights = new Float32Array(points * points);
  const moved = new Float32Array(points * points);
  for (let j = 0, p = 0; j < points; j++) {
    const z = Math.fround(j * spacing - half);
    for (let i = 0; i < points; i++, p++) {
      const x = Math.fround(i * spacing - half);
      const base = Math.fround(terrainHeight(x, z) - 0.03);
      moved[p] = waters.shape(x, z, base, field.at(x, z));
      heights[p] = base + moved[p];
    }
  }
  const shift = (x, z) => onMesh(x, z, GROUND_SEGMENTS, TERRAIN_SIZE, (i, j) => moved[j * points + i]);
  const builtAt = (x, z) => meshHeight(x, z, GROUND_SEGMENTS);
  const drawnAt = (x, z) => builtAt(x, z) + shift(x, z);

  // Paths, habitats, nature.
  const own = ownPathLines(map.paths, waters, drawnAt);
  const ownLookup = own.length ? pathLookup(own) : null;
  const { lake } = waters;
  const props = sanctuaryHabitats(inLakeWater, { x: LAKE.x, z: LAKE.z, shore: shoreRadius() });
  const ledge = addTraversalLedge(props, (x, z) => terrainHeight(x, z));
  const slab = props.find((p) => p.ledge);
  moveShore(props, lake);
  const { plan } = applyEdits(planNature({ heightAt: builtAt, clear: natureClear, paths: PATHS.lines }), map, {
    groundAt: drawnAt, roles, shift, pathDistance: ownLookup && ownLookup.distance,
    makesWay: waters.list.length ? (kind, it, trunk, mine) => makesWay(waters, kind, it, trunk, mine) : null,
  });
  const piece = (it) => ({
    ...(it.id ? { id: it.id } : {}), model: it.model, x: mm(it.x), y: mm(it.y), z: mm(it.z), scale: mm(it.scale), turn: fine(it.turn),
    ...(TRUNK[it.model] ? { radius: mm(TRUNK[it.model] * it.scale) } : {}),
  });
  const line = (l) => ({ id: l.id, points: l.points.map(([x, z]) => [mm(x), mm(z)]) });
  const at = (p) => ({ x: mm(p.x), y: mm(p.y), z: mm(p.z) });

  const world = {
    mapVersion: map.version,
    savedAt: map.savedAt ?? null,
    changes: changeCount(map),
    ground: { size: TERRAIN_SIZE, points, min: mm(heights.reduce((a, b) => Math.min(a, b))), max: mm(heights.reduce((a, b) => Math.max(a, b))) },
    plaza: { x: 0, z: 0, radius: PLAZA_R },
    start: { x: 0, z: 4, facing: fine(Math.PI) },
    waters: [
      { id: 'lake', x: mm(lake.x), z: mm(lake.z), radius: mm(lake.shore), level: mm(lake.level) },
      ...waters.list.filter((w) => w.id !== 'lake').map((w) => ({ id: w.id, x: mm(w.x), z: mm(w.z), radius: mm(w.r), level: mm(w.level) })),
    ],
    paths: { halfWidth: PATH_WIDTH, lines: [...(lake.moved ? INLAND_PATHS : PATHS).lines, ...own].map(line) },
    habitats: HABITATS.map((h) => {
      const here = h.id === 'shore' ? lake : h;
      return { id: h.id, name: h.name, types: h.types, x: mm(here.x), z: mm(here.z), radius: h.r, ...(h.ring ? { ring: h.ring } : {}) };
    }),
    props: props.map((p) => ({
      kind: p.kind, habitat: p.habitat, ...(p.name ? { name: p.name } : {}),
      x: mm(p.x), y: mm(drawnAt(p.x, p.z)), z: mm(p.z), turn: fine(p.turn), size: mm(p.size), ...(p.solid ? { radius: p.solid } : {}),
    })),
    ledge: ledge && { x: mm(ledge.x), z: mm(ledge.z), width: mm(ledge.width), depth: mm(ledge.depth), turn: fine(slab.turn), bottom: mm(ledge.bottom), top: mm(ledge.top) },
    lift: { base: at(LIFT.base), top: at(LIFT.top), padRadius: LIFT.pad },
    nature: Object.fromEntries(['trees', 'plants', 'rocks', 'stones'].map((kind) => [kind, plan[kind].map(piece)])),
  };
  return { world, heights };
}
