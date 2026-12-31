// A creature's bones as plain names and numbers (no three.js; the Unity game follows it, unity/README.md):
// which bone is which by its name (animate.js turns them), and where bones go in a model that has none
// (autoRig.js makes them).

// "LThigh_6", "mixamorig:LeftUpLeg", and "050 Head" / "050_Head" (a numbered rig; three.js turns the space into _).
const norm = (name) => String(name).replace(/[_.]\d+$/, '').replace(/^.*[:|]/, '').replace(/^\d+[ _]+/, '');
const sideOf = (name) => (/^L(?=[A-Z])|^Left|[._]L$|[._]l$/.test(name) ? 1 : /^R(?=[A-Z])|^Right|[._]R$|[._]r$/.test(name) ? -1 : 0);
const numberOf = (name) => Number(name.match(/(\d+)$/)?.[1] ?? 0);

/**
 * The model's bones, sorted into the parts creaturePose() moves. Pure on names (tested).
 * `wing` holds bones named as wings; with `flies`, the roots of the feeler chains ("LFeeler1",
 * "RFeelerA1") are kept as `feeler` candidates: a dragon's wings are feelers, while a bird's wings are
 * its arms. createAnimator() picks, for each side, whichever reaches further out (wingSide()).
 */
export function sortBones(names, { flies = false } = {}) {
  const parts = { thigh: [], knee: [], shoulder: [], arm: [], forearm: [], wing: [], feeler: [], tail: [], spine: [], head: [] };
  for (const raw of names) {
    const n = norm(raw);
    const side = sideOf(n);
    const bare = n.replace(/^(L|R)(?=[A-Z])|^(Left|Right)|[._][LRlr]$/g, '').toLowerCase();
    if (/wing/.test(bare) && side) parts.wing.push({ name: raw, side, order: numberOf(n) });
    else if (/^(thigh|upleg|upperleg)$/.test(bare) && side) parts.thigh.push({ name: raw, side });
    else if (/^(leg|calf|knee|lowerleg|shin)$/.test(bare) && side) parts.knee.push({ name: raw, side });
    else if (/^(shoulder|clavicle)$/.test(bare) && side) parts.shoulder.push({ name: raw, side });
    else if (/^(arm|arma|upperarm)$/.test(bare) && side) parts.arm.push({ name: raw, side });
    else if (/^(forearm|lowerarm)$/.test(bare) && side) parts.forearm.push({ name: raw, side });
    // In the game rigs a dragon's wings (and a fish's fins) are "feelers": the first of each chain.
    else if (flies && /^feeler(a)?0?1$/.test(bare) && side) parts.feeler.push({ name: raw, side });
    else if (/^tail\d*$/.test(bare)) parts.tail.push({ name: raw, order: numberOf(n) });
    else if (/^(spine\d*|waist|chest|neck\d*)$/.test(bare)) parts.spine.push({ name: raw, order: /neck/.test(bare) ? 10 + numberOf(n) : /waist/.test(bare) ? 0 : 1 + numberOf(n) });
    else if (bare === 'head') parts.head.push({ name: raw });
  }
  parts.tail.sort((a, b) => a.order - b.order);
  parts.spine.sort((a, b) => a.order - b.order);
  // A rig with several bones named "Wing" per side: keep the root of each.
  for (const s of [1, -1]) {
    const mine = parts.wing.filter((w) => w.side === s).sort((a, b) => a.order - b.order);
    for (const extra of mine.slice(1)) parts.wing.splice(parts.wing.indexOf(extra), 1);
  }
  return parts;
}

/**
 * Which chain is a flyer's wing on one side: one named as a wing; otherwise the arm chain or the feeler
 * chain, whichever reaches further out from the body (`armReach`, `feelerReach`: how far the chain's
 * bones go sideways). Returns 'wing', 'arm', 'feeler' or null. Pure (tested).
 */
export function wingSide({ named = false, armReach = 0, feelerReach = 0 } = {}) {
  if (named) return 'wing';
  if (!armReach && !feelerReach) return null;
  return feelerReach > armReach * 1.1 ? 'feeler' : 'arm';
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Where the bones go, and how a point is tied to them. `box` is the model's bounds { minX, maxX, minY,
 * maxY, minZ, maxZ } in its own frame (standing on y = minY, facing +Z, its left at +X); `mode` is its
 * body plan's movement ('walk', 'quad', 'slither', 'swim', 'fly', 'hover', 'hop'); `torso` is the
 * half-width of its chest and `span` how far its arms reach out (from the vertices, see measure()).
 * Returns { bones: [{ name, parent, at: [x, y, z] }], assign(x, y, z) → [[bone, weight], …] (weights sum 1) }.
 */
export function rigLayout(box, mode, { torso = null, span = null } = {}) {
  const h = box.maxY - box.minY;
  const y0 = box.minY;
  const cx = (box.minX + box.maxX) / 2;
  const cz = (box.minZ + box.maxZ) / 2;
  const halfW = (box.maxX - box.minX) / 2;
  const bones = [];
  const add = (name, parent, at) => { bones.push({ name, parent, at }); return bones.length - 1; };
  const idx = (name) => bones.findIndex((b) => b.name === name);

  if (mode === 'slither' || mode === 'swim') {
    // A chain along the body's long side, from the head (front) to the tail.
    const alongZ = box.maxZ - box.minZ >= box.maxX - box.minX;
    const lo = alongZ ? box.minZ : box.minX;
    const hi = alongZ ? box.maxZ : box.maxX;
    const names = ['Head', 'Spine1', 'Spine2', 'Spine3', 'Tail1', 'Tail2', 'Tail3'];
    const yMid = y0 + h * 0.45;
    names.forEach((name, i) => {
      const u = hi - ((i + 0.5) / names.length) * (hi - lo);
      add(name, i === 0 ? -1 : i - 1, alongZ ? [cx, yMid, u] : [u, yMid, cz]);
    });
    // The chain is rooted at the head; turn it so the middle carries the rest (Spine1 as root).
    return {
      bones,
      assign(x, y, z) {
        const u = alongZ ? z : x;
        const f = ((hi - u) / Math.max(1e-6, hi - lo)) * names.length - 0.5; // 0 at the head … n-1 at the tail
        const i = Math.max(0, Math.min(names.length - 1, Math.floor(f)));
        const j = Math.min(names.length - 1, i + 1);
        const t = Math.max(0, Math.min(1, f - i));
        return i === j ? [[i, 1]] : [[i, 1 - t], [j, t]];
      },
    };
  }

  if (mode === 'quad') {
    const L = box.maxZ - box.minZ;
    const legTop = y0 + h * 0.42;
    const knee = y0 + h * 0.2;
    const sideX = Math.max(halfW * 0.5, 1e-3);
    const front = box.maxZ - L * 0.28;
    const back = box.minZ + L * 0.28;
    const hips = add('Hips', -1, [cx, y0 + h * 0.55, back]);
    const spine = add('Spine1', hips, [cx, y0 + h * 0.58, cz]);
    add('Head', spine, [cx, y0 + h * 0.75, box.maxZ - L * 0.15]);
    add('Tail1', hips, [cx, y0 + h * 0.55, box.minZ + L * 0.08]);
    for (const [s, side] of [['L', 1], ['R', -1]]) {
      const arm = add(`${s}Arm`, spine, [cx + side * sideX, legTop, front]);
      add(`${s}ForeArm`, arm, [cx + side * sideX, knee, front]);
      const thigh = add(`${s}Thigh`, hips, [cx + side * sideX, legTop, back]);
      add(`${s}Leg`, thigh, [cx + side * sideX, knee, back]);
    }
    return {
      bones,
      assign(x, y, z) {
        const side = x >= cx ? 'L' : 'R';
        const isFront = z >= cz;
        const legW = 1 - smooth(legTop - h * 0.04, legTop + h * 0.06, y); // 1 down in the legs
        const upper = isFront ? idx(`${side}Arm`) : idx(`${side}Thigh`);
        const lower = isFront ? idx(`${side}ForeArm`) : idx(`${side}Leg`);
        const kneeW = 1 - smooth(knee - h * 0.04, knee + h * 0.04, y);
        let body;
        if (z > box.maxZ - L * 0.3 && y > y0 + h * 0.5) body = [[idx('Head'), smooth(box.maxZ - L * 0.36, box.maxZ - L * 0.26, z)], [spine, 0]];
        else if (z < box.minZ + L * 0.16) body = [[idx('Tail1'), smooth(box.minZ + L * 0.2, box.minZ + L * 0.1, z)], [hips, 0]];
        else body = [[isFront ? spine : hips, 1]];
        if (body.length === 2) body[1][1] = 1 - body[0][1];
        const leg = [[lower, kneeW], [upper, 1 - kneeW]];
        return normalise([...leg.map(([b, w]) => [b, w * legW]), ...body.map(([b, w]) => [b, w * (1 - legW)])]);
      },
    };
  }

  // Upright bodies (and anything else): hips, spine, head, two legs, two arms; flyers get wings too.
  const tw = Math.max(torso ?? halfW * 0.45, 1e-3);
  const reachX = Math.max(span ?? halfW, tw * 1.2);
  const hip = y0 + h * 0.45;
  const knee = y0 + h * 0.22;
  const shoulder = y0 + h * 0.74;
  const neck = y0 + h * 0.83;
  const hips = add('Hips', -1, [cx, hip, cz]);
  const spine = add('Spine1', hips, [cx, y0 + h * 0.62, cz]);
  add('Head', spine, [cx, neck, cz]);
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    const thigh = add(`${s}Thigh`, hips, [cx + side * tw * 0.5, hip, cz]);
    add(`${s}Leg`, thigh, [cx + side * tw * 0.5, knee, cz]);
    const arm = add(mode === 'fly' ? `${s}Wing1` : `${s}Arm`, spine, [cx + side * tw, shoulder, cz]);
    add(mode === 'fly' ? `${s}Wing2` : `${s}ForeArm`, arm, [cx + side * lerp(tw, reachX, 0.5), shoulder, cz]);
  }
  const armName = (s) => (mode === 'fly' ? `${s}Wing1` : `${s}Arm`);
  const foreName = (s) => (mode === 'fly' ? `${s}Wing2` : `${s}ForeArm`);
  return {
    bones,
    assign(x, y, z) {
      const side = x >= cx ? 'L' : 'R';
      const ax = Math.abs(x - cx);
      // Arms: out beyond the chest, above the hips.
      const out = smooth(tw * 1.05, tw * 1.3, ax) * smooth(hip + h * 0.08, hip + h * 0.16, y);
      if (out > 0) {
        const elbow = lerp(tw, reachX, 0.5);
        const fore = smooth(elbow - (reachX - tw) * 0.1, elbow + (reachX - tw) * 0.1, ax);
        const torsoBone = y > neck ? idx('Head') : spine;
        return normalise([[idx(foreName(side)), out * fore], [idx(armName(side)), out * (1 - fore)], [torsoBone, 1 - out]]);
      }
      // Legs: below the hips.
      const legW = 1 - smooth(hip - h * 0.03, hip + h * 0.05, y);
      const kneeW = 1 - smooth(knee - h * 0.04, knee + h * 0.04, y);
      const headW = smooth(neck - h * 0.03, neck + h * 0.03, y);
      const spineW = smooth(hip + h * 0.02, hip + h * 0.12, y);
      const body = [[idx('Head'), headW], [spine, spineW * (1 - headW)], [hips, (1 - spineW) * (1 - headW)]];
      return normalise([
        [idx(`${side}Leg`), legW * kneeW], [idx(`${side}Thigh`), legW * (1 - kneeW)],
        ...body.map(([b, w]) => [b, w * (1 - legW)]),
      ]);
    },
  };
}

/** Up to four [bone, weight] pairs, heaviest first, summing to 1. */
function normalise(pairs) {
  const merged = new Map();
  for (const [b, w] of pairs) if (b >= 0 && w > 1e-4) merged.set(b, (merged.get(b) ?? 0) + w);
  const top = [...merged.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
  return top.map(([b, w]) => [b, w / sum]);
}

/**
 * The chest's half-width and the arms' reach, from vertex positions (in the model's frame): the body's
 * width at the belly (85% of its points are closer in), and the furthest points at shoulder height. Pure.
 */
export function measure(points, box) {
  const h = box.maxY - box.minY;
  const cx = (box.minX + box.maxX) / 2;
  // The chest's width, measured at the belly (below the shoulders: arms held out in a T-pose aren't there);
  // the arms' reach, at shoulder height.
  const belly = [];
  const shoulders = [];
  for (const [x, y] of points) {
    if (y > box.minY + h * 0.45 && y < box.minY + h * 0.62) belly.push(Math.abs(x - cx));
    if (y > box.minY + h * 0.55 && y < box.minY + h * 0.85) shoulders.push(Math.abs(x - cx));
  }
  if (!belly.length) return { torso: null, span: null };
  belly.sort((a, b) => a - b);
  return { torso: belly[Math.floor(belly.length * 0.85)], span: shoulders.length ? Math.max(...shoulders) : null };
}
