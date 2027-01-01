// The Reef's shape (reef.js draws it): the seabed's height, where the big things go, and how the fish
// schools swim. Pure (tested in Node; recorded for the Unity game).

export const REEF = {
  top: 14, // the water's surface
  radius: 58, // the world's edge (canyon walls rise beyond it)
  fieldR: 6.2,
};

export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function vnoise(x, y) {
  const xi = Math.floor(x); const yi = Math.floor(y);
  const xf = x - xi; const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf);
  return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.03, y * 2.03) * 0.27 + vnoise(x * 4.1, y * 4.1) * 0.15 + vnoise(x * 8.3, y * 8.3) * 0.08;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The seabed's height at (x, z): sand dunes, a flat field in the middle (battles), canyon walls at the edge. */
export function reefHeight(x, z, { flat = 0 } = {}) {
  const r = Math.hypot(x, z);
  let h = (fbm(x * 0.06 + 3, z * 0.06 - 1) - 0.45) * 2.4 + Math.sin(x * 0.18 + z * 0.07) * 0.25;
  h += smooth(REEF.radius - 14, REEF.radius + 6, r) * (8 + fbm(x * 0.05, z * 0.05) * 9); // the canyon walls
  h -= smooth(26, 0, Math.hypot(x - 10, z + 6)) * 1.2; // a shallow basin
  if (flat) h *= smooth(flat, flat + 4, r);
  return h + 0; // (never −0)
}

/**
 * Where the big things go: kelp columns, the grotto, the wreck, the whale tail, the arches, boulders
 * and the spots creatures start from. Obstacles are spheres { x, y, z, r } you swim round.
 * `clear`: a radius left open in the middle (the battle field). The same every time.
 */
export function reefLayout({ clear = 0, seed = 11 } = {}) {
  const r = rngFrom(seed);
  const open = (x, z, room) => Math.hypot(x, z) > clear + room;
  const wreck = { x: -22, z: -18, turn: 0.6 };
  const fluke = { x: 24, z: 20 };
  const grotto = { x: -26, z: 24, r: 11 };
  const arches = [{ x: 30, z: -16, turn: 1.1, R: 6 }, { x: -6, z: 36, turn: -0.3, R: 5 }];
  const kelp = [];
  for (let i = 0, tries = 0; i < 46 && tries < 900; tries++) {
    const a = r() * Math.PI * 2;
    const d = 12 + Math.sqrt(r()) * (REEF.radius - 18);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (!open(x, z, 4)) continue;
    if (Math.hypot(x - wreck.x, z - wreck.z) < 9 || Math.hypot(x - fluke.x, z - fluke.z) < 7 || Math.hypot(x - grotto.x, z - grotto.z) < grotto.r) continue;
    if (arches.some((ar) => Math.hypot(x - ar.x, z - ar.z) < ar.R + 2)) continue;
    if (kelp.some((k) => Math.hypot(k.x - x, k.z - z) < 2.4)) continue;
    kelp.push({ x, z, h: 7 + r() * (REEF.top - 9), strands: 2 + Math.floor(r() * 3), phase: r() * Math.PI * 2 });
    i++;
  }
  const obstacles = [];
  // The wreck (a row of spheres along the hull), the whale tail's stem, the arches (along their arc).
  for (let k = -3; k <= 3; k++) obstacles.push({ x: wreck.x + Math.cos(wreck.turn) * k * 1.6, y: reefHeight(wreck.x, wreck.z) + 1.3, z: wreck.z + Math.sin(wreck.turn) * k * 1.6, r: 1.6 });
  for (let k = 0; k < 4; k++) obstacles.push({ x: fluke.x, y: reefHeight(fluke.x, fluke.z) + 1 + k * 1.8, z: fluke.z, r: 1.3 - k * 0.15 });
  for (const ar of arches) {
    for (let k = 0; k <= 10; k++) {
      const t = (k / 10) * Math.PI;
      obstacles.push({ x: ar.x + Math.cos(ar.turn) * Math.cos(t) * ar.R, y: reefHeight(ar.x, ar.z) + Math.sin(t) * ar.R, z: ar.z + Math.sin(ar.turn) * Math.cos(t) * ar.R, r: 1.25 });
    }
  }
  const boulders = [];
  for (let i = 0, tries = 0; i < 9 && tries < 400; tries++) {
    const a = r() * Math.PI * 2;
    const d = 14 + r() * 30;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (!open(x, z, 6) || kelp.some((k) => Math.hypot(k.x - x, k.z - z) < 4)) continue;
    const b = { x, y: reefHeight(x, z) + 5 + r() * 5, z, r: 1 + r() * 1.6 };
    boulders.push(b);
    obstacles.push(b);
    i++;
  }
  // Where creatures start: in the open water round the middle, above the sand, clear of obstacles.
  const spots = [];
  for (let i = 0, tries = 0; i < 60 && tries < 2000; tries++) {
    const a = r() * Math.PI * 2;
    const d = 6 + r() * 30;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const y = reefHeight(x, z) + 1.2 + r() * 4;
    if (!open(x, z, 2) || blockedBy(obstacles, x, y, z, 1.2) || kelp.some((k) => Math.hypot(k.x - x, k.z - z) < 1.6)) continue;
    spots.push({ x, y, z });
    i++;
  }
  return { kelp, obstacles, boulders, wreck, fluke, grotto, arches, spots };
}

/** Is (x, y, z) inside an obstacle (with a margin)? */
export function blockedBy(obstacles, x, y, z, pad = 0) {
  for (const o of obstacles) if (Math.hypot(x - o.x, y - o.y, z - o.z) < o.r + pad) return true;
  return false;
}

/**
 * Fish schools: each fish keeps near its school's moving centre (cohesion), turns with its
 * neighbours' heading (alignment, through the shared centre's velocity), keeps a little apart, and
 * darts away from `avoid` (the trainer). Positions stay inside the reef. Pure; changes `school`.
 */
export function stepSchool(school, t, dt, avoid = null) {
  const c = school.centre;
  const px = c.x;
  const pz = c.z;
  c.x = school.home.x + Math.cos(t * school.speed + school.phase) * school.loop;
  c.z = school.home.z + Math.sin(t * school.speed * 1.3 + school.phase) * school.loop * 0.7;
  c.y = school.home.y + Math.sin(t * 0.4 + school.phase) * 1.2;
  const vx = (c.x - px) / Math.max(dt, 1e-6);
  const vz = (c.z - pz) / Math.max(dt, 1e-6);
  for (const f of school.fish) {
    const tx = c.x + f.ox;
    const ty = c.y + f.oy;
    const tz = c.z + f.oz;
    let ax = (tx - f.x) * 2.2 + vx * 0.3;
    let ay = (ty - f.y) * 2.2;
    let az = (tz - f.z) * 2.2 + vz * 0.3;
    if (avoid) {
      const dx = f.x - avoid.x;
      const dy = f.y - avoid.y;
      const dz = f.z - avoid.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 3.5 && d > 1e-3) { const k = (3.5 - d) * 9 / d; ax += dx * k; ay += dy * k; az += dz * k; }
    }
    f.vx += (ax - f.vx) * Math.min(1, dt * 3);
    f.vy += (ay - f.vy) * Math.min(1, dt * 3);
    f.vz += (az - f.vz) * Math.min(1, dt * 3);
    const sp = Math.hypot(f.vx, f.vy, f.vz);
    if (sp > 7) { f.vx *= 7 / sp; f.vy *= 7 / sp; f.vz *= 7 / sp; }
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.z += f.vz * dt;
    const rr = Math.hypot(f.x, f.z);
    if (rr > REEF.radius - 4) { f.x *= (REEF.radius - 4) / rr; f.z *= (REEF.radius - 4) / rr; }
    f.y = Math.min(REEF.top - 0.6, Math.max(reefHeight(f.x, f.z) + 0.4, f.y));
  }
  return school;
}

export function makeSchool({ home, count, seed, speed = 0.12, loop = 10 }) {
  const r = rngFrom(seed);
  const fish = Array.from({ length: count }, () => {
    const o = { ox: (r() - 0.5) * 3.2, oy: (r() - 0.5) * 1.4, oz: (r() - 0.5) * 3.2 };
    return { ...o, x: home.x + o.ox, y: home.y + o.oy, z: home.z + o.oz, vx: 0, vy: 0, vz: 0 };
  });
  return { home, centre: { ...home }, fish, speed, loop, phase: r() * Math.PI * 2 };
}
