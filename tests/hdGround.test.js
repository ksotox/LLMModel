// The photo ground's shader (public/js/battle/hdScenery.js) within what phones accept. An iPhone once
// refused the old one and drew no ground and no mountains; these keep it inside the limits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groundShader } from '../public/js/battle/hdScenery.js';
import { isAppleRenderer } from '../public/js/battle/shaderGuard.js';

const g = groundShader();
const all = `${g.head}\n${g.color}\n${g.normal}`;

test('photo ground: few textures and texture reads, so phones build it', () => {
  assert.ok(g.samplers.length <= 7, `${g.samplers.length} photo textures`);
  const reads = all.match(/texture2D\(/g).length;
  assert.ok(reads <= 14, `${reads} texture reads a pixel`);
  // Each sampler declared is used, and only declared ones are read.
  for (const t of g.samplers) assert.ok(new RegExp(`texture2D\\(${t},`).test(all), `${t} used`);
  for (const [, t] of all.matchAll(/texture2D\((\w+),/g)) assert.ok(g.samplers.includes(t), `${t} declared`);
});

test('photo ground: no textures passed to functions, no early return, no sin() hash', () => {
  assert.ok(!/\(\s*sampler2D|,\s*sampler2D/.test(all), 'no sampler2D parameters');
  assert.ok(!/\breturn\b[^;]*;\s*\n[^}]*texture2D/.test(g.head), 'no return before a texture read');
  assert.ok(!/\bsin\(/.test(all), 'no sin()');
  assert.ok(!/\bif\s*\(/.test(g.color + g.normal), 'one code path for every pixel');
});

test('Apple GPUs are recognised (they take the plainer routes)', () => {
  assert.equal(isAppleRenderer('Apple GPU'), true, 'iPhone / iPad Safari');
  assert.equal(isAppleRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'), true);
  assert.equal(isAppleRenderer('ANGLE (Apple, ANGLE Metal Renderer: AMD Radeon Pro 5500M)'), false, 'an Intel or AMD Mac');
  assert.equal(isAppleRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)'), false);
  assert.equal(isAppleRenderer('Google SwiftShader'), false);
});
