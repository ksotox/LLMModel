// Phones and small machines load the half-size photo textures (battle/assets.js, scripts/half-textures.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { halfTextures } from '../public/js/battle/assets.js';

test('half-size textures on phones, iPads and small machines; full size on a desktop', () => {
  assert.equal(halfTextures({ platform: 'iPhone', cores: 6 }), true);
  assert.equal(halfTextures({ platform: 'MacIntel', touch: 5, cores: 8 }), true, 'an iPad says "Mac"');
  assert.equal(halfTextures({ platform: 'MacIntel', touch: 0, cores: 8 }), false, 'a Mac');
  assert.equal(halfTextures({ platform: 'Win32', cores: 4 }), true, 'a small machine');
  assert.equal(halfTextures({ platform: 'Win32', cores: 16, narrow: true }), true, 'a narrow window');
  assert.equal(halfTextures({ platform: 'Win32', cores: 16 }), false, 'a desktop PC');
});

test('every photo texture has its half-size copy', () => {
  const base = new URL('../public/assets/realism/', import.meta.url);
  for (const dir of fs.readdirSync(base)) {
    for (const map of ['color', 'normal', 'rough']) {
      if (fs.existsSync(new URL(`${dir}/${map}.jpg`, base))) assert.ok(fs.existsSync(new URL(`${dir}/${map}-512.jpg`, base)), `${dir}/${map}-512.jpg (npm run: node scripts/half-textures.mjs)`);
    }
  }
});
