// The game's layers, kept apart (docs/adr/0004): the rules know nothing of drawing, the page or the
// server; the drawing never talks to the server; and only the gateway does. A client that isn't a web page
// can then follow the same rules and data. If this fails, move the code to the layer it belongs to.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const JS = fileURLToPath(new URL('../public/js/', import.meta.url));

/** The game's rules, movement and layouts: plain numbers and objects. */
const RULES = [
  'battle/engine.js', 'battle/realtime.js', 'battle/arenaPieces.js',
  'creature/body.js', 'creature/bones.js', 'game/routes.js', 'game/session.js', 'game/speedTest.js', 'game/frameStats.js', 'game/mouse.js',
  'reef/reefLayout.js',
  'sanctuary/habitatPlan.js', 'sanctuary/landEdits.js', 'sanctuary/landShape.js', 'sanctuary/liftLine.js', 'sanctuary/look.js',
  'sanctuary/mapDesk.js', 'sanctuary/mapEdits.js', 'sanctuary/natureLayout.js', 'sanctuary/paths.js', 'sanctuary/player.js',
  'sanctuary/rig.js', 'sanctuary/seat.js', 'sanctuary/speedCheck.js', 'sanctuary/terrain.js', 'sanctuary/waterEdits.js', 'sanctuary/worldPlan.js', 'sanctuary/zoo.js',
];
/** Settings kept on this device: the storage is passed in, so they run anywhere too. */
const PREFERENCES = ['battle/arenas.js', 'game/settings.js'];
const GAME_DIRS = ['battle', 'creature', 'game', 'reef', 'sanctuary'];
/** What may use the network: the gateway, and the loaders of the app's own static files. */
const NETWORK = ['battle/assets.js', 'game/gateway.js', 'sanctuary/nature.js'];
/** The game's pages and editors: they put the layers together, so they may ask the gateway. */
const PAGES = ['battle/arenaEditor.js', 'game/shell.js', 'sanctuary/forge.js', 'sanctuary/reefSanctuary.js', 'sanctuary/sanctuary.js', 'sanctuary/sanctuaryUI.js'];

const read = (file) => fs.readFileSync(path.join(JS, file), 'utf8');
/** The code without its comments and strings' contents, so a word in a sentence doesn't count. */
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const importsOf = (file) => [...code(file).matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);
const resolve = (from, spec) => path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));

/** Every module `file` pulls in, itself included, with the packages they import. */
function reach(file, seen = new Set(), packages = new Set()) {
  if (seen.has(file)) return { files: seen, packages };
  seen.add(file);
  for (const spec of importsOf(file)) {
    if (spec.startsWith('.')) reach(resolve(file, spec), seen, packages);
    else packages.add(spec);
  }
  return { files: seen, packages };
}
const gameFiles = GAME_DIRS.flatMap((d) => fs.readdirSync(path.join(JS, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));

describe('architecture: the rules stand alone', () => {
  for (const file of [...RULES, ...PREFERENCES]) {
    test(`${file} needs no renderer, page or server`, () => {
      const { files, packages } = reach(file);
      assert.deepEqual([...packages], [], 'imports no package (three.js draws; the rules decide)');
      const outside = [...files].filter((f) => !RULES.includes(f) && !PREFERENCES.includes(f));
      assert.deepEqual(outside, [], 'imports only other rules');
      const found = code(file).match(/\b(document|window|navigator|location|localStorage|sessionStorage)\s*[.[]|\b(fetch|matchMedia|requestAnimationFrame|XMLHttpRequest|WebSocket)\s*\(/g);
      assert.equal(found, null, 'uses no browser feature');
    });
  }
});

describe('architecture: the recordings for the Unity game', () => {
  test('scripts/golden.mjs is made from rules alone, so it runs without npm install (the C# job does)', () => {
    const text = fs.readFileSync(new URL('../scripts/golden.mjs', import.meta.url), 'utf8');
    const specs = [...text.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    const strangers = specs.filter((s) => !s.startsWith('node:') && !RULES.includes(s.replace('../public/js/', '')));
    assert.ok(specs.length > 5);
    assert.deepEqual(strangers, ['../server/maps.js'].filter((s) => specs.includes(s)));
  });
});

describe('architecture: the server is reached in one place', () => {
  test('only the gateway and the static-file loaders use the network', () => {
    const users = [...gameFiles, 'battles.js'].filter((f) => /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(code(f)));
    assert.deepEqual(users.filter((f) => !NETWORK.includes(f)), []);
  });
  test('only the gateway knows the server’s addresses', () => {
    const users = [...gameFiles, 'battles.js'].filter((f) => /['"`]\/(api|media)\//.test(code(f)));
    assert.deepEqual(users, ['game/gateway.js']);
  });
  test('drawing code doesn’t ask the server for data: the pages do', () => {
    const users = gameFiles.filter((f) => importsOf(f).some((s) => /(gateway|\/api)\.js$/.test(s)));
    assert.deepEqual(users.filter((f) => f !== 'game/gateway.js' && !PAGES.includes(f)), []);
  });
});
