// ✎ Edit map: the owner's map editor for the Sanctuary (after Halo's Forge). Fly about, place trees,
// bushes, plants, rocks and stepping stones from the nature pack, select one to move, turn, resize or
// delete it, undo and redo, and save: everyone then sees the edited map.
//
// What is saved is only the owner's changes on top of the generated nature (sanctuary/mapEdits.js, kept by
// server/maps.js). Only the owner gets the button (the server says who may edit, and refuses anyone else's
// save); touch screens get none, but show the edited map like everyone.
//
// createForge(kit) → { button, load(), open(), close(), active, frame(dt), edit(changes), dispose(), test }
//   load(): fetch the saved edits and draw them (every visit, for everyone).
//   frame(dt): while open, the fly camera, the preview and the live nature (the Sanctuary's loop calls it
//   instead of moving the trainer).
//
// With store.land (the Sanctuary's), brushes shape the ground (raise, lower, flatten, smooth, back to the
// original) and dirt paths are drawn by clicking points (sanctuary/landEdits.js): kit.landBase is the land
// before any change, kit.landKeep how much a change shows at a spot (0: the ground there is fixed). The
// lake is moved and resized and ponds are added there too (sanctuary/waterEdits.js); kit.onWater() is
// called when the water may have changed, so the page can move what lives round it.
//
// The same editor makes custom battle arenas (battle/arenaEditor.js): kit.store says where the document
// comes from and goes, how far out pieces may go, and any rule of its own (sanctuaryStore is the default).

import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { warmUp } from '../battle/modelLoader.js';
import { gateway } from '../game/gateway.js';
import { h } from '../ui.js';
import { held, keyLabel, mouseTurn } from '../game/settings.js';
import { MAX_SLOPE, TRUNK } from './natureLayout.js';
import {
  addItem, applyEdits, blockKey, blockLimit, blockLoad, changeCount, createHistory, deleteItem, emptyMap,
  groundHit, kindOf, MAP_LIMITS, pickAlongRay, placeable, sinkFor, updateItem,
} from './mapEdits.js';
import {
  addPath, brush as dab, BRUSHES, changedChunks, chunkBox, deletePath, drawnLine, LAND, landField, lineLength, packLand, steepest,
} from './landEdits.js';
import { MOVE } from './player.js';
import { addPond, removeWater, sizesOf, updateWater, WATER, watersOf } from './waterEdits.js';

/** The palette, in order: a heading and the manifest roles it shows. */
export const PALETTE = [
  ['Trees', ['tree']], ['Autumn trees', ['autumn']], ['Lilac trees', ['lilac']], ['Pines', ['pine']],
  ['Twisted and dead', ['twisted', 'dead']], ['Bushes', ['bush']], ['Ferns, plants, mushrooms', ['fern', 'plant', 'mushroom']],
  ['Rocks', ['rock']], ['Stepping stones', ['stone']],
];
const SNAPS = [['Off', 0], ['0.5 m', 0.5], ['1 m', 1], ['2 m', 2]];
const TURN = Math.PI / 12; // 15°
const FLY = 14; // m/s (×3 with sprint)
const THUMB = 72;
const BRUSH_LABELS = { raise: '⛰ Raise', lower: '🕳 Lower', flatten: '▬ Flatten', smooth: '〰 Smooth', original: '↺ Original' };
const RING = 72; // points round the brush's circle

/** A friendly name for a pack model: 'CommonTree_3_Autumn' → 'Tree 3 (autumn)'. */
export function pieceName(model) {
  const m = /^(CommonTree|Pine|TwistedTree|DeadTree)_(\d)(?:_(\w+))?$/.exec(model);
  if (m) {
    if (m[1] === 'TwistedTree' || m[1] === 'DeadTree') return m[1] === 'TwistedTree' ? 'Twisted tree' : 'Dead tree'; // (one of each)
    return `${m[1] === 'Pine' ? 'Pine' : 'Tree'} ${m[2]}${m[3] ? ` (${m[3].toLowerCase()})` : ''}`;
  }
  return {
    Bush_Common: 'Bush', Bush_Common_Flowers: 'Flowering bush', Fern_1: 'Fern', Plant_1_Big: 'Big plant', Mushroom_Common: 'Mushrooms',
    Rock_Medium_1: 'Rock 1', Rock_Medium_2: 'Rock 2', RockPath_Round_Wide: 'Stepping stone', Pebble_Round_1: 'Pebble',
  }[model] ?? model.replace(/_/g, ' ');
}

/** The saved edits and the pack's roles and triangle counts (the map shows unedited if either fails). */
export async function loadMapEdits() {
  const [saved, manifest] = await Promise.all([
    gateway.sanctuaryMap().catch(() => ({ map: emptyMap(), canEdit: false })),
    gateway.natureManifest(),
  ]);
  return { map: saved.map ?? emptyMap(), canEdit: Boolean(saved.canEdit), roles: manifest?.roles ?? {}, triangles: manifest?.triangles ?? {} };
}

/** Where the Sanctuary's map edits come from and go (createForge's default store). */
export function sanctuaryStore() {
  return {
    title: '✎ Edit map',
    load: loadMapEdits,
    save: (doc) => gateway.saveSanctuaryMap({ baseVersion: doc.version, removed: doc.removed, added: doc.added, land: doc.land, paths: doc.paths, lake: doc.lake, ponds: doc.ponds }),
    land: true, // (its ground can be shaped, and paths drawn on it)
    versions: () => gateway.sanctuaryMapVersions(),
    restore: (v) => gateway.restoreSanctuaryMap(v),
    radius: MAP_LIMITS.radius,
    flyRadius: 300,
    savedToast: 'Map saved: everyone sees it now',
    notShown: 'Switch Graphics to Standard or High to edit the map',
  };
}

export function createForge({ THREE, el, renderer, scene, camera, world, settings, touch, toast, store = sanctuaryStore(), landBase = null, landKeep = () => 1, onWater = null }) {
  let data = null; // { map, canEdit, roles, triangles }
  const budget = store.budget ?? null; // triangles for all the pieces together (else: per land block)
  let models = new Map(); // placeable model → role
  let history = null;
  let saved = emptyMap(); // what the server has
  let plan = null; // the edited plan drawn now
  let load = new Map(); // triangles per block of `plan`
  let limit = Infinity;
  let skipped = 0;
  let pendingDraw = false;
  let active = false;
  let tool = null; // null: Select; else the model being placed
  let brushKind = null; // the ground brush in hand (landEdits.js BRUSHES)
  let brushSize = 8; // its radius (m)
  let brushSpeed = 5; // m/s in its middle
  let stroke = null; // while the button is down: { field, touched, target }
  let pathPoints = null; // the path being drawn: [[x, z], …]
  let waterTool = null; // water being placed: { id: 'new' (a pond), 'lake' or a pond's id, r }
  let drawnLand = {}; // the land and paths the world shows now
  let drawnPaths = [];
  let drawnWater = '[]';
  let dry = 0; // waters left out: they no longer fit the map
  let snap = 0;
  let selected = null; // { item, kind }
  let ghost = null; // { model, group, materials, dispose }
  let ghostTurn = 0;
  let ghostScale = 1;
  let ghostAt = null; // { x, z, problem }
  let lookDrag = null;
  const mouse = new THREE.Vector2(0, 0);
  let mouseIn = false;
  const keys = new Set();
  const fly = { x: 0, y: 0, z: 0, yaw: 0, pitch: -0.5 };
  const raycaster = new THREE.Raycaster();

  // ---- the panel ----
  const button = h('button.btn.small', { type: 'button', hidden: true, onclick: () => open() }, store.title);
  const status = h('p.forge-status');
  const selectBtn = h('button.btn.small.forge-tool', { type: 'button', 'aria-pressed': 'true', onclick: () => choose(null) }, '⬚ Select');
  const snapSel = h('select', { 'aria-label': 'Snap to grid', onchange: () => { snap = Number(snapSel.value); applySnap(); } },
    SNAPS.map(([label, v]) => h('option', { value: String(v) }, label)));
  const palette = h('div.forge-palette');
  const brushButtons = new Map(BRUSHES.map((kind) => [kind, h('button.btn.small.forge-tool', { type: 'button', dataset: { brush: kind }, 'aria-pressed': 'false', onclick: () => chooseBrush(kind) }, BRUSH_LABELS[kind])]));
  const slider = (label, min, max, value, unit, set) => {
    const out = h('output', `${value} ${unit}`);
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(value), 'aria-label': label, oninput: () => { set(Number(input.value)); out.textContent = `${input.value} ${unit}`; }, onchange: () => input.blur() }); // (the keys go back to flying)
    return { input, row: h('label.forge-slider', h('span', label), input, out), show: (v) => { input.value = String(v); out.textContent = `${v} ${unit}`; } };
  };
  const sizeSlider = slider('Brush size', LAND.brushMin, LAND.brushMax, brushSize, 'm', (v) => { brushSize = v; });
  const speedSlider = slider('Strength', 1, 15, brushSpeed, '', (v) => { brushSpeed = v; });
  const pathBtn = h('button.btn.small.forge-tool', { type: 'button', 'aria-pressed': 'false', onclick: () => choosePath() }, '✏ Draw a path');
  const finishBtn = h('button.btn.small.primary', { type: 'button', hidden: true, onclick: () => finishPath() }, '✓ Finish path');
  const pathList = h('ul.forge-paths');
  const pondBtn = h('button.btn.small.forge-tool', { type: 'button', 'aria-pressed': 'false', onclick: () => chooseWater('new') }, '💧 Add a pond');
  const waterSlider = slider('Water size', WATER.pondMin * 2, WATER.pondMax * 2, 16, 'm', (v) => { if (waterTool) waterTool.r = v / 2; });
  waterSlider.input.addEventListener('change', () => { if (waterTool && waterTool.id !== 'new') resizeWater(); });
  waterSlider.row.hidden = true; // (only while there is water in hand)
  const waterList = h('ul.forge-paths');
  const landBox = store.land ? h('div.forge-land',
    h('h3', 'Ground'), h('div.forge-row', [...brushButtons.values()]), sizeSlider.row, speedSlider.row,
    h('h3', 'Dirt paths'), h('div.forge-row', pathBtn, finishBtn), pathList,
    h('h3', 'Water'), h('div.forge-row', pondBtn), waterSlider.row, waterList) : null;
  const pieceButtons = new Map(); // model → button
  const selName = h('strong');
  const selBox = h('div.forge-selected', { hidden: true },
    h('p', 'Selected: ', selName),
    h('div.forge-row',
      h('button.btn.small', { type: 'button', onclick: () => gizmo.setMode('translate'), title: 'Move (1)' }, '✥ Move'),
      h('button.btn.small', { type: 'button', onclick: () => gizmo.setMode('rotate'), title: 'Turn (2)' }, '⟳ Turn'),
      h('button.btn.small', { type: 'button', onclick: () => resizeSelected(1 / 1.1), title: 'Smaller ([)' }, '−'),
      h('button.btn.small', { type: 'button', onclick: () => resizeSelected(1.1), title: 'Bigger (])' }, '+'),
      h('button.btn.small.danger-text', { type: 'button', onclick: () => deleteSelected(), title: 'Delete' }, '🗑 Delete')));
  const undoBtn = h('button.btn.small', { type: 'button', onclick: () => undo(), title: 'Ctrl+Z' }, '↶ Undo');
  const redoBtn = h('button.btn.small', { type: 'button', onclick: () => redo(), title: 'Ctrl+Y' }, '↷ Redo');
  const saveBtn = h('button.btn.small.primary', { type: 'button', onclick: () => save() }, 'Save');
  const discardBtn = h('button.btn.small', { type: 'button', onclick: () => discard() }, 'Discard changes');
  const versionsSel = h('select', { 'aria-label': 'Earlier saves' }, h('option', { value: '' }, 'Earlier saves…'));
  const restoreBtn = h('button.btn.small', { type: 'button', onclick: () => restore() }, 'Go back to it');
  const help = h('p.forge-help');
  const panel = h('aside.forge-panel', { hidden: true, 'aria-label': store.label ?? 'Map editor' },
    h('div.forge-head', h('strong', store.title), h('button.btn.small', { type: 'button', onclick: () => close() }, '✕ Done')),
    store.extra ?? null, // (the arena editor's name and base)
    h('div.forge-row', undoBtn, redoBtn, saveBtn, discardBtn),
    status,
    selBox,
    h('div.forge-row', selectBtn, h('label.forge-snap', 'Snap ', snapSel)),
    landBox,
    palette,
    store.versions ? h('div.forge-row', versionsSel, restoreBtn) : null,
    help);
  el.append(panel);

  // ---- the selection's handles (three.js TransformControls) ----
  const proxy = new THREE.Object3D();
  proxy.name = 'forge-selection';
  scene.add(proxy);
  const gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.showY = false; // (moved over the ground; the height follows it)
  gizmo.setSize(0.9);
  const gizmoHelper = gizmo.getHelper();
  gizmoHelper.visible = false;
  scene.add(gizmoHelper);
  gizmo.enabled = false;
  gizmo.addEventListener('mouseDown', () => {
    if (!selected) return;
    // While it moves, the piece itself leaves the drawn map (its preview follows the handles).
    const { item, kind } = selected;
    world.natureReplace({ ...plan, [kind]: plan[kind].filter((it) => it !== item) });
  });
  gizmo.addEventListener('objectChange', () => {
    if (!selected) return;
    proxy.position.y = world.groundAt(proxy.position.x, proxy.position.z) - sinkFor(selected.kind, selected.item.model, selected.item.scale);
  });
  gizmo.addEventListener('mouseUp', () => {
    if (!selected) return;
    commitChange(selected.item, { x: proxy.position.x, z: proxy.position.z, turn: proxy.rotation.y });
  });
  let selGhost = null; // the selected piece's preview on the handles
  const applySnap = () => {
    gizmo.translationSnap = snap || null;
    gizmo.rotationSnap = snap ? TURN : null;
  };

  const cleanup = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanup.push(() => target.removeEventListener(type, fn, opts)); };

  // ---- the document ----
  /** The ground, water and paths of the document, drawn where they differ from what shows now. */
  const drawLand = () => {
    const { land = {}, paths = [] } = history.current;
    const water = watersOf(history.current);
    const keys = changedChunks(drawnLand, land);
    if (keys.length) world.setLand(landField(land), keys.map(chunkBox));
    drawnLand = land;
    const waterNow = JSON.stringify(water);
    if (waterNow !== drawnWater) { dry = world.setWaters(water); baseHeights.clear(); }
    if (JSON.stringify(paths) !== JSON.stringify(drawnPaths)) world.setPaths(paths);
    drawnPaths = paths;
    if (keys.length || waterNow !== drawnWater) onWater?.(); // (shaped ground can change a water's level too)
    drawnWater = waterNow;
    showPaths();
    showWater();
  };
  const draw = () => {
    if (store.land) drawLand();
    ({ plan, skipped } = applyEdits(world.natureBasePlan, history.current, {
      groundAt: world.groundAt, roles: data.roles,
      ...(store.land ? { shift: world.landShift, pathDistance: world.hasOwnPaths ? world.ownPathDistance : null, makesWay: watersOf(history.current).length ? world.natureMakesWay : null } : {}),
    }));
    skipped += dry;
    load = blockLoad(plan, data.triangles);
    pendingDraw = true;
  };
  const change = (next) => {
    history.do(next);
    draw();
    showStatus();
  };
  const showStatus = () => {
    if (!history) return;
    const n = changeCount(history.current);
    const at = ghostAt ?? (selected ? selected.item : null);
    const full = budget ? Math.round((totalTriangles(history.current) / budget) * 100)
      : at && Number.isFinite(limit) ? Math.round(((load.get(blockKey(at.x, at.z)) ?? 0) / limit) * 100) : null;
    status.textContent = [
      budget ? `${history.current.added.length} piece${history.current.added.length === 1 ? '' : 's'}` : `${n} change${n === 1 ? '' : 's'}`,
      full == null ? null : budget ? `${full}% of the detail a battle allows` : `this area ${full}% full`,
      history.dirty ? 'not saved yet' : 'saved',
      skipped ? `${skipped} older change${skipped === 1 ? '' : 's'} no longer match (the forest moved in an update)` : null,
    ].filter(Boolean).join(' · ');
    undoBtn.disabled = !history.canUndo;
    redoBtn.disabled = !history.canRedo;
    saveBtn.disabled = !history.dirty;
    discardBtn.disabled = !history.dirty;
    store.onChange?.(history.current, history.dirty);
  };
  const totalTriangles = (doc, extra = 0) => doc.added.reduce((t, a) => t + (data.triangles[a.model] ?? 0), extra);

  // ---- loading: everyone sees the owner's map ----
  const load_ = async () => {
    data = await store.load();
    models = placeable(data.roles);
    saved = data.map;
    history = createHistory(saved);
    if (changeCount(saved) || store.extra) {
      draw();
      world.natureReplace(plan);
      pendingDraw = false;
      if (skipped) console.info(`Sanctuary map: ${skipped} saved change(s) no longer match the generated forest`);
    }
    button.hidden = !data.canEdit || touch;
    return data;
  };

  // ---- the palette (pictures drawn once from the pack's own models) ----
  let thumbQueue = [];
  let thumbKit = null;
  let thumbsReading = 0;
  const buildPalette = () => {
    if (palette.childElementCount) return;
    for (const [title, roles] of PALETTE) {
      const list = roles.flatMap((r) => data.roles[r] ?? []);
      if (!list.length) continue;
      palette.append(h('h3', title), h('div.forge-grid', list.map((model) => {
        const canvas = h('canvas', { width: THUMB, height: THUMB });
        const b = h('button.forge-piece', { type: 'button', title: pieceName(model), dataset: { model }, 'aria-pressed': 'false', onclick: () => choose(model) }, canvas, h('span', pieceName(model).replace(/ \((autumn|lilac)\)$/, '')) /* (the heading says which) */);
        pieceButtons.set(model, b);
        thumbQueue.push({ model, canvas });
        return b;
      })));
    }
  };
  /**
   * The palette's pictures: their shaders are built in the background first, then one is drawn a frame (a
   * small render of the model) and its pixels are read back without waiting, so the game doesn't stand still
   * while the editor opens.
   */
  const drawThumbs = () => {
    if (!thumbQueue.length || !world.natureShown) return;
    if (!thumbKit) {
      const s = new THREE.Scene();
      s.add(new THREE.HemisphereLight(0xffffff, 0x445533, 2.2));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(3, 5, 4);
      s.add(sun);
      const target = new THREE.WebGLRenderTarget(THUMB * 2, THUMB * 2); // (drawn at twice the size, then scaled down: smooth edges)
      target.texture.colorSpace = THREE.SRGBColorSpace;
      thumbKit = { scene: s, cam: new THREE.PerspectiveCamera(30, 1, 0.05, 200), target, ready: false };
      const all = new THREE.Group();
      const models = thumbQueue.map((job) => world.natureModel(job.model)).filter(Boolean);
      for (const g of models) all.add(g.group);
      warmUp(renderer, all, thumbKit.cam, s, { target }).then(() => { thumbKit.ready = true; for (const g of models) g.dispose(); });
    }
    if (!thumbKit.ready) return;
    const { model, canvas } = thumbQueue.shift();
    const g = world.natureModel(model);
    if (!g) return;
    thumbsReading++;
    drawThumb(g, canvas).catch(() => { /* no picture: the name says what it is */ }).finally(() => { thumbsReading--; });
    g.dispose();
  };
  const drawThumb = async (g, canvas) => {
    const pixels = new Uint8Array(THUMB * THUMB * 16);
    const { scene: s, cam, target } = thumbKit;
    s.add(g.group);
    g.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g.group);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const reach = Math.max(size.x, size.y, size.z) || 1;
    cam.position.set(centre.x + reach * 1.3, centre.y + reach * 0.6, centre.z + reach * 1.6);
    cam.lookAt(centre);
    const before = renderer.getRenderTarget();
    const clearColour = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(s, cam);
    const read = renderer.readRenderTargetPixelsAsync(target, 0, 0, THUMB * 2, THUMB * 2, pixels);
    renderer.setRenderTarget(before);
    renderer.setClearColor(clearColour, clearAlpha);
    await read;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(THUMB * 2, THUMB * 2);
    for (let y = 0; y < THUMB * 2; y++) img.data.set(pixels.subarray((THUMB * 2 - 1 - y) * THUMB * 8, (THUMB * 2 - y) * THUMB * 8), y * THUMB * 8); // (GL rows are bottom-up)
    const big = h('canvas', { width: THUMB * 2, height: THUMB * 2 });
    big.getContext('2d').putImageData(img, 0, 0);
    ctx.clearRect(0, 0, THUMB, THUMB);
    ctx.drawImage(big, 0, 0, THUMB, THUMB);
  };

  // ---- tools ----
  /** A see-through piece, shown (`ready`) once its shaders are built in the background: never a stall. */
  const preview = (model) => {
    const g = world.natureModel(model, { ghost: true });
    if (!g) return null;
    g.group.visible = false;
    g.ready = false;
    warmUp(renderer, g.group, camera, scene).then(() => { g.ready = true; g.group.visible = true; });
    return g;
  };
  const setGhost = (model) => {
    ghost?.dispose();
    ghost = null;
    ghostAt = null;
    if (!model) return;
    ghost = preview(model);
    if (ghost) { ghost.model = model; scene.add(ghost.group); }
  };
  const choose = (model) => {
    endStroke();
    tool = model;
    brushKind = null;
    pathPoints = null;
    waterTool = null;
    showTool();
    select(null);
    for (const [m, b] of pieceButtons) b.setAttribute('aria-pressed', String(m === model));
    ghostTurn = 0;
    ghostScale = 1;
    setGhost(model);
    showHelp();
  };
  /** Which tool button is down. */
  const showTool = () => {
    selectBtn.setAttribute('aria-pressed', String(!tool && !brushKind && !pathPoints && !waterTool));
    for (const [kind, b] of brushButtons) b.setAttribute('aria-pressed', String(kind === brushKind));
    pathBtn.setAttribute('aria-pressed', String(Boolean(pathPoints)));
    finishBtn.hidden = !pathPoints;
    pondBtn.setAttribute('aria-pressed', String(waterTool?.id === 'new'));
    waterSlider.row.hidden = !waterTool;
    for (const b of waterList.querySelectorAll('[data-water]')) b.setAttribute('aria-pressed', String(waterTool?.id === b.dataset.water));
    finishBtn.disabled = !(pathPoints?.length >= 2);
  };

  // ---- the ground: brushes (a stroke, from button down to up, is one change) ----
  const chooseBrush = (kind) => {
    choose(null);
    brushKind = kind;
    showTool();
    showHelp();
  };
  const baseHeights = new Map(); // (flatten and smooth ask for the same grid points every frame)
  const baseAt = (x, z) => {
    const k = `${x},${z}`;
    if (!baseHeights.has(k)) baseHeights.set(k, landBase(x, z));
    return baseHeights.get(k);
  };
  const FIXED = 'The ground is fixed here: the plaza, habitats, water and ski lift are there';
  const startStroke = (x, z) => {
    if (landKeep(x, z) < 0.05) { toast(FIXED); return false; }
    stroke = { field: landField(history.current.land), touched: new Set(), target: world.groundAt(x, z) };
    strokeAt(x, z, 0.1); // (so a single click does something)
    return true;
  };
  const strokeAt = (x, z, dt) => {
    const amount = brushKind === 'raise' || brushKind === 'lower' ? brushSpeed * dt : Math.min(1, brushSpeed * dt * 0.8);
    const keys = dab(stroke.field, { kind: brushKind, x, z, radius: brushSize, amount, target: stroke.target, baseAt });
    if (!keys.size) return;
    for (const k of keys) stroke.touched.add(k);
    // (Only the ground under the brush, not the whole chunks: this runs every frame.)
    const pad = brushSize + LAND.step;
    world.setLand(stroke.field, [{ minX: x - pad, maxX: x + pad, minZ: z - pad, maxZ: z + pad }], { live: true });
  };
  const endStroke = () => {
    if (!stroke) return;
    const { field, touched } = stroke;
    stroke = null;
    const land = packLand(field, history.current.land);
    // (The strokes showed finer steps than the whole centimetres kept: those chunks are drawn again.)
    drawnLand = { ...history.current.land };
    for (const k of touched) drawnLand[k] = null;
    if (changedChunks(history.current.land, land).length) change({ ...history.current, land });
    else draw();
  };

  // ---- dirt paths: click points, then Enter ----
  const choosePath = () => {
    choose(null);
    pathPoints = [];
    showTool();
    showHelp();
  };
  /** Why the path can't go on to (x, z), or null. */
  const pathProblem = (x, z) => {
    if (Math.hypot(x, z) > store.radius) return 'Outside the map';
    if (pathPoints.length >= LAND.points) return `A path has at most ${LAND.points} points: finish it and start another`;
    const line = drawnLine([...pathPoints, [x, z]]);
    if (line.some(([a, b]) => world.wetAt(a, b))) return 'A path can’t cross water';
    if (steepest(line, world.groundAt) > MOVE.maxClimb) return 'Too steep to walk: lower or smooth the ground first, or go round';
    return null;
  };
  const addPathPoint = (x, z) => {
    const last = pathPoints.at(-1);
    if (last && Math.hypot(last[0] - x, last[1] - z) < 1) { finishPath(); return false; } // (the last point again: done)
    if (!pathPoints.length && (history.current.paths?.length ?? 0) >= LAND.paths) { toast(`At most ${LAND.paths} paths: delete one first`); return false; }
    const problem = pathProblem(x, z);
    if (problem) { toast(problem); return false; }
    pathPoints.push([x, z]);
    showTool();
    showStatus();
    return true;
  };
  const finishPath = () => {
    if (!pathPoints) return;
    if (pathPoints.length < 2) { toast('Click at least two spots for a path'); return; }
    change(addPath(history.current, pathPoints).doc);
    pathPoints = []; // (ready for another)
    showTool();
  };
  /** The owner's paths, with how long each is and whether it can still be walked. */
  const showPaths = () => {
    pathList.replaceChildren(...(history.current.paths ?? []).map((p, i) => {
      const line = drawnLine(p.points);
      const steep = steepest(line, world.groundAt) > MOVE.maxClimb;
      return h('li', h('span', `Path ${i + 1} · ${Math.round(lineLength(line))} m`), steep ? h('span.forge-warn', '⚠ too steep to walk now') : null,
        h('button.btn.small.danger-text', { type: 'button', 'aria-label': `Delete path ${i + 1}`, onclick: () => change(deletePath(history.current, p.id)) }, '🗑'));
    }));
  };

  // ---- water: a pond, or the lake or a pond picked up; click where it goes ----
  const chooseWater = (id) => {
    const at = id === 'new' ? { r: 8 } : waterNow(id);
    if (!at) return;
    if (id === 'new' && (history.current.ponds?.length ?? 0) >= WATER.ponds) { toast(`At most ${WATER.ponds} ponds: delete one first`); return; }
    choose(null);
    waterTool = { id };
    const [least, most] = sizesOf(id);
    waterSlider.input.min = String(least * 2);
    waterSlider.input.max = String(most * 2);
    setWaterSize(at.r);
    showTool();
    showHelp();
  };
  /** Where a water is and its size: the lake (the game's own too) or a pond. */
  const waterNow = (id) => {
    if (id === 'lake') { const l = world.lake; return { x: l.x, z: l.z, r: l.shore }; }
    return history.current.ponds?.find((p) => p.id === id) ?? null;
  };
  const setWaterSize = (r) => {
    const [least, most] = sizesOf(waterTool.id);
    waterTool.r = Math.min(most, Math.max(least, Math.round(r * 2) / 2));
    waterSlider.show(waterTool.r * 2);
  };
  const placeWater = (x, z) => {
    const w = { id: waterTool.id, x, z, r: waterTool.r };
    const problem = world.waterProblem(w);
    if (problem) { toast(problem); return false; }
    if (w.id === 'new') change(addPond(history.current, w).doc);
    else change(updateWater(history.current, w.id, w));
    return true;
  };
  /** The slider let go with a water picked up: that size, where it is. */
  const resizeWater = () => {
    const at = waterNow(waterTool.id);
    if (!at || at.r === waterTool.r) return;
    if (!placeWater(at.x, at.z)) setWaterSize(at.r);
  };
  const showWater = () => {
    const row = (id, name, ...more) => h('li', h('span', name),
      h('button.btn.small.forge-tool', { type: 'button', dataset: { water: id }, 'aria-pressed': String(waterTool?.id === id), 'aria-label': `Move or resize ${name.split(' · ')[0].toLowerCase()}`, onclick: () => chooseWater(id) }, '✥ Move'), ...more);
    const across = (r) => `${Math.round(r * 2)} m`;
    waterList.replaceChildren(
      row('lake', `Lake · ${across(world.lake.shore)}`, history.current.lake
        ? h('button.btn.small', { type: 'button', 'aria-label': 'Put the lake back', title: 'Back where it was', onclick: () => dropWater('lake') }, '↺') : null),
      ...(history.current.ponds ?? []).map((p, i) => row(p.id, `Pond ${i + 1} · ${across(p.r)}`,
        h('button.btn.small.danger-text', { type: 'button', 'aria-label': `Delete pond ${i + 1}`, onclick: () => dropWater(p.id) }, '🗑'))));
  };
  const dropWater = (id) => {
    if (id === 'lake' && world.lakeBlocked()) { toast('A pond is where the lake was: move it first'); return; }
    if (waterTool) choose(null);
    change(removeWater(history.current, id));
  };

  // The brush's circle and the path being drawn, lying on the ground (seen through what's in front).
  const lineMat = (color) => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
  const ring = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(RING * 3), 3)), lineMat(0x4ade80));
  const PREVIEW = 800;
  const trail = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(PREVIEW * 3), 3)), lineMat(0xfacc15));
  const dots = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(LAND.points * 3), 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 9, sizeAttenuation: false, depthTest: false, transparent: true }));
  const marks = [ring, trail, dots];
  if (store.land) for (const m of marks) { m.visible = false; m.frustumCulled = false; m.renderOrder = 20; scene.add(m); }
  const lay = (object, points) => {
    const p = object.geometry.attributes.position;
    const n = Math.min(points.length, p.count);
    for (let i = 0; i < n; i++) p.setXYZ(i, points[i][0], world.groundAt(points[i][0], points[i][1]) + 0.15, points[i][1]);
    p.needsUpdate = true;
    object.geometry.setDrawRange(0, n);
    object.visible = n > 0;
  };
  const showMarks = (at) => {
    ring.visible = false;
    trail.visible = false;
    dots.visible = false;
    if (brushKind && at) {
      lay(ring, Array.from({ length: RING }, (_, i) => [at.x + Math.cos((i / RING) * Math.PI * 2) * brushSize, at.z + Math.sin((i / RING) * Math.PI * 2) * brushSize]));
      ring.material.color.setHex(landKeep(at.x, at.z) < 0.05 ? 0xef4444 : 0x4ade80);
    }
    if (waterTool && at) {
      lay(ring, Array.from({ length: RING }, (_, i) => [at.x + Math.cos((i / RING) * Math.PI * 2) * waterTool.r, at.z + Math.sin((i / RING) * Math.PI * 2) * waterTool.r]));
      ring.material.color.setHex(world.waterProblem({ ...waterTool, x: at.x, z: at.z }) ? 0xef4444 : 0x38bdf8);
    }
    if (pathPoints) {
      const next = at ? [...pathPoints, [at.x, at.z]] : pathPoints;
      if (next.length > 1) {
        lay(trail, drawnLine(next));
        trail.material.color.setHex(at && pathProblem(at.x, at.z) ? 0xef4444 : 0xfacc15);
      }
      lay(dots, next);
    }
  };

  /** Why a piece can't go at (x, z), or null. */
  const problemAt = (model, x, z, scale, ignore = null) => {
    const kind = kindOf(model, models);
    if (Math.hypot(x, z) > store.radius) return store.outside ?? 'Outside the map';
    const own = store.problem?.(model, x, z, scale);
    if (own) return own;
    const trunk = (TRUNK[model] ?? 0) * scale;
    if (world.natureWet(x, z, trunk)) return 'Not in the water or on the ski lift';
    if (kind === 'trees' || kind === 'rocks') {
      const g = world.groundAt;
      if (Math.hypot(g(x + 1, z) - g(x - 1, z), g(x, z + 1) - g(x, z - 1)) / 2 > MAX_SLOPE) return 'Too steep here';
      if (trunk && !ignore && world.natureSolid(x, z, trunk)) return 'Too close to a trunk or rock';
    }
    if (budget) {
      if (!ignore && history.current.added.length >= (store.maxPieces ?? Infinity)) return 'No more pieces fit in a battle';
      return !ignore && totalTriangles(history.current, data.triangles[model] ?? 0) > budget ? 'Too much detail for a battle (more would slow phones down)' : null;
    }
    const k = blockKey(x, z);
    const extra = ignore && blockKey(ignore.x, ignore.z) === k ? 0 : (data.triangles[model] ?? 0);
    if ((load.get(k) ?? 0) + extra > limit) return 'This area is full (more would slow phones down)';
    return null;
  };
  const snapped = (v) => (snap ? Math.round(v / snap) * snap : v);
  const place = (x, z) => {
    if (!tool) return false;
    x = snapped(x);
    z = snapped(z);
    const problem = problemAt(tool, x, z, ghostScale);
    if (problem) { toast(problem); return false; }
    change(addItem(history.current, { model: tool, x, z, scale: ghostScale, turn: ghostTurn }).doc);
    return true;
  };
  const select = (hit) => {
    selected = hit;
    selGhost?.dispose();
    selGhost = null;
    if (!hit) {
      gizmo.detach();
      gizmoHelper.visible = false;
      selBox.hidden = true;
      showStatus();
      return;
    }
    const { item } = hit;
    proxy.position.set(item.x, item.y, item.z);
    proxy.rotation.set(0, item.turn, 0);
    proxy.scale.setScalar(item.scale);
    selGhost = preview(item.model);
    if (selGhost) { for (const m of selGhost.materials) m.emissive?.setHex(0x1d4ed8); proxy.add(selGhost.group); }
    gizmo.attach(proxy);
    gizmoHelper.visible = true;
    selName.textContent = pieceName(item.model);
    selBox.hidden = false;
    showStatus();
  };
  /** Change a piece (an edit of the document), keeping it selected. */
  const commitChange = (item, changes) => {
    const kind = selected?.kind ?? kindOf(item.model, models);
    if (changes.x != null) {
      const x = snapped(changes.x);
      const z = snapped(changes.z);
      const problem = problemAt(item.model, x, z, changes.scale ?? item.scale, item);
      if (problem) { toast(problem); world.natureReplace(plan); select({ item, kind }); return; }
      Object.assign(changes, { x, z });
    }
    const { doc, id } = updateItem(history.current, item, changes);
    change(doc);
    const now = plan[kind].find((it) => it.id === id);
    select(now ? { item: now, kind } : null);
  };
  const resizeSelected = (k) => {
    if (selected) commitChange(selected.item, { scale: selected.item.scale * k });
  };
  const turnSelected = (a) => {
    if (selected) commitChange(selected.item, { turn: selected.item.turn + a });
  };
  const deleteSelected = () => {
    if (!selected) return;
    const { item } = selected;
    select(null);
    change(deleteItem(history.current, item));
  };
  const undo = () => {
    if (stroke) return;
    if (pathPoints?.length) { pathPoints.pop(); showTool(); return; } // (a path being drawn: its last point)
    select(null);
    history.undo();
    draw();
    showStatus();
  };
  const redo = () => { if (stroke) return; select(null); history.redo(); draw(); showStatus(); };

  // ---- saving ----
  const save = async () => {
    endStroke();
    if (!history.dirty) return;
    saveBtn.disabled = true;
    try {
      const { map } = await store.save({ ...history.current, version: saved.version });
      saved = map;
      history.markSaved(map);
      toast(store.savedToast);
      loadVersions();
    } catch (err) {
      toast(err.message || 'The map couldn’t be saved');
    }
    showStatus();
  };
  const discard = () => {
    if (!history.dirty) return;
    select(null);
    change(saved);
    history.markSaved(saved);
    showStatus();
  };
  const loadVersions = async () => {
    if (!store.versions) return;
    try {
      const { versions } = await store.versions();
      versionsSel.replaceChildren(h('option', { value: '' }, versions.length ? 'Earlier saves…' : 'No earlier saves yet'),
        ...versions.map((v) => h('option', { value: String(v.version) },
          `Save ${v.version} · ${v.savedAt ? new Date(v.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''} · ${v.changes} change${v.changes === 1 ? '' : 's'}`)));
    } catch { /* (the list is optional) */ }
  };
  const restore = async () => {
    const v = versionsSel.value;
    if (!v) { toast('Choose an earlier save first'); return; }
    if (history.dirty && !confirm('Go back to that save? Your unsaved changes are lost.')) return;
    try {
      const { map } = await store.restore(v);
      saved = map;
      select(null);
      history.reset(map);
      draw();
      toast(`Back to save ${v} (saved as a new version)`);
      loadVersions();
    } catch (err) {
      toast(err.message || 'That save couldn’t be restored');
    }
    showStatus();
  };

  // ---- opening and closing ----
  const open = () => {
    if (active || !data?.canEdit) return;
    if (!world.natureShown) { toast(store.notShown ?? 'The pieces are still loading: try again in a moment'); return; }
    active = true;
    el.classList.add('forging');
    panel.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock?.();
    limit = budget ? Infinity : blockLimit(world.natureBasePlan, data.triangles);
    if (!plan) draw();
    // The fly camera starts where the view is, a little higher, looking down at the ground ahead.
    const dir = camera.getWorldDirection(new THREE.Vector3());
    fly.yaw = Math.atan2(-dir.x, -dir.z);
    fly.pitch = -0.45;
    fly.x = camera.position.x;
    fly.z = camera.position.z;
    fly.y = Math.max(camera.position.y, world.groundAt(fly.x, fly.z) + 10);
    gizmo.enabled = true;
    buildPalette();
    applySnap();
    showHelp();
    showStatus();
    loadVersions();
  };
  const close = () => {
    if (!active) return;
    endStroke();
    if (history.dirty && !confirm('Leave the editor without saving? Your changes are thrown away.')) return;
    if (history.dirty) { history.reset(saved); draw(); }
    if (pendingDraw) { pendingDraw = false; world.natureReplace(plan); } // (no more frames here to draw it)
    choose(null);
    showMarks(null);
    select(null);
    active = false;
    gizmo.enabled = false;
    keys.clear();
    lookDrag = null;
    el.classList.remove('forging');
    panel.hidden = true;
    store.onClose?.();
  };
  const showHelp = () => {
    const b = settings().bindings;
    const k = (a) => keyLabel(b[a]?.[0]);
    help.textContent = `${k('forward')}${k('left')}${k('back')}${k('right')} fly · ${k('jump')} up · ${k('dive')} down · ${k('sprint')} faster · right-drag to look · `
      + (brushKind ? `hold the left button to ${{ raise: 'raise the ground', lower: 'lower the ground', flatten: 'level it to where you start', smooth: 'smooth bumps out', original: 'bring the original ground back' }[brushKind]} · wheel or [ ] size · Ctrl+Z undo · Esc stop`
        : waterTool ? `click where the ${waterTool.id === 'lake' ? 'lake' : 'pond'} goes (blue: it fits) · wheel or [ ] size · Ctrl+Z undo · Esc stop`
        : pathPoints ? 'click spots along the path · Enter (or the last spot again) to finish · Backspace takes one back · Esc stop'
        : tool ? 'click to place · Q/E or wheel turn · [ ] size · Esc stop placing'
        : 'click a piece to select · 1 move · 2 turn · Q/E turn · [ ] size · Delete · Ctrl+Z undo · Ctrl+Y redo');
  };

  // ---- input (only while open) ----
  const ndc = (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const rayFrom = (v) => {
    raycaster.setFromCamera(v, camera);
    return raycaster.ray;
  };
  on(renderer.domElement, 'pointerdown', (e) => {
    if (!active) return;
    ndc(e);
    if (e.button === 2) { lookDrag = { id: e.pointerId, x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); return; }
    if (e.button !== 0 || gizmo.axis) return; // (a click on the handles is theirs)
    if (tool || brushKind || pathPoints || waterTool) {
      const at = groundHit(rayFrom(mouse).origin, rayFrom(mouse).direction, world.groundAt);
      if (!at) return;
      if (tool) place(at.x, at.z);
      else if (pathPoints) addPathPoint(at.x, at.z);
      else if (waterTool) placeWater(at.x, at.z);
      else if (startStroke(at.x, at.z)) renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
    const ray = rayFrom(mouse);
    select(pickAlongRay(plan, ray.origin, ray.direction));
  });
  on(renderer.domElement, 'pointermove', (e) => {
    if (!active) return;
    ndc(e);
    mouseIn = true;
    if (lookDrag && e.pointerId === lookDrag.id) {
      const t = mouseTurn(e.clientX - lookDrag.x, e.clientY - lookDrag.y, settings().mouse, 2);
      fly.yaw += t.yaw;
      fly.pitch = Math.max(-1.45, Math.min(1.2, fly.pitch - t.pitch));
      lookDrag.x = e.clientX;
      lookDrag.y = e.clientY;
    }
  });
  const endLook = (e) => { if (lookDrag?.id === e.pointerId) lookDrag = null; };
  on(renderer.domElement, 'pointerup', (e) => { endLook(e); if (e.button === 0) endStroke(); });
  on(renderer.domElement, 'pointercancel', (e) => { endLook(e); endStroke(); });
  on(renderer.domElement, 'pointerleave', () => { mouseIn = false; });
  on(renderer.domElement, 'contextmenu', (e) => { if (active) e.preventDefault(); });
  on(renderer.domElement, 'wheel', (e) => {
    if (!active) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (tool) { ghostTurn += Math.sign(e.deltaY) * TURN; return; }
    if (brushKind) { setBrushSize(brushSize - Math.sign(e.deltaY)); return; }
    if (waterTool) { setWaterSize(waterTool.r - Math.sign(e.deltaY) * 0.5); return; }
    // Otherwise the wheel flies forward and back along the view.
    const step = -Math.sign(e.deltaY) * 3;
    fly.x += -Math.sin(fly.yaw) * Math.cos(fly.pitch) * step;
    fly.y += Math.sin(fly.pitch) * step;
    fly.z += -Math.cos(fly.yaw) * Math.cos(fly.pitch) * step;
  }, { passive: false, capture: true });
  on(window, 'keydown', (e) => {
    if (!active || e.target?.closest?.('input, select, textarea')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (ctrl && e.code === 'KeyY') { e.preventDefault(); redo(); return; }
    if (ctrl && e.code === 'KeyS') { e.preventDefault(); save(); return; }
    if (e.code === 'Escape') { e.preventDefault(); if (tool || brushKind || pathPoints || waterTool) choose(null); else if (selected) select(null); else close(); return; }
    if (pathPoints && (e.code === 'Enter' || e.code === 'NumpadEnter')) { e.preventDefault(); finishPath(); return; }
    if (pathPoints && e.code === 'Backspace') { e.preventDefault(); if (pathPoints.length) undo(); return; }
    if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
    if (e.code === 'Digit1') { gizmo.setMode('translate'); return; }
    if (e.code === 'Digit2') { gizmo.setMode('rotate'); return; }
    if (e.code === 'KeyQ' || e.code === 'KeyE') {
      const a = (e.code === 'KeyQ' ? 1 : -1) * TURN;
      if (tool) ghostTurn += a; else turnSelected(a);
      return;
    }
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      if (brushKind) { setBrushSize(brushSize + (e.code === 'BracketRight' ? 1 : -1)); return; }
      if (waterTool) { setWaterSize(waterTool.r + (e.code === 'BracketRight' ? 0.5 : -0.5)); return; }
      const k = e.code === 'BracketRight' ? 1.1 : 1 / 1.1;
      if (tool) ghostScale = Math.min(MAP_LIMITS.scaleMax, Math.max(MAP_LIMITS.scaleMin, ghostScale * k)); else resizeSelected(k);
      return;
    }
    if (!ctrl) keys.add(e.code);
  });
  on(window, 'keyup', (e) => keys.delete(e.code));
  on(window, 'blur', () => { keys.clear(); endStroke(); });
  const setBrushSize = (v) => { brushSize = Math.min(LAND.brushMax, Math.max(LAND.brushMin, v)); sizeSlider.show(brushSize); };

  // ---- each frame while open ----
  const v = new THREE.Vector3();
  // Point the camera along the fly view. (Also called straight away by the test hook, so clicks never
  // wait for a frame: in CI's software renderer one frame can take seconds.)
  const aim = () => {
    camera.position.set(fly.x, fly.y, fly.z);
    v.set(fly.x - Math.sin(fly.yaw) * Math.cos(fly.pitch), fly.y + Math.sin(fly.pitch), fly.z - Math.cos(fly.yaw) * Math.cos(fly.pitch));
    camera.lookAt(v);
    camera.updateMatrixWorld();
  };
  const frame = (dt) => {
    if (!active) return;
    const b = settings().bindings;
    const is = (a) => held(a, keys, b);
    const speed = FLY * (is('sprint') ? 3 : 1) * dt;
    const f = (is('forward') ? 1 : 0) - (is('back') ? 1 : 0);
    const r = (is('right') ? 1 : 0) - (is('left') ? 1 : 0);
    const u = (is('jump') ? 1 : 0) - (is('dive') ? 1 : 0);
    fly.x += (-Math.sin(fly.yaw) * f + Math.cos(fly.yaw) * r) * speed;
    fly.z += (-Math.cos(fly.yaw) * f - Math.sin(fly.yaw) * r) * speed;
    fly.y += u * speed;
    const d = Math.hypot(fly.x, fly.z);
    const far = store.flyRadius ?? store.radius + 30;
    if (d > far) { fly.x *= far / d; fly.z *= far / d; }
    fly.y = Math.min(260, Math.max(world.groundAt(fly.x, fly.z) + 1.5, fly.y));
    aim();
    if (pendingDraw) { pendingDraw = false; world.natureReplace(plan); }
    drawThumbs();
    if (brushKind || pathPoints || waterTool) {
      const ray = rayFrom(mouse);
      const at = mouseIn || stroke ? groundHit(ray.origin, ray.direction, world.groundAt) : null;
      if (stroke && at) strokeAt(at.x, at.z, Math.min(dt, 0.1));
      showMarks(at);
    } else if (ring.visible || trail.visible || dots.visible) showMarks(null);
    // The preview of the piece being placed, on the ground under the cursor.
    if (ghost) {
      const ray = rayFrom(mouse);
      const at = mouseIn ? groundHit(ray.origin, ray.direction, world.groundAt) : null;
      ghost.group.visible = Boolean(at) && ghost.ready;
      if (at) {
        const x = snapped(at.x);
        const z = snapped(at.z);
        const problem = problemAt(ghost.model, x, z, ghostScale);
        const kind = kindOf(ghost.model, models);
        ghost.group.position.set(x, world.groundAt(x, z) - sinkFor(kind, ghost.model, ghostScale), z);
        ghost.group.rotation.set(0, ghostTurn, 0);
        ghost.group.scale.setScalar(ghostScale);
        if (ghostAt?.problem !== problem) for (const m of ghost.materials) m.emissive?.setHex(problem ? 0xcc0000 : 0x000000);
        const moved = !ghostAt || blockKey(ghostAt.x, ghostAt.z) !== blockKey(x, z);
        ghostAt = { x, z, problem };
        if (moved) showStatus();
      } else ghostAt = null;
    }
  };

  return {
    button,
    load: load_,
    open,
    close,
    get active() { return active; },
    frame,
    /** Change the document's own fields (the arena's name): an undoable edit like the rest. */
    edit(changes) {
      if (history && Object.keys(changes).some((k) => history.current[k] !== changes[k])) change({ ...history.current, ...changes });
    },
    /** Whether there are changes not saved yet. */
    get dirty() { return Boolean(history?.dirty); },
    dispose() {
      for (const off of cleanup) off();
      ghost?.dispose();
      selGhost?.dispose();
      gizmo.detach();
      gizmo.dispose();
      gizmoHelper.removeFromParent();
      proxy.removeFromParent();
      for (const m of marks) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
      thumbKit?.target.dispose();
      panel.remove();
    },
    /** For the walkthrough test. */
    test: {
      get plan() { return plan ?? world.naturePlan; },
      get doc() { return history?.current; },
      get selected() { return selected?.item ?? null; },
      /** The ground walked on at (x, z), and whether it may be shaped freely there. */
      heightAt: (x, z) => world.heightAt(x, z),
      free: (x, z) => landKeep(x, z) > 0.99,
      /** Hold a brush down at (x, z) for `seconds`, as the mouse would (CI draws a frame in seconds). */
      stroke(kind, x, z, { radius = 10, seconds = 1 } = {}) {
        chooseBrush(kind);
        setBrushSize(radius);
        if (!startStroke(x, z)) return false;
        for (let t = 0.1; t < seconds; t += 0.1) strokeAt(x, z, 0.1);
        endStroke();
        return true;
      },
      /** Put water at (x, z) as a click would ('new', 'lake' or a pond's id); why it can't go there, or null. */
      water(id, x, z, r) {
        chooseWater(id);
        setWaterSize(r);
        const problem = world.waterProblem({ id, x, z, r: waterTool.r });
        if (!problem) placeWater(x, z);
        return problem;
      },
      waterProblem: (id, x, z, r) => world.waterProblem({ id, x, z, r }),
      get lake() { return world.lake; },
      waterAt: (x, z) => world.waterAt(x, z),
      get thumbsLeft() { return thumbQueue.length + thumbsReading; },
      /** Where (x, z) on the ground shows on the page (client pixels), or null when off screen. */
      screenOf(x, z, up = 0) {
        const p = new THREE.Vector3(x, world.groundAt(x, z) + up, z).project(camera);
        if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
      },
      /** Put the fly camera at (x, z), `height` m above the ground, looking at (tx, tz). */
      lookFrom(x, z, height, tx, tz) {
        const y = world.groundAt(x, z) + height;
        Object.assign(fly, { x, y, z, yaw: Math.atan2(-(tx - x), -(tz - z)) });
        fly.pitch = Math.max(-1.45, Math.atan2(world.groundAt(tx, tz) - y, Math.hypot(tx - x, tz - z)));
        aim();
      },
      /** Why `model` can't be placed at (x, z), or null. */
      problem: (model, x, z) => problemAt(model, x, z, 1),
      /** Move the selection by (dx, dz) as a drag of its handles would. */
      moveSelected(dx, dz) {
        if (selected) commitChange(selected.item, { x: selected.item.x + dx, z: selected.item.z + dz, turn: selected.item.turn });
      },
    },
  };
}
