// The owner's water in the Sanctuary (✎ Edit map → Water, roadmap E3): the lake moved or resized, and
// ponds. Pure (no three.js): tested in Node, and server/maps.js checks a saved map with the same limits.
//
//   lake:  null (where the game puts it) or { x, z, r }
//   ponds: [{ id: 'w1', x, z, r }]                        (r: the water's radius in metres)
//
// Water levels are never stored. Water finds its own level: just under the lowest ground round its rim, so
// a pond on a hillside cuts into the slope and never hangs in the air, and one whose bank is dug lower
// drops with it. The bowl is laid over the ground (the generated land and the owner's brushes), so taking
// a pond away brings the ground back exactly as it was.

export const WATER = {
  ponds: 12,
  pondMin: 5, pondMax: 25, // (smaller than 5 m, a phone's coarser ground would have no point under water)
  lakeMin: 8, lakeMax: 25,
  bank: 7, // metres from the water's edge out to untouched ground
  depth: 1.8, below: 0.4, // metres deep in the middle, and the level under the lowest ground of the rim
  cut: 3.5, // the rim may differ this much (m) before the spot is too steep for water
  beach: 5, // the lake's sand reaches this far past its edge
};

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (v, step) => Math.round(v / step) * step;
const cm = (v) => Math.round(v * 100) / 100;

/** The least and most a lake or a pond may measure (its radius). */
export const sizesOf = (id) => (id === 'lake' ? [WATER.lakeMin, WATER.lakeMax] : [WATER.pondMin, WATER.pondMax]);
const clampSize = (id, r) => { const [lo, hi] = sizesOf(id); return round(Math.min(hi, Math.max(lo, r)), 0.5); };

/** A document's own waters in one list ([{ id, x, z, r }]; the lake only once it was moved or resized). */
export const watersOf = (doc) => [...(doc?.lake ? [{ id: 'lake', ...doc.lake }] : []), ...(doc?.ponds ?? [])];

/** A new document with one more pond; returns { doc, id }. */
export function addPond(doc, { x, z, r }) {
  const ponds = doc.ponds ?? [];
  const id = `w${ponds.reduce((n, p) => Math.max(n, Number(String(p.id).slice(1)) || 0), 0) + 1}`;
  return { doc: { ...doc, ponds: [...ponds, { id, x: cm(x), z: cm(z), r: clampSize(id, r) }] }, id };
}

/** A new document with the lake ('lake') or a pond moved or resized to { x, z, r }. */
export function updateWater(doc, id, { x, z, r }) {
  const at = { x: cm(x), z: cm(z), r: clampSize(id, r) };
  if (id === 'lake') return { ...doc, lake: at };
  return { ...doc, ponds: (doc.ponds ?? []).map((p) => (p.id === id ? { id, ...at } : p)) };
}

/** A new document without that pond, or with the lake back where the game puts it. */
export const removeWater = (doc, id) => (id === 'lake' ? { ...doc, lake: null } : { ...doc, ponds: (doc.ponds ?? []).filter((p) => p.id !== id) });

/** The lowest and highest ground round a water's rim, from its edge out to the end of its bank. */
export function rimOf(w, ground) {
  let low = Infinity;
  let high = -Infinity;
  for (const d of [w.r, w.r + WATER.bank / 2, w.r + WATER.bank]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const h = ground(w.x + Math.cos(a) * d, w.z + Math.sin(a) * d);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  return { low, high };
}

/** The ground at `d` metres from the middle of water `w` ({ r, level }), where it was at height h. */
export function bowl(w, d, h) {
  if (d >= w.r + WATER.bank) return h;
  if (d < w.r) {
    const t = Math.max(0, (d - w.r * 0.35) / (w.r * 0.65));
    return Math.min(h, w.level - WATER.depth * (1 - (smooth(0, 1, t) + t * t) / 2)); // (a deeper hole stays)
  }
  const edge = w.level + (WATER.below - 0.05) * smooth(w.r, w.r + 1.5, d); // a low lip, then up or down to the ground
  return edge + (h - edge) * smooth(w.r, w.r + WATER.bank, d);
}

/**
 * Why water can't go at w ({ id, x, z, r }), or null. `rules`: { radius (the map's), circles: [{ x, z, r,
 * name }] (what keeps its ground), lift(x, z) (metres to the ski lift's line), lines: [{ points }] (dirt
 * paths), pathWidth, waters (the others), ground(x, z)? (without it only the places are checked) }.
 */
export function waterProblem(w, { radius = 290, circles = [], lift = () => Infinity, lines = [], pathWidth = 1.35, waters = [], ground = null }) {
  const reach = w.r + WATER.bank;
  if (Math.hypot(w.x, w.z) + reach > radius) return 'Too near the edge of the map';
  for (const c of circles) if (dist(c, w) < c.r + reach) return `Too close to ${c.name}`;
  if (lift(w.x, w.z) < 6 + reach) return 'Too close to the ski lift';
  for (const o of waters) if (o.id !== w.id && dist(o, w) < o.r + reach) return 'Too close to other water';
  for (const { points } of lines) {
    if (points.some(([x, z]) => Math.hypot(x - w.x, z - w.z) < w.r + pathWidth + 1)) return 'A dirt path runs here';
  }
  if (ground) {
    const { low, high } = rimOf(w, ground);
    if (high - low > WATER.cut) return 'Too steep for water: flatten the ground first';
  }
  return null;
}

const key = (w) => `${w.id}:${w.x},${w.z},${w.r}`;
const boxOf = (w, reach) => ({ minX: w.x - reach, maxX: w.x + reach, minZ: w.z - reach, maxZ: w.z + reach });
const touches = (w, b) => { const r = w.r + WATER.bank; return w.x + r >= b.minX && w.x - r <= b.maxX && w.z + r >= b.minZ && w.z - r <= b.maxZ; };

/**
 * All the Sanctuary's water, and the ground as it shapes it. kit: { home: { x, z, shore, level } (the
 * game's own lake), homeReach (how far round it the ground is its), baseAt(x, z) (the generated land),
 * fill(x, z) (metres that fill the game's lake in), keep(x, z, homeLake) (how much of the owner's brushes
 * shows, 0–1) }.
 *
 * set(waters) and setLand(field, boxes) return the boxes of ground that changed; shape(x, z, h, change)
 * gives how far the ground moves in all (landShape.js calls it for the mesh's points).
 */
export function createWaters({ home, homeReach, baseAt, fill, keep }) {
  let field = null;
  let list = []; // the owner's waters, each with its level
  let lake = null; // the lake among them, or null: the game's own
  let lakeNow = { ...home, moved: false };
  const settle = () => { lakeNow = lake ? { x: lake.x, z: lake.z, level: lake.level, shore: lake.r, moved: true } : { ...home, moved: false }; };
  /** The ground before any water is laid on it (`filled`: with the game's lake filled in). */
  const before = (x, z, h, change, filled = Boolean(lake)) => h + (filled ? fill(x, z) : 0) + (change ? change * keep(x, z, !filled) : 0);
  const ground = (x, z, filled) => before(x, z, baseAt(x, z), field?.at(x, z) ?? 0, filled);
  const level = (w) => { w.level = rimOf(w, ground).low - WATER.below; };
  const under = (x, z, pad = 0) => list.find((w) => Math.hypot(x - w.x, z - w.z) < w.r + pad) ?? null;

  return {
    ground,
    get list() { return list; },
    /** The lake now: { x, z, level, shore (its radius), moved }. */
    get lake() { return lakeNow; },
    /** The owner's water within `pad` metres of (x, z), or null (the game's own lake is not in it). */
    under,
    set(waters) {
      const next = waters.map((w) => ({ ...w }));
      const was = new Set(list.map(key));
      const now = new Set(next.map(key));
      const boxes = [...list.filter((w) => !now.has(key(w))), ...next.filter((w) => !was.has(key(w)))].map((w) => boxOf(w, w.r + WATER.bank));
      const own = next.find((w) => w.id === 'lake') ?? null;
      if (Boolean(own) !== Boolean(lake)) boxes.push(boxOf(home, homeReach));
      list = next;
      lake = own;
      list.forEach(level);
      settle();
      return boxes;
    },
    setLand(next, boxes) {
      field = next;
      const out = [...boxes];
      for (const w of list) {
        if (!boxes.some((b) => touches(w, b))) continue;
        const old = w.level;
        level(w);
        if (w.level !== old) out.push(boxOf(w, w.r + WATER.bank)); // (it found a new level: all of it moves)
      }
      settle();
      return out;
    },
    shape(x, z, h, change) {
      let y = before(x, z, h, change);
      for (const w of list) y = bowl(w, Math.hypot(x - w.x, z - w.z), y);
      return y - h;
    },
  };
}
