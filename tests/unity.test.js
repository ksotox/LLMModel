// The Unity project, as far as it can be checked without Unity.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMap } from '../public/js/sanctuary/mapEdits.js';
import { sanctuaryWorld } from '../public/js/sanctuary/worldPlan.js';
import { natureRoles } from '../server/maps.js';
import { assets, PROJECT } from '../scripts/unity-metas.mjs';

const read = (file) => fs.readFileSync(path.join(PROJECT, file), 'utf8');

test('every Unity file has an id of its own (node scripts/unity-metas.mjs)', () => {
  const ids = new Map();
  for (const { path: file } of assets()) {
    assert.ok(fs.existsSync(path.join(PROJECT, `${file}.meta`)), `${file} has no .meta`);
    const guid = /^guid: ([0-9a-f]{32})$/m.exec(read(`${file}.meta`))?.[1];
    assert.ok(guid, `${file}.meta has no id`);
    assert.equal(ids.get(guid), undefined, `${file} shares its id with ${ids.get(guid)}`);
    ids.set(guid, file);
    if (file.endsWith('.png')) assert.match(read(`${file}.meta`), /^TextureImporter:$/m, `${file}.meta says it is a picture`);
  }
  const known = new Set(assets().map((a) => `${a.path}.meta`));
  const walk = (dir) => fs.readdirSync(path.join(PROJECT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : `${dir}/${e.name}`));
  const left = [...walk('Assets'), ...walk('Packages/com.anthropomorphic.rules')].filter((f) => f.endsWith('.meta') && !known.has(f) && !f.startsWith('Assets/Generated'));
  assert.deepEqual(left, []);
});

test('the nature models: every shape and picture is there, and every corner is one of its points', () => {
  const { models, meshes, materials } = JSON.parse(read('Assets/Nature/nature.json'));
  const file = fs.readFileSync(path.join(PROJECT, 'Assets/Nature/nature.bytes'));
  const byName = new Map(meshes.map((m) => [m.name, m]));
  let at = 0;
  for (const mesh of meshes) {
    at += mesh.points * 24; // points, normals, picture coordinates
    const corners = mesh.corners.reduce((a, b) => a + b, 0);
    assert.ok(mesh.corners.every((n) => n % 3 === 0), mesh.name);
    for (let i = 0; i < corners; i++) assert.ok(file.readUInt16LE(at + i * 2) < mesh.points, `${mesh.name} corner ${i}`);
    at = Math.ceil((at + corners * 2) / 4) * 4;
  }
  assert.equal(at, file.length);
  for (const model of models) {
    assert.ok(model.shapes.length > 0, model.name);
    for (const shape of model.shapes) assert.equal(byName.get(shape)?.corners.length, model.materials.length, `${model.name}: ${shape}`);
    for (const material of model.materials) assert.ok(materials.some((m) => m.name === material), material);
  }
  for (const m of materials) for (const picture of [m.colour, m.normal].filter(Boolean)) assert.ok(fs.existsSync(path.join(PROJECT, `Assets/Nature/${picture}.png`)), picture);
});

test('every nature model and prop the Sanctuary asks for is one the Unity project has', () => {
  const names = new Set(JSON.parse(read('Assets/Nature/nature.json')).models.map((m) => m.name));
  const { world } = sanctuaryWorld(emptyMap(), natureRoles());
  const { nature } = world;
  for (const list of [nature.trees, nature.plants, nature.rocks, nature.stones]) for (const piece of list) assert.ok(names.has(piece.model), piece.model);
  const props = read('Assets/Scripts/World/PropsView.cs');
  for (const [, model] of props.matchAll(/nature\.Place\("(\w+)"/g)) assert.ok(names.has(model), model);
  const drawn = new Set([...props.matchAll(/case "(\w+)"/g)].map((m) => m[1]));
  const later = ['boat', 'fireflies']; // come with the whole Sanctuary (G6)
  for (const { kind } of world.props) assert.ok(drawn.has(kind) || later.includes(kind), kind);
});

test('unity/get-project.ps1 brings the project, and an update keeps what Unity made', { skip: process.platform !== 'win32' && 'a Windows script' }, () => {
  const root = path.join(PROJECT, '../..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unity-get-'));
  const folder = path.join(dir, 'My Project');
  const inside = path.join(folder, 'unity/Anthropomorphic');
  const zip = path.join(dir, 'project.zip');
  const run = () => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'unity/get-project.ps1')], { env: { ...process.env, ANTHRO_FOLDER: folder, ANTHRO_ZIP: zip }, encoding: 'utf8' });
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(inside, file)), { recursive: true }); fs.writeFileSync(path.join(inside, file), text); };
  try {
    execFileSync('git', ['archive', '--format=zip', '--prefix=LLMModel-main/', '-o', zip, 'HEAD', 'unity', 'public/assets/realism'], { cwd: root });
    run();
    for (const file of ['Assets/Nature/nature.bytes', 'Packages/manifest.json', 'ProjectSettings/ProjectVersion.txt']) assert.ok(fs.existsSync(path.join(inside, file)), file);
    assert.ok(fs.existsSync(path.join(folder, 'public/assets/realism/sky-day/sky.hdr')));
    const made = { 'Library/cache': 'l', 'Assets/Generated/Sanctuary.unity': 'g', 'Assets/Generated.meta': 'm', 'ProjectSettings/ProjectSettings.asset': 'mine', 'Packages/packages-lock.json': '{}' };
    for (const [file, text] of Object.entries(made)) put(file, text);
    put('Assets/Scripts/Old.cs', 'gone from the game');
    fs.rmSync(path.join(inside, 'Assets/UI/Hud.uss'));
    run();
    for (const [file, text] of Object.entries(made)) assert.equal(fs.readFileSync(path.join(inside, file), 'utf8'), text, file);
    assert.ok(!fs.existsSync(path.join(inside, 'Assets/Scripts/Old.cs')), 'a file the game no longer has goes');
    assert.ok(fs.existsSync(path.join(inside, 'Assets/UI/Hud.uss')), 'a missing file comes back');
    fs.rmSync(path.join(inside, 'ProjectSettings'), { recursive: true });
    assert.throws(run, 'a folder that is not the project is left alone');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('install-game.ps1 puts a built game on the PC, over an older one too, and takes it away again', { skip: process.platform !== 'win32' && 'a Windows script' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unity-install-'));
  const at = (...p) => path.join(dir, ...p);
  const key = `HKCU:\\Software\\AnthropomorphicTest${process.pid}`;
  const powershell = (...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', stdio: 'pipe' });
  const places = ['-To', at('the game'), '-Desktop', at('desktop'), '-StartMenu', at('menu'), '-Key', key];
  const script = path.join(PROJECT, 'Assets/Editor/install-game.ps1');
  const put = (file, text) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), text); };
  try {
    for (const folder of ['desktop', 'menu']) fs.mkdirSync(at(folder));
    put('Builds/Anthropomorphic.exe', 'the game');
    put('Builds/Anthropomorphic_Data/old', 'x');
    put('Builds/Anthropomorphic_BurstDebugInformation_DoNotShip/x', 'x');
    powershell('-File', script, '-From', at('Builds'), ...places);
    assert.deepEqual(fs.readdirSync(at('the game')).sort(), ['Anthropomorphic.exe', 'Anthropomorphic_Data', 'uninstall.ps1']);
    for (const folder of ['desktop', 'menu']) assert.deepEqual(fs.readdirSync(at(folder)).map((f) => f.normalize('NFC')), ['Anthropómorphic (Unity).lnk']);
    assert.match(powershell('-Command', `(Get-ItemProperty '${key}').UninstallString`), /uninstall\.ps1/);
    fs.rmSync(at('Builds/Anthropomorphic_Data/old'));
    put('Builds/Anthropomorphic_Data/new', 'y');
    powershell('-File', script, '-From', at('Builds'), ...places);
    assert.deepEqual(fs.readdirSync(at('the game/Anthropomorphic_Data')), ['new']);
    powershell('-File', at('the game/uninstall.ps1'), '-Uninstall', ...places);
    assert.ok(!fs.existsSync(at('the game')));
    for (const folder of ['desktop', 'menu']) assert.deepEqual(fs.readdirSync(at(folder)), []);
    put('the game/mine.txt', 'not the game');
    assert.throws(() => powershell('-File', script, '-From', at('Builds'), ...places), 'a folder that holds something else is left alone');
    powershell('-File', script, '-Uninstall', ...places);
    assert.ok(fs.existsSync(at('the game/mine.txt')));
  } finally {
    powershell('-Command', `if (Test-Path '${key}') { Remove-Item '${key}' }`);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
