// HD scenery on High and Standard: Poly Haven's CC0 photo textures, sky light and rock scans
// (assets.js) laid over the procedural world. Nothing changes until they have loaded, and Basic (or a
// missing set) keeps the procedural look. The ground blends grass, forest soil, sand, rock and snow by
// height, slope and the lake shore (the `aLayers` attribute, see groundWeights), samples each texture
// at two scales (no visible tiling) and fades to the painted colours far away.

import * as THREE from 'three';
import { groundWeights, modelSet, skyLight, SURFACES, surface } from './assets.js';
import { failedPrograms, guardMaterial } from './shaderGuard.js';

// Remembered when a device refuses the photo ground, so later visits go straight to the painted one.
const GROUND_OFF = 'pokedex.hdGroundOff.v2';
const groundRefused = () => { try { return localStorage.getItem(GROUND_OFF) === '1'; } catch { return false; } };

/** Per-vertex ground layers (soil, sand, rock, snow) as the `aLayers` attribute. */
export function addGroundLayers(geo, { shoreY, noise, path = null }, only = null) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const out = only ? geo.attributes.aLayers.array : new Float32Array(pos.count * 4); // (`only`: these points again)
  for (let k = 0; k < (only?.length ?? pos.count); k++) {
    const i = only ? only[k] : k;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const sandY = shoreY(x, z, pos.getY(i)); // (null away from the water)
    const w = groundWeights({ y: pos.getY(i), ny: nor.getY(i), lake: sandY != null, shoreY: sandY ?? 0, n1: noise(x * 0.02 + 40, z * 0.02), n2: noise(x * 0.03, z * 0.03), path: path ? path(x, z) : 0 });
    out.set([w.soil, w.sand, w.rock, w.snow], i * 4);
  }
  if (!only) geo.setAttribute('aLayers', new THREE.BufferAttribute(out, 4));
}

const f = (v) => v.toFixed(2);

// One photo layer near and far: a near sample, and far out one large, turned sample (no repeat shows from
// up high). Written out inline (no texture arguments, no early return): Apple's GPUs refused the ground's
// shader when it passed textures to functions, and it then drew no ground and no mountains at all.
const two = (t, tile) => `mix(texture2D(${t}, gp / ${f(tile)}).rgb, texture2D(${t}, hdTurn * gp / ${f(tile * 5)} + vec2(0.37, 0.71)).rgb, far)`;

/**
 * The ground's shader code (pure strings, tested): 7 photo textures, 13 texture reads a pixel, no `sin()`.
 * { samplers, head, color, normal }
 */
export function groundShader(T = SURFACES) {
  const samplers = ['tGC', 'tGN', 'tSC', 'tAC', 'tRC', 'tRN', 'tNC'];
  const head = `uniform sampler2D ${samplers.join(', ')};
    uniform vec3 uHdTint;
    varying vec4 vLayers;
    varying vec3 vHdPos;
    varying vec3 vHdNor;
    const mat2 hdTurn = mat2(0.8, -0.6, 0.6, 0.8);
    // Value noise for meadow patches (a hash without sines: those on large coordinates misbehave on phones).
    float hdHash(vec2 p) {
      p = mod(p, 289.0);
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    float hdNoise(vec2 p) {
      vec2 i = floor(p), u = fract(p);
      u = u * u * (3.0 - 2.0 * u);
      return mix(mix(hdHash(i), hdHash(i + vec2(1.0, 0.0)), u.x), mix(hdHash(i + vec2(0.0, 1.0)), hdHash(i + 1.0), u.x), u.y);
    }`;
  const color = `{
        float hdDist = length(vHdPos - cameraPosition);
        float far = smoothstep(18.0, 90.0, hdDist);
        vec2 gp = vHdPos.xz;
        vec3 col = ${two('tGC', T.grass)};
        col = mix(col, diffuseColor.rgb * 1.7, 0.75); // mostly the meadow's own green: gaps read as grass
        // Meadow patches: lusher and drier stretches, and clumps, as a real field looks from a distance.
        float patchA = hdNoise(gp / 23.0) * 0.6 + hdNoise(gp / 7.0) * 0.4;
        float clump = hdNoise(gp * 0.9);
        col *= mix(vec3(0.82, 0.9, 0.78), vec3(1.1, 1.06, 0.88), patchA) * mix(0.88, 1.06, clump);
        col = mix(col, ${two('tSC', T.soil)}, vLayers.x);
        col = mix(col, ${two('tAC', T.sand)}, vLayers.y);
        // Rock: from above, and from the side it faces most (so cliffs aren't stretched).
        vec3 rn = abs(normalize(vHdNor));
        vec2 side = rn.x > rn.z ? vHdPos.zy : vHdPos.xy;
        float rockTile = ${f(T.rock)} * mix(1.0, 5.0, far);
        float up = smoothstep(0.45, 0.75, rn.y);
        vec3 rock = mix(texture2D(tRC, side / rockTile).rgb, ${two('tRC', T.rock)}, up);
        col = mix(col, rock, vLayers.z);
        col = mix(col, ${two('tNC', T.snow)}, vLayers.w);
        col *= uHdTint;
        // The painted colours far out, except on rock: the mountains keep their photo rock.
        diffuseColor.rgb = mix(col, diffuseColor.rgb, smoothstep(160.0, 340.0, hdDist) * (1.0 - vLayers.z * 0.85));
      }`;
  const normal = `{
        vec2 gp = vHdPos.xz;
        float far = smoothstep(18.0, 90.0, length(vHdPos - cameraPosition));
        vec3 nn = mix(texture2D(tGN, gp / ${f(T.grass)}).xyz, texture2D(tRN, gp / ${f(T.rock)}).xyz, vLayers.z);
        vec3 mapN = nn * 2.0 - 1.0;
        mapN.xy *= mix(1.0, 0.3, far) * (1.0 - 0.6 * clamp(vLayers.y + vLayers.w, 0.0, 1.0)); // sand and snow: smoother
        mat3 hdTbn = getTangentFrame(-vViewPosition, normal, gp);
        normal = normalize(hdTbn * mapN);
      }`;
  return { samplers, head, color, normal };
}

/** The ground shader patch (needs the material to have a normal map, so the tangent frame exists). */
function groundPatch(shader, maps, tint) {
  const g = groundShader();
  Object.assign(shader.uniforms, {
    tGC: { value: maps.grass.color }, tGN: { value: maps.grass.normal },
    tSC: { value: maps.soil.color },
    tAC: { value: maps.sand.color },
    tRC: { value: maps.rock.color }, tRN: { value: maps.rock.normal },
    tNC: { value: maps.snow.color },
    uHdTint: { value: tint },
  });
  shader.vertexShader = `attribute vec4 aLayers;\nvarying vec4 vLayers;\nvarying vec3 vHdPos;\nvarying vec3 vHdNor;\n${shader.vertexShader}`
    .replace('#include <project_vertex>', `#include <project_vertex>
      vLayers = aLayers;
      vHdPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vHdNor = normalize(mat3(modelMatrix) * objectNormal);`);
  shader.fragmentShader = `${g.head}\n${shader.fragmentShader}`
    .replace('#include <color_fragment>', `#include <color_fragment>\n${g.color}`)
    .replace('#include <normal_fragment_maps>', g.normal);
}

/**
 * The HD layer for one world. `set(on)` (from setQuality): loads the set the first time it's on,
 * then swaps the maps in, or back out. Returns { set(on), dispose() }.
 */
export function hdScenery({ renderer, scene, ground, stoneMat, boulders = [], trees = null, sand = null, dark = false, envSlot = 'sky-day', procEnv = null }) {
  let on = false;
  let loaded = null;
  let loading = null;
  const swapped = []; // [material, original values]
  let unguard = null;
  const extraRocks = [];
  const woodMats = new Set(); // plank materials to dress in the photo planks (the Sanctuary's dock)
  const soilMats = new Set(); // materials to dress in the photo soil (the Sanctuary's dirt paths)
  const tint = new THREE.Color(dark ? 0x9a9ab8 : 0xffffff);

  const wear = (mat, maps, { repeat = null } = {}) => {
    if (!mat || !maps) return;
    if (!mat.userData.hdOriginal) {
      mat.userData.hdOriginal = { map: mat.map, normalMap: mat.normalMap, roughnessMap: mat.roughnessMap, color: mat.color.clone(), roughness: mat.roughness };
      swapped.push(mat);
    }
    if (repeat) for (const t of [maps.color, maps.normal, maps.rough]) t.repeat.set(...repeat);
    mat.userData.hdMaps = maps;
  };
  const apply = () => {
    for (const mat of swapped) {
      const o = mat.userData.hdOriginal;
      const m = mat.userData.hdMaps;
      mat.map = on ? m.color : o.map;
      mat.normalMap = on ? m.normal : o.normalMap;
      mat.roughnessMap = on ? m.rough : o.roughnessMap;
      mat.roughness = on ? 1 : o.roughness;
      mat.color.copy(on ? (mat.userData.hdTint ?? tint) : o.color);
      mat.needsUpdate = true;
    }
    if (ground) {
      ground.userData.hdOn = on && Boolean(loaded?.ground) && !groundRefused();
      ground.needsUpdate = true;
      unguard?.();
      // If this device can't build the photo ground's shader, fall back to the painted ground (which
      // every device draws) instead of losing the ground and the mountains.
      if (ground.userData.hdOn && typeof requestAnimationFrame === 'function') {
        unguard = guardMaterial(renderer, ground, () => {
          console.warn('Photo ground unavailable on this device; the painted ground is used.', failedPrograms(renderer));
          try { localStorage.setItem(GROUND_OFF, '1'); } catch { /* private mode */ }
          ground.userData.hdOn = false;
          ground.needsUpdate = true;
        });
      }
    }
    for (const r of extraRocks) r.alt.visible = on;
    for (const r of extraRocks) r.base.visible = !on;
    scene.environment = on ? loaded?.env?.texture ?? procEnv : null; // (off is Basic: no sky light)
  };

  const load = async () => {
    const [grass, soil, sandS, rock, snow, bark, cliff, env, rocks, planks] = await Promise.all([
      surface('grass'), surface('soil'), surface('sand'), surface('rock'), surface('snow'), surface('bark'), surface('cliff'),
      envSlot ? skyLight(renderer, envSlot) : null, boulders.length ? modelSet('rocks') : null, surface('planks'),
    ]);
    const all = grass && soil && sandS && rock && snow;
    const result = { env, ground: false, planks, soil };
    for (const m of woodMats) wear(m, planks, { repeat: [1, 1] });
    for (const m of soilMats) if (soil) wear(m, soil, { repeat: [1, 1] });
    if (ground && all && ground.normalMap) {
      const maps = { grass, soil, sand: sandS, rock, snow };
      const before = ground.onBeforeCompile;
      const key = ground.customProgramCacheKey?.bind(ground);
      ground.onBeforeCompile = function hd(shader, r) {
        before?.call(this, shader, r);
        if (this.isMeshStandardMaterial && this.userData.hdOn) groundPatch(shader, maps, tint);
      };
      ground.customProgramCacheKey = () => `${key ? key() : ''}${ground.userData.hdOn ? '-hd' : ''}`;
      result.ground = true;
    }
    if (cliff ?? rock) wear(stoneMat, cliff ?? rock); // grey worked stone for the ring and ruins
    if (sandS && sand) wear(sand, sandS);
    if (bark && trees) {
      bark.color.repeat.set(1, 3);
      bark.normal.repeat.set(1, 3);
      bark.rough.repeat.set(1, 3);
      trees.traverse((o) => { if (o.isMesh && o.material?.userData?.bark) wear(o.material, bark); });
    }
    if (rocks) {
      // Scanned mossy rocks stand in for the boulders (each sized to the one it replaces).
      boulders.forEach((b, i) => {
        const pick = rocks[i % rocks.length];
        const alt = new THREE.Mesh(pick.geometry, pick.material);
        const r = b.geometry.boundingSphere?.radius ?? 1;
        alt.scale.setScalar((r * 1.6) / Math.max(1e-3, pick.geometry.boundingSphere.radius * 2));
        alt.position.copy(b.position).y -= 0.25 * r;
        alt.rotation.y = b.rotation.y;
        alt.castShadow = alt.receiveShadow = true;
        alt.visible = false;
        b.parent.add(alt);
        extraRocks.push({ base: b, alt });
      });
    }
    return result;
  };

  return {
    /** Its textures are still on their way. */
    get busy() { return on && !loaded; },
    set(next) {
      on = next;
      if (on && !loaded) {
        // Once: switched on again while loading, a second load would patch the ground's shader twice
        // (a shader that doesn't compile, so the painted ground showed instead of the photo one).
        loading ??= load().then((res) => { loaded = res; apply(); }).catch((err) => { console.warn('HD scenery unavailable:', err?.message ?? err); loaded = { env: null, ground: false }; });
        return;
      }
      if (loaded) apply();
    },
    /** Dress a plank material in the photo planks too (when the set has them; it keeps its own otherwise). */
    wood(mat) {
      woodMats.add(mat);
      if (loaded?.planks) { wear(mat, loaded.planks, { repeat: [1, 1] }); apply(); }
    },
    /** Dress a material in the photo soil too (the paths; its UVs in soil tiles). */
    soil(mat) {
      soilMats.add(mat);
      if (loaded?.soil) { wear(mat, loaded.soil, { repeat: [1, 1] }); apply(); }
    },
    dispose() { unguard?.(); for (const r of extraRocks) r.alt.removeFromParent(); },
  };
}
