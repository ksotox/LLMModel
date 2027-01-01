// Records what the JavaScript rules do, in contracts/golden/*.json, so another client (the planned C#
// rules) can prove it plays the same game (docs/adr/0004). The creatures are made up.
//
//   npm run golden            write the recordings again (only when a rule is meant to change)
//   npm run golden -- check   compare only (tests/golden.test.js does the same on every test run)
//   npm run golden -- many <folder> [battles]   the same files with many made-up battles, to try another client harder

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { act, cpuChoice, createBattle, createRng } from '../public/js/battle/engine.js';
import { aiIntent, createRealtime, idle, moveSpecs, step } from '../public/js/battle/realtime.js';
import { measure, rigLayout, sortBones } from '../public/js/creature/bones.js';
import { BATTLE_SIZES, battleBody, battleScale, bodyPlan, creaturePose, displayHeight, gaitRate, SANCTUARY_SIZES, sizedSpecies } from '../public/js/creature/body.js';
import { createPlayer, createSwimmer, startSkyDrop, stepFlyer, stepPlayer, stepSwimmer } from '../public/js/sanctuary/player.js';
import { createHistory, emptyMap, groundHit, KIND_OF_ROLE, kindOf, pickAlongRay, placeable, sinkFor } from '../public/js/sanctuary/mapEdits.js';
import { findRig, gait, trainerState } from '../public/js/sanctuary/rig.js';
import { pickSeat } from '../public/js/sanctuary/seat.js';
import { chairAt, liftLine, seatAt } from '../public/js/sanctuary/liftLine.js';
import { frameStats } from '../public/js/game/frameStats.js';
import { checkAt, LENGTH, PARTS } from '../public/js/sanctuary/speedCheck.js';
import { sanctuaryWaters, sanctuaryWorld, waterLevelAt } from '../public/js/sanctuary/worldPlan.js';
import { meshHeight } from '../public/js/sanctuary/terrain.js';
import { blockedBy, makeSchool, REEF, reefHeight, reefLayout, stepSchool } from '../public/js/reef/reefLayout.js';
import { createCreature, HABITATS, layoutHabitats, stepCreature, stepDrifter } from '../public/js/sanctuary/zoo.js';

const DIR = new URL('../contracts/golden/', import.meta.url);
/** How far another client may be off: sums of thousands of steps differ in the last digits between languages. */
export const TOLERANCE = 1e-6;

const attack = (name, cost, base, mod = null, effect = '') => ({ name, cost: Array(cost).fill('Colorless'), damage: { base, mod, text: `${base}${mod === 'x' ? '×' : mod ?? ''}` }, effect });
const FIGHTERS = {
  cinder: { name: 'Cinderpaw', species: { heightM: 1.1, weightKg: 24, shape: 'quadruped', types: ['fire'], levitates: false }, battle: { hp: 90, types: ['Fire'], attacks: [attack('Spark Nip', 1, 20), attack('Kiln Breath', 2, 40, '+'), attack('Ash Volley', 3, 30, 'x')], abilities: [{ name: 'Stoked', effect: '' }], weaknesses: [{ type: 'Water', value: '×2', mult: 2 }], resistances: [] } },
  brine: { name: 'Brinefin', species: { heightM: 1.6, weightKg: 60, shape: 'fish', types: ['water'], levitates: false }, battle: { hp: 110, types: ['Water'], attacks: [attack('Undertow', 1, 30), attack('Mend Tide', 1, 0, null, 'Heal 20 damage from this creature.')], abilities: [], weaknesses: [{ type: 'Lightning', value: '+20', add: 20 }], resistances: [{ type: 'Fire', value: '-30', sub: 30 }] } },
  slate: { name: 'Slateback', species: { heightM: 2.2, weightKg: 310, shape: 'upright', types: ['rock'], levitates: false }, battle: { hp: 140, types: ['Fighting'], attacks: [attack('Shoulder', 2, 50), attack('Brace', 0, 0)], abilities: [{ name: 'Stubborn', effect: '' }], weaknesses: [{ type: 'Grass', value: '×2', mult: 2 }], resistances: [] } },
  gale: { name: 'Galewisp', species: { heightM: 0.7, weightKg: 3, shape: 'wings', types: ['flying'], levitates: false }, battle: { hp: 60, types: ['Colorless'], attacks: [attack('Gust', 1, 30)], abilities: [], weaknesses: [], resistances: [{ type: 'Fighting', value: '-30', sub: 30 }] } },
};
const copy = (v) => JSON.parse(JSON.stringify(v));

function rngRecording() {
  return [0, 1, 7, 4242, 4294967295].map((seed) => { const r = createRng(seed); return { seed, values: Array.from({ length: 8 }, () => r()) }; });
}

/** Turn-based battles: both sides choose as the computer does; the actions and every event. */
const TURN_SETUPS = [['cinder', 'brine', 1, 'clear'], ['slate', 'gale', 2, 'sand'], ['brine', 'cinder', 3, 'rain'], ['cinder', 'slate', 4, 'sun'], ['gale', 'brine', 5, 'snow']];
function turnBattles(setups = TURN_SETUPS, fighters = FIGHTERS) {
  return setups.map(([a, b, seed, weather]) => {
    const battle = createBattle({ ...fighters[a], cardId: 1 }, { ...fighters[b], cardId: 2 }, { rng: createRng(seed), weather });
    const turns = [];
    while (!battle.over && turns.length < 400) {
      const who = battle.turn;
      const action = cpuChoice(battle);
      turns.push({ who, action: copy(action), events: copy(act(battle, action)) });
    }
    return { fighters: [a, b], seed, weather, opening: copy(battle.opening), turns, winner: battle.winner, hp: battle.fighters.map((f) => f.hp) };
  });
}

const fighterState = (f) => ({ x: f.x, y: f.y, z: f.z, hp: f.hp, energy: f.energy, facing: f.facing, dodges: f.dodges, action: f.action?.index ?? null });
// A player who runs in a square, jumps, dodges and attacks now and then: [from step, input], held until the next.
const square = Array.from({ length: 60 * 181 / 20 }, (_, i) => ({ step: i * 20 + 1, ...idle(), move: [{ x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 }][Math.floor(i / 3) % 4], jump: i % 11 === 5, dodge: i % 13 === 7, use: i % 4 === 1 ? 0 : i % 9 === 2 ? 1 : null }));
const REALTIME_SETUPS = [
  { fighters: ['cinder', 'brine'], seed: 11, weather: 'clear', arena: 'meadow', difficulty: 'normal' },
  { fighters: ['slate', 'gale'], seed: 12, weather: 'sand', arena: 'league', difficulty: 'hard' },
  { fighters: ['gale', 'cinder'], seed: 13, weather: 'rain', arena: 'floating', difficulty: 'easy', inputs: square },
  { fighters: ['brine', 'slate'], seed: 14, weather: 'snow', arena: 'meadow', difficulty: 'normal', obstacles: [{ x: 1.5, z: 0.5, r: 0.5, h: 0.9 }, { x: -2, z: -1.5, r: 0.4, h: null }] },
];
/**
 * Real-time battles, a snapshot every half second and every event. The computer plays both sides
 * (side 0's choice first, each step), or `inputs` play side 0.
 */
function realtimeBattles(setups = REALTIME_SETUPS, fighters = FIGHTERS) {
  return setups.map((setup) => {
    const pair = setup.fighters.map((id) => fighters[id]);
    const plans = pair.map((f) => bodyPlan(sizedSpecies(f.species, BATTLE_SIZES)));
    const scale = battleScale(plans.map((p) => p.heightM));
    const [a, b] = pair.map((f, i) => ({ name: f.name, cardId: i + 1, battle: f.battle, body: battleBody(plans[i], scale) }));
    const state = createRealtime(a, b, { ...setup, obstacles: (setup.obstacles ?? []).map((o) => ({ ...o, h: o.h ?? Infinity })) });
    const snapshots = [{ step: 0, fighters: state.fighters.map(fighterState) }];
    const events = [];
    let held = null;
    for (let n = 1; !state.over && n <= 60 * (setup.seconds ?? 181); n++) {
      if (setup.inputs) held = setup.inputs.find((i) => i.step === n) ?? held;
      const intent = setup.inputs ? { move: held.move, jump: held.jump, dodge: held.dodge, use: held.use } : aiIntent(state, 0);
      for (const e of step(state, [intent, null])) events.push({ step: n, ...copy(e) });
      if (n % 30 === 0 || state.over) snapshots.push({ step: n, zone: state.zone, shots: state.projectiles.length, fighters: state.fighters.map(fighterState) });
    }
    return { ...setup, bodies: [a.body, b.body], moves: pair.map((f) => copy(moveSpecs(f.battle))), inputs: setup.inputs?.filter((i) => i.step <= snapshots.at(-1).step) ?? null, snapshots, events, winner: state.winner };
  });
}

/**
 * `count` battles of each kind between made-up creatures: every type, build, weather and arena. The same every time.
 * Of the real-time ones, the first 15 seconds: two bodies pushing each other double a difference in the last digit again
 * and again, so after 20 or more even these rules with another square root in them no longer play the same battle.
 */
function manyBattles(count) {
  const r = createRng(20261231);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const some = (n, make) => Array.from({ length: Math.floor(r() * (n + 1)) }, make);
  const types = ['Fire', 'Water', 'Lightning', 'Psychic', 'Grass', 'Dragon', 'Fairy', 'Fighting', 'Metal', 'Darkness', 'Colorless'];
  const creature = (_, i) => ({
    name: `Creature ${i}`,
    species: { heightM: 0.2 + r() ** 3 * 9, weightKg: 1 + r() ** 3 * 500, shape: pick(['quadruped', 'fish', 'upright', 'wings', 'squiggle', 'blob', 'tentacles', 'humanoid', 'bug-wings']), types: [pick(['fire', 'water', 'flying', 'ghost', 'normal'])], levitates: r() < 0.1 },
    battle: {
      hp: 30 + Math.floor(r() * 30) * 10, types: [pick(types)],
      attacks: [0, 1, 2, 3].slice(0, 1 + Math.floor(r() * 4)).map((n) => attack(pick([`Move ${n}`, 'Flame Wheel']), Math.floor(r() * 5), pick([0, 10, 30, 50, 90, 120]), pick([null, null, '+', 'x']), pick(['', 'Heal 20 damage.']))),
      abilities: some(1, () => ({ name: 'Knack', effect: '' })),
      weaknesses: some(1, () => ({ type: pick(types), value: '', ...pick([{ mult: 2 }, { add: 20 }]) })),
      resistances: some(1, () => ({ type: pick(types), value: '', ...pick([{ sub: 30 }, { sub: 20 }, {}]) })),
    },
  });
  const fighters = Object.fromEntries(Array.from({ length: count * 2 }, creature).map((c, i) => [`c${i}`, c]));
  const setups = Array.from({ length: count }, (_, i) => ({
    fighters: [`c${i * 2}`, `c${i * 2 + 1}`], seed: Math.floor(r() * 2 ** 32), weather: pick(['clear', 'sun', 'rain', 'sand', 'snow']), arena: pick(['meadow', 'league', 'floating']),
    seconds: 15, difficulty: pick(['easy', 'normal', 'hard']), ...(r() < 0.25 ? { inputs: square } : {}),
    obstacles: some(4, () => ({ x: r() * 8 - 4, z: r() * 8 - 4, r: 0.2 + r() * 0.6, h: r() < 0.5 ? null : 0.4 + r() })),
  }));
  return {
    'turn-battles.json': { fighters, recordings: turnBattles(setups.map((s) => [...s.fighters, s.seed, s.weather]), fighters) },
    'realtime-battles.json': { fighters, recordings: realtimeBattles(setups, fighters) },
  };
}

/** The Sanctuary's own land as a client gets it, and what the game says of 4,000 spots on it. */
function writeWorld(folder) {
  const { roles } = JSON.parse(fs.readFileSync(new URL('../public/assets/sanctuary-nature/manifest.json', import.meta.url), 'utf8'));
  const { world, heights } = sanctuaryWorld(emptyMap(), roles);
  const waters = sanctuaryWaters();
  const r = createRng(9);
  const spots = Array.from({ length: 4000 }, (_, i) => {
    const wide = i % 2 ? 60 : 380; // (half of them near the plaza and the lake)
    const [x, z] = [(r() * 2 - 1) * wide, (r() * 2 - 1) * wide];
    return { x, z, height: meshHeight(x, z, world.ground.points - 1), water: waterLevelAt(waters, () => 0, x, z) };
  });
  fs.writeFileSync(`${folder}/world.json`, JSON.stringify(world));
  fs.writeFileSync(`${folder}/heights.bin`, Buffer.from(heights.buffer));
  fs.writeFileSync(`${folder}/spots.json`, JSON.stringify(spots));
}

/** The ground of a movement recording, from its description (so another language can build the same one). */
export function testGround({ slopeX = 0, slopeZ = 0, pool = null, ledge = null, post = null, radius = 100 }) {
  const heightAt = (x, z) => x * slopeX + z * slopeZ - (pool && Math.hypot(x - pool.x, z - pool.z) < pool.r ? pool.deep : 0);
  return {
    heightAt, radius, airRadius: 300,
    waterAt: (x, z) => (pool && Math.hypot(x - pool.x, z - pool.z) < pool.r ? pool.level : null),
    solid: (x, z) => Boolean(post) && Math.hypot(x - post.x, z - post.z) < post.r,
    ledge: ledge && { ...ledge, contains: (x, z, pad = 0) => Math.abs(x - ledge.x) <= ledge.width / 2 + pad && Math.abs(z - ledge.z) <= ledge.depth / 2 + pad },
  };
}
const RUN = { x: 0, z: -1, sprint: true };
const WALK = { x: 0.6, z: -0.8 };
/** Movement: each `inputs` entry is held for its seconds, at 60 steps a second; a state every quarter second. */
function movement() {
  const walks = [
    { id: 'walk-then-stop', ground: {}, inputs: [[1.5, WALK], [1, { x: 0, z: 0 }]] },
    { id: 'sprint-until-tired', ground: {}, inputs: [[9, RUN], [3, { x: 0, z: 0 }]] },
    { id: 'uphill-and-jump', ground: { slopeZ: -0.25 }, inputs: [[1, RUN], [1 / 60, { ...RUN, jump: true }], [1.5, RUN]] },
    { id: 'round-a-post', ground: { post: { x: 0.2, z: 0, r: 0.6 } }, inputs: [[2.5, { x: 0, z: -1 }]] },
    { id: 'onto-the-ledge', ground: { ledge: { x: 0, z: 0, width: 2, depth: 2, bottom: -0.25, top: 0.85 } }, inputs: [[0.7, { x: 0, z: -1 }], [1 / 60, { x: 0, z: -1, jump: true, jumpHeld: true }], [1.2, { x: 0, z: -1, jumpHeld: true }]] },
    { id: 'into-the-water', ground: { pool: { x: 0, z: -6, r: 5, deep: 3, level: -0.3 } }, inputs: [[5, RUN]] },
    { id: 'sky-drop', ground: {}, drop: true, inputs: [[3, { x: 0, z: 0 }], [2, { x: 0.5, z: -0.5 }], [6, { x: 0, z: -1, jumpHeld: true, steer: { f: 1, r: 0 } }], [6, { x: 0, z: 0, steer: { f: -1, r: 1 } }]] },
  ].map((w) => ({ ...w, kind: 'player', start: createPlayer({ x: 0, z: 4 }), advance: stepPlayer }));
  const flight = { id: 'ride-a-flyer', kind: 'flyer', ground: { slopeX: 0.05 }, start: createPlayer({ x: 0, z: 4 }), inputs: [[1, { steer: { f: 1, r: 0 } }], [2, { steer: { f: 1, r: 0 }, jumpHeld: true }], [2, { steer: { f: 0, r: 1 }, sprint: true }], [1.5, { steer: { f: 0, r: 0 }, down: true }], [8, { steer: { f: 0, r: -0.5 }, land: true }]], advance: stepFlyer };
  const swim = { id: 'dive-and-surface', kind: 'swimmer', ground: {}, sea: { top: 9, radius: 20, obstacles: [{ x: 4, y: 1.5, z: 0, r: 1.5 }] }, start: createSwimmer(), inputs: [[1.5, { x: 0, z: -1, up: -1 }], [3, { x: 1, z: 0, fast: true, up: 0.5 }], [1, { x: 0, z: 0 }]], advance: stepSwimmer };
  return [...walks, flight, swim].map(({ advance, start, drop, ...w }) => {
    const p = { ...start };
    const ground = testGround(w.ground);
    const world = { ...ground, ...w.sea };
    if (drop) startSkyDrop(p, ground);
    const seen = (n) => ({ step: n, ...Object.fromEntries(Object.entries(p).filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))) });
    const states = [seen(0)];
    let n = 0;
    for (const [seconds, input] of w.inputs) {
      for (let i = Math.max(1, Math.round(seconds * 60)); i > 0; i--) {
        advance(p, input, 1 / 60, world);
        if (++n % 15 === 0) states.push(seen(n));
      }
    }
    states.push(seen(n));
    return { ...w, ...(drop ? { drop } : {}), states };
  });
}

/** Sizes and builds: every body shape, small to huge. */
function creatures() {
  const shapes = [['quadruped', ['fire']], ['fish', ['water']], ['upright', ['rock']], ['wings', ['flying']], ['squiggle', ['poison']], ['squiggle', ['water']], ['squiggle', ['dragon', 'flying']], ['blob', ['ghost']], ['ball', ['normal']], ['tentacles', ['water']], ['humanoid', ['fighting']], ['bug-wings', ['bug']], ['legs', ['bug']], ['', []]];
  return shapes.flatMap(([shape, types]) => [[0.3, 1.2], [1.4, 40], [9.2, 400]].map(([heightM, weightKg]) => {
    const species = { heightM, weightKg, shape, types, levitates: false };
    const plan = bodyPlan(sizedSpecies(species));
    return { species, sanctuaryHeight: displayHeight(heightM, SANCTUARY_SIZES), battleHeight: displayHeight(heightM, BATTLE_SIZES), plan, gaitAtWalk: gaitRate(plan, plan.walkSpeed), battleBody: battleBody(bodyPlan(sizedSpecies(species, BATTLE_SIZES)), 1) };
  }));
}

/** Poses: every way of moving, standing to running, on the ground and off it, at moments round the gait. */
function poses() {
  const moments = [0, 0.7, 2.4, 3.9, 5.5].flatMap((phase, i) => [0, 0.4, 1].flatMap((move) => [false, true].map((air) => ({ phase, move, t: i * 1.7, air }))));
  return ['walk', 'quad', 'slither', 'swim', 'fly', 'hover', 'hop'].map((mode) => ({
    mode,
    poses: [...moments, ...(mode === 'fly' ? [0, 0.6, 1.5].map((effort) => ({ phase: 1.2, move: 0.5, t: 3, air: true, effort })) : [])]
      .map((at) => ({ at, pose: creaturePose({ mode }, at.phase, at) })),
  }));
}

/** Your Pokémon in the Sanctuary: where each lives, and 40 seconds of how they wander and follow a trainer walking in a circle. */
function zoo() {
  const cards = [
    ['Reed', 'Grass', { heightM: 0.7, weightKg: 7, shape: 'quadruped', types: ['grass'] }], ['Gale', 'Colorless', { heightM: 1.5, weightKg: 40, shape: 'wings', types: ['normal', 'flying'] }],
    ['Brine', 'Water', { heightM: 6.5, weightKg: 235, shape: 'squiggle', types: ['water', 'flying'] }], ['Cinder', 'Fire', { heightM: 1.7, weightKg: 90, shape: 'upright', types: ['fire'] }],
    ['Mote', 'Psychic', { heightM: 0.3, weightKg: 1, shape: 'ball', types: ['ghost'] }], ['Haze', 'Darkness', { heightM: 2, weightKg: 12, shape: 'blob', types: ['poison'], levitates: true }],
    ['Slate', 'Fighting', { heightM: 8.8, weightKg: 210, shape: 'squiggle', types: ['rock'] }], ['Reed', 'Grass', null], ['Unknown', '', null], ['Pond', 'Water', { heightM: 0.4, weightKg: 3, shape: 'fish', types: ['water'] }],
  ].map(([name, types, species]) => ({ name, types, species }));
  // A flat land with the round lake where the Sanctuary's is, and one rock.
  const inLake = (x, z) => Math.hypot(x - 27, z + 21) < 11;
  const inRock = (x, z) => Math.hypot(x + 30, z + 6) < 2;
  const world = {
    heightAt: (x, z) => x * 0.02 + z * 0.01, waterAt: (x, z) => (inLake(x, z) ? -0.6 : null),
    blocked: (x, z, mode) => (mode === 'swim' ? !inLake(x, z) : mode === 'fly' ? false : inLake(x, z) || inRock(x, z)),
  };
  const homes = layoutHabitats(cards, { blocked: (x, z) => inLake(x, z) || inRock(x, z), water: inLake });
  const rand = createRng(5);
  const creatures = homes.map((h, i) => createCreature(h, i));
  const steps = [];
  for (let n = 1; n <= 40 * 60; n++) {
    const player = { x: Math.sin(n / 400) * 12, z: Math.cos(n / 400) * 12 };
    if (n === 15 * 60) for (const c of creatures) if (c.id % 2 === 0) c.state = 'follow';
    for (const c of creatures) stepCreature(c, 1 / 60, player, rand, world);
    if (n % 120 === 0) steps.push(creatures.map((c) => ({ x: c.x, y: c.y, z: c.z, facing: c.facing, speed: c.speed, alt: c.alt, air: c.air, state: c.state })));
  }
  return [{ habitats: HABITATS.map(({ r: radius, ...h }) => ({ ...h, radius })), cards, homes: homes.map((h) => ({ index: cards.indexOf(h.card), habitat: h.habitat.id, x: h.x, z: h.z })), steps }];
}

/** Skeletons made for models without one, and bones known by their names. */
function skeletons() {
  const r = createRng(31);
  const boxes = [{ minX: -0.5, maxX: 0.5, minY: 0, maxY: 1.8, minZ: -0.3, maxZ: 0.35 }, { minX: -0.4, maxX: 0.6, minY: 0.1, maxY: 1.1, minZ: -1.4, maxZ: 1.2 }, { minX: -2, maxX: 2, minY: 0, maxY: 0.8, minZ: -0.4, maxZ: 0.4 }];
  const layouts = ['walk', 'quad', 'slither', 'swim', 'fly', 'hover', 'hop'].flatMap((mode) => boxes.map((box, i) => {
    const point = () => [box.minX + r() * (box.maxX - box.minX), box.minY + r() * (box.maxY - box.minY), box.minZ + r() * (box.maxZ - box.minZ)];
    const measured = i ? measure(Array.from({ length: 60 }, point), box) : { torso: null, span: null };
    const layout = rigLayout(box, mode, measured);
    return { mode, box, measured, bones: layout.bones.map((b) => ({ ...b })), points: Array.from({ length: 40 }, point).map((at) => ({ at, bones: layout.assign(...at) })) };
  }));
  const names = [
    ['Origin_92', 'Hips_90', 'LThigh_6', 'LLeg_5', 'LFoot_4', 'RThigh_10', 'RLeg_9', 'Spine0_76', 'Spine1_75', 'Neck_32', 'Head_31', 'LShoulder_53', 'LArmA_52', 'LForeArm_51', 'RArm_73', 'RForeArm_72', 'Tail3', 'Tail1', 'Tail2'],
    ['mixamorig:Hips', 'mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:RightUpLeg', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Head'],
    ['050 Head', '051_LWing2', '052_LWing1', '053_RWing1', '054_RWing2', 'LFeeler1', 'RFeelerA1', 'LFeeler2', 'thigh.L', 'thigh.R', 'shin.L', 'Waist', 'Neck2', 'Neck1', 'Chest'],
  ].flatMap((bones) => [false, true].map((flies) => {
    const parts = sortBones(bones, { flies });
    return { bones, flies, parts: Object.fromEntries(Object.entries(parts).map(([k, l]) => [k, l.map((b) => `${b.name}:${b.side ?? '-'}`)])) };
  }));
  return [{ layouts, names }];
}

/** The trainer: what they are doing, how their limbs are then, and their bones by name. */
function trainer() {
  const names = [
    ['Hips_90', 'LThigh_6', 'LLeg_5', 'LFoot_4', 'RThigh_10', 'RLeg_9', 'Spine0_76', 'Spine1_75', 'Neck_32', 'Head_31', 'LShoulder_53', 'LArm_52', 'LForeArm_51', 'LHand_49', 'RArm_73', 'RForeArm_72', 'RHand_70'],
    ['mixamorig:Hips', 'mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:RightArm', 'mixamorig:Spine', 'mixamorig:Spine2', 'mixamorig:Head'],
    ['pelvis', 'thigh.L', 'thigh.R', 'shin.L', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'hand_l', 'chest'], ['tail', 'fin'],
  ];
  const r = createRng(41);
  const modes = ['walk', 'walk', 'walk', 'fall', 'glide', 'swim', 'mantle'];
  let prev = null;
  const states = Array.from({ length: 60 }, () => {
    const at = { mode: modes[Math.floor(r() * modes.length)], moving: r() * 7, vy: r() * 4 - 2 };
    prev = trainerState(at, prev);
    return { ...at, state: prev };
  });
  const poses = ['idle', 'walk', 'run', 'jump', 'fall', 'glide', 'swim', 'mantle'].flatMap((state) => Array.from({ length: 5 }, () => {
    const [phase, speed, t] = [r() * 20, r() * 1.2, r() * 30];
    return { state, phase, speed, t, pose: gait(state, phase, speed, t) };
  }));
  const sky = createRng(43); // (its own numbers: what was recorded before stays as it was)
  for (const mode of ['lift', 'paraglide', 'skydive', 'ride']) states.push({ mode, moving: sky() * 7, vy: sky() * 4 - 2, state: trainerState({ mode }, prev) });
  for (const state of ['sit', 'paraglide', 'ride', 'skydive']) {
    for (let i = 0; i < 5; i++) {
      const [phase, speed, t, bank] = [sky() * 20, sky() * 1.2, sky() * 30, sky() * 2 - 1];
      poses.push({ state, phase, speed, t, bank, pose: { thighOutL: 0, thighOutR: 0, ...gait(state, phase, speed, t, bank) } });
    }
  }
  return [{ rigs: names.map((bones) => ({ bones, rig: findRig(bones) })), states, poses }];
}

/** The ski lift's rope over a hill (height: a x + b sin(x / c) + d cos(z / e)), its seats and chairs; and where a rider sits. */
function flying() {
  const lifts = [
    { low: { x: 62, z: 4 }, high: { x: 250, z: -30 }, hill: { a: 0.35, b: 9, c: 21, d: 4, e: 17 } },
    { low: { x: -10, z: 20 }, high: { x: 15, z: 70 }, hill: { a: -0.1, b: 2, c: 9, d: 7, e: 11 } },
  ].map(({ low, high, hill }) => {
    const heightAt = (x, z) => hill.a * x + hill.b * Math.sin(x / hill.c) + hill.d * Math.cos(z / hill.e);
    const line = liftLine({ ...low, y: heightAt(low.x, low.z) }, { ...high, y: heightAt(high.x, high.z) }, heightAt);
    const places = Array.from({ length: 24 }, (_, i) => (i / 23) * line.length);
    return {
      low, high, hill, length: line.length, heads: line.heads,
      seats: places.map((s, i) => ({ s, up: i % 2 === 0, at: seatAt(line, s, i % 2 === 0) })),
      chairs: Array.from({ length: 12 }, (_, i) => ({ u: i * 0.23 - 1, at: chairAt(line, i * 0.23 - 1) })),
    };
  });
  const r = createRng(91);
  const bones = ['Waist', 'Spine1', 'LWing1', 'Neck', 'Tail2', '', 'Body', 'RArm', 'Hips'];
  const seats = Array.from({ length: 30 }, () => {
    const height = 0.5 + r() * 3;
    const hits = Array.from({ length: Math.floor(r() * 12) }, () => ({ ray: Math.floor(r() * 5), y: r() * height * 1.3, z: (r() - 0.6) * height * 0.5, bone: bones[Math.floor(r() * bones.length)] }));
    return { height, hits, seat: pickSeat(hits, { height }) };
  });
  return [{ lifts, seats }];
}

/** The Reef, to explore (flat 0) and with a battle's flat field; a school of fish; Pokémon drifting about. */
function reef() {
  const r = createRng(23);
  const seabeds = [{ flat: 0, clear: 0 }, { flat: 7.7, clear: 8.2 }].map(({ flat, clear }) => ({
    flat, clear, heights: Array.from({ length: 50 }, () => { const x = (r() - 0.5) * 130; const z = (r() - 0.5) * 130; return { x, z, y: reefHeight(x, z, { flat }) }; }), layout: reefLayout({ clear }),
  }));
  const school = makeSchool({ home: { x: 8, y: 5, z: -10 }, count: 12, seed: 1 });
  const fish = [];
  for (let n = 1; n <= 20 * 60; n++) {
    stepSchool(school, n / 60, 1 / 60, { x: 8 + Math.cos(n / 200) * 9, y: 5, z: -10 + Math.sin(n / 200) * 6 });
    if (n % 120 === 0) fish.push(school.fish.map(({ x, y, z, vx, vy, vz }) => ({ x, y, z, vx, vy, vz })));
  }
  const { obstacles, spots } = seabeds[0].layout;
  const sizes = [null, { heightM: 0.4, weightKg: 3, shape: 'fish', types: ['water'] }, { heightM: 6.5, weightKg: 235, shape: 'squiggle', types: ['water', 'flying'] }, { heightM: 14.5, weightKg: 398, shape: 'fish', types: ['water'] }];
  const world = { heightAt: (x, z) => reefHeight(x, z), top: REEF.top, blocked: (x, y, z) => blockedBy(obstacles, x, y, z, 0.6) };
  const rand = createRng(6);
  const drifters = sizes.map((species, i) => { const spot = spots[i]; const c = createCreature({ card: { species }, x: spot.x, z: spot.z, home: { x: spot.x, z: spot.z } }, i); c.y = spot.y; return c; });
  const steps = [];
  for (let n = 1; n <= 40 * 60; n++) {
    const player = { x: Math.sin(n / 300) * 14, y: 6 + Math.sin(n / 170) * 4, z: Math.cos(n / 300) * 14 };
    if (n === 20 * 60) for (const c of drifters) if (c.id % 2 === 0) c.state = 'follow';
    for (const c of drifters) stepDrifter(c, 1 / 60, player, rand, world);
    if (n % 120 === 0) steps.push(drifters.map((c) => ({ x: c.x, y: c.y, z: c.z, facing: c.facing, speed: c.speed, bob: c.hop, state: c.state })));
  }
  return [{ seabeds, fish, sizes, steps }];
}

/** The speed check's flight, and what lists of frame times say. */
function speedCheck() {
  const r = createRng(57);
  const lists = [1, 7, 260, 1000].map((n) => Array.from({ length: n }, () => 3 + r() * 5 + (r() < 0.02 ? 30 * r() : 0)));
  return [{
    parts: PARTS, length: LENGTH,
    moments: Array.from({ length: 120 }, (_, i) => { const t = i * 0.507 + 0.01; return { t, at: checkAt(t) }; }),
    stats: lists.map((ms) => ({ ms, stats: frameStats(ms) })),
  }];
}

/** What the map editor points at: pieces and hilly ground under rays from a camera; how deep each kind of piece stands. */
function pointing() {
  const r = createRng(77);
  const hills = (x, z) => 2 * Math.sin(x / 9) + 1.5 * Math.cos(z / 7);
  const spot = (model) => { const x = r() * 60 - 30; const z = r() * 60 - 30; return { model, x, y: hills(x, z), z, scale: 0.4 + r() * 2, turn: 0 }; };
  const some = (n, model) => Array.from({ length: n }, () => spot(model));
  const plan = { trees: some(40, 'Pine_1'), plants: some(40, 'Fern_1'), rocks: some(25, 'Rock_Medium_1'), stones: some(15, 'Pebble_Round_1') };
  const all = Object.values(plan).flat();
  const rays = Array.from({ length: 60 }, (_, i) => {
    const o = { x: r() * 80 - 40, y: 6 + r() * 14, z: r() * 80 - 40 };
    const at = all[Math.floor(r() * all.length)];
    const d = i % 3 ? { x: at.x - o.x, y: at.y + 0.3 - o.y, z: at.z - o.z } : { x: r() - 0.5, y: -r() * 0.6, z: r() - 0.5 };
    const hit = groundHit(o, d, hills, { max: 200 });
    const picked = pickAlongRay(plan, o, d, { max: 200 });
    return { o, d, ground: hit, piece: picked && { kind: picked.kind, index: plan[picked.kind].indexOf(picked.item) } };
  });
  const models = { tree: ['CommonTree_1', 'CommonTree_3_Autumn'], pine: ['Pine_2'], twisted: ['TwistedTree_1'], dead: ['DeadTree_2'], bush: ['Bush_Common', 'Bush_Common_Flowers'], fern: ['Fern_1'], plant: ['Plant_1_Big'], mushroom: ['Mushroom_Common'], rock: ['Rock_Medium_1'], stone: ['RockPath_Round_Wide', 'Pebble_Round_1'] };
  if (Object.keys(models).some((role) => !KIND_OF_ROLE[role])) throw new Error('A role of the nature pack is gone');
  const roles = placeable(models);
  const sinks = [...roles.keys()].map((model) => { const kind = kindOf(model, roles); return { model, kind, scale: 1.5, sink: sinkFor(kind, model, 1.5) }; });
  // Undo and redo: what is shown after each step, and whether it differs from the last save.
  const history = createHistory('start');
  const steps = ['a', 'b', 'undo', 'redo', 'undo', 'undo', 'undo', 'c', 'redo', 'save', 'undo', 'redo', 'd'].map((step) => {
    if (step === 'undo') history.undo(); else if (step === 'redo') history.redo(); else if (step === 'save') history.markSaved(); else history.do(step);
    return { step, current: history.current, canUndo: history.canUndo, canRedo: history.canRedo, dirty: history.dirty };
  });
  return [{ plan, rays, sinks, history: steps }];
}

/** Every recording: { 'name.json': data }. */
export const record = () => copy({
  'rng.json': { about: 'createRng(seed): the first values. Unsigned 32-bit arithmetic.', recordings: rngRecording() },
  'turn-battles.json': { about: 'battle/engine.js. Play `turns[].action` in order with createRng(seed); the events and results must match.', fighters: FIGHTERS, recordings: turnBattles() },
  'realtime-battles.json': { about: 'battle/realtime.js at 60 steps a second. Each step, side 0 plays the `inputs` entry it has reached or, where they are null, the computer\'s choice (aiIntent(state, 0)); the computer plays side 1.', fighters: FIGHTERS, recordings: realtimeBattles() },
  'movement.json': { about: 'sanctuary/player.js at 60 steps a second. `ground` is described in scripts/golden.mjs testGround().', recordings: movement() },
  'creatures.json': { about: 'creature/body.js: how big a creature is drawn, how it moves, and its body in a battle.', recordings: creatures() },
  'poses.json': { about: 'creature/body.js creaturePose({ mode }, at.phase, at): the angles of a creature\'s limbs at a moment.', recordings: poses() },
  'trainer.json': { about: 'sanctuary/rig.js: trainerState(player, the state before), gait(state, phase, speed, t) and findRig(bone names).', recordings: trainer() },
  'flying.json': { about: 'sanctuary/liftLine.js: liftLine, seatAt(line, s, up) and chairAt(line, u) over `hill`; sanctuary/seat.js pickSeat(hits, { height }).', recordings: flying() },
  'zoo.json': { about: 'sanctuary/zoo.js: layoutHabitats() and stepCreature() at 60 steps a second on the land zoo() in scripts/golden.mjs describes; every 120 steps.', recordings: zoo() },
  'reef.json': { about: 'reef/reefLayout.js: reefHeight, reefLayout and stepSchool, and sanctuary/zoo.js stepDrifter, at 60 steps a second as reef() in scripts/golden.mjs does; every 120 steps.', recordings: reef() },
  'speed-check.json': { about: 'sanctuary/speedCheck.js checkAt(t), and game/frameStats.js frameStats(ms): the same flight and sums in both games.', recordings: speedCheck() },
  'map-editing.json': { about: 'sanctuary/mapEdits.js: groundHit and pickAlongRay over the `hills` of pointing() in scripts/golden.mjs, sinkFor, and createHistory.', recordings: pointing() },
  'skeletons.json': { about: 'creature/bones.js: rigLayout(box, mode, measured) and what ties a point to its bones; sortBones(bones, { flies }).', recordings: skeletons() },
});

/** The first place two recordings differ by more than the tolerance, as a sentence, or null. */
export function difference(got, want, at = '') {
  if (typeof got === 'number' && typeof want === 'number') return Math.abs(got - want) <= TOLERANCE * Math.max(1, Math.abs(want)) ? null : `${at}: ${got}, recorded ${want}`;
  if (got === null || want === null || typeof got !== 'object' || typeof want !== 'object') return got === want ? null : `${at}: ${JSON.stringify(got)}, recorded ${JSON.stringify(want)}`;
  for (const k of new Set([...Object.keys(want), ...Object.keys(got)])) {
    const d = difference(got[k], want[k], at ? `${at}.${k}` : k);
    if (d) return d;
  }
  return null;
}
export const recorded = (name) => JSON.parse(fs.readFileSync(new URL(name, DIR), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'many') {
    const [folder, count = 200] = process.argv.slice(3);
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, data] of Object.entries({ ...record(), ...copy(manyBattles(Number(count))) })) fs.writeFileSync(`${folder}/${name}`, JSON.stringify(data));
    writeWorld(folder);
    console.log(`${count} battles of each kind, and the Sanctuary's whole land: ${folder}`);
    process.exit();
  }
  const only = process.argv.includes('check');
  for (const [name, data] of Object.entries(record())) {
    if (!only) fs.writeFileSync(new URL(name, DIR), `${JSON.stringify(data)}\n`);
    const d = difference(data, recorded(name));
    console.log(`${name}: ${only ? d ?? 'the same' : `written (${data.recordings.length} recordings)`}`);
    if (d) process.exitCode = 1;
  }
}
