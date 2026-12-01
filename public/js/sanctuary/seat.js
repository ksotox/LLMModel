// Where a rider sits on a flying Pokémon. Rays come down along its back; each hit says how high it is
// and which bone carries that spot. Hits on wings, arms, legs, the tail or the head don't count (the
// back is what's left), and of what's left the top of the back near the middle wins. The game then
// pins the seat to that bone, so the rider moves with the body as it beats its wings, pitches and bobs.
// Pure (tested in Node); sanctuary.js does the ray casting.

/** Bones a rider can't sit on (the names game exports and autoRig.js use). */
export const NOT_A_SEAT = /wing|arm|hand|finger|thumb|leg|thigh|knee|calf|shin|foot|toe|claw|tail|head|neck|jaw|mouth|tongue|ear|horn|crest|fin|hair|feather|eye|brow|antenna/i;

/**
 * hits: [{ ray, y, z, bone }] (y, z in the mount's frame; `bone` its name, '' for an unskinned model;
 * `ray`: which ray). height: the mount's height. Returns the index of the seat's hit, or -1 (none fit).
 */
export function pickSeat(hits, { height = 1, prefer = -0.04 } = {}) {
  const top = new Map(); // ray → its highest acceptable hit
  hits.forEach((h, i) => {
    if (NOT_A_SEAT.test(h.bone ?? '')) return;
    if (h.y < height * 0.2 || h.y > height * 1.05) return; // (its feet or the ground; nothing that high)
    const best = top.get(h.ray);
    if (best == null || h.y > hits[best].y) top.set(h.ray, i);
  });
  let pick = -1;
  for (const i of top.values()) {
    if (pick < 0 || Math.abs(hits[i].z - prefer * height) < Math.abs(hits[pick].z - prefer * height)) pick = i;
  }
  return pick;
}

/** The bone that moves a hit's spot most (its vertices' skin weights, by where on the face it hit). */
export function strongestBone(skinIndex, skinWeight, face, barycoord = null) {
  const k = barycoord ? [barycoord.x, barycoord.y, barycoord.z] : [1 / 3, 1 / 3, 1 / 3];
  const weights = new Map();
  [face.a, face.b, face.c].forEach((v, n) => {
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(v, j) * k[n];
      if (w > 0) { const b = skinIndex.getComponent(v, j); weights.set(b, (weights.get(b) ?? 0) + w); }
    }
  });
  let best = -1;
  let most = 0;
  for (const [b, w] of weights) if (w > most) { most = w; best = b; }
  return best;
}
