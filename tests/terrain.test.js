// The land's exact shape (sanctuary/terrain.js). Saved maps, placed trees and everything built on the
// ground rely on it staying put, and another client must be able to match it: these heights were
// recorded from the game (Phase 78). A change here moves the ground under everyone's saved map.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { inLakeWater, LAKE, landKeep, LIFT, meadowHills, meshHeight, shoreRadius, terrainHeight } from '../public/js/sanctuary/terrain.js';

const near = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-9, `${what}: ${got}, recorded ${want}`);

describe('the land keeps its shape', () => {
  // [x, z, terrainHeight, meadowHills, meshHeight]
  const RECORDED = [
    [0, 0, 0, 0, -0.03],
    [18, 5, -0.024096789535552374, 0, -0.0543837154962533],
    [40, 40, 1.120030346586505, 1.676226573474899, 1.0900303465865049],
    [-36, 64, 3.9363833564720414, 2.8690112991887715, 3.917623280592302],
    [101, 62, 2.4550728492369185, 1.391632765959546, 2.3610818180752298],
    [16, -68, 2.683982671523775, 2.0733418433035653, 2.6399789955614197],
    [27, -21, -2.4, 0, -2.4299999999999997],
    [62, 4, 0.07965135654840844, 0, 0.04965135654840844],
    [-120, 30, 3.8377571085033018, 0, 3.8224160304599493],
    [-182, -178, 77.69176925852388, 0, 76.78490656955098],
    [180, 120, 17.53748647824118, 0, 17.54008207218692],
    [232.5, -59.4, 58.511588756690166, 0, 58.481588756690165],
    [-250, 90, 63.53711576161069, 0, 63.61725934706222],
  ];
  for (const [x, z, height, hills, mesh] of RECORDED) {
    test(`at ${x}, ${z}`, () => {
      near(terrainHeight(x, z), height, 'height');
      near(meadowHills(x, z), hills, 'hills');
      near(meshHeight(x, z), mesh, 'as drawn');
    });
  }
  test('the lake, its shore and the lift’s stations', () => {
    near(shoreRadius(), 10.64999999999998, 'shore');
    near(LIFT.base.y, 0.07965135654840844, 'lift base');
    near(LIFT.top.x, 232.53898121055474, 'lift top x');
    near(LIFT.top.y, 58.511588756690166, 'lift top y');
    near(LIFT.top.z, -59.37695022108551, 'lift top z');
    assert.equal(inLakeWater(LAKE.x, LAKE.z), true);
    assert.equal(inLakeWater(0, 0), false);
    assert.equal(landKeep(0, 0), 0);
  });
});
