// The PokéBattles 3D stage (three.js, served locally from /vendor/three).
//
// Each fighter starts as its card: the card drops in, lands on its platform, glows in its type's
// colour, and the Pokémon's 3D model pops out of it (a "summon", like an AR card demo, but no
// scanning: picking the card is enough). Then the stage plays what the battle engine says:
// attacks (lunge + a type-coloured effect), hits (shake, red flash, damage number), healing,
// charging, power-ups and fainting. Models without animations are animated here; a model's own
// animation clip plays when it has one. Without a model, the card itself stands up and fights.
//
// All methods return promises that resolve when the animation is done, so the page can play the
// engine's events one after another.

import * as THREE from 'three';
import { breathing, createModelLoader, loadModel, pickClips, shaderChecks, warmUp } from './modelLoader.js';
import { createFrameMeter } from './frameMeter.js';
import { createMoveFx } from './moveFx.js';
import { bringToLife } from '../creature/life.js';
import { battleTrainer, trainerSpot } from './trainers.js';
import { battleBody } from '../creature/body.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { isPaused } from '../game/session.js';
import { buildWorld, preferredQuality, saveQuality } from './world.js';
import { clearLoad, createPerf, markLoad } from './perf.js';

export const TYPE_COLORS = {
  Grass: 0x4caf50, Fire: 0xff6d1f, Water: 0x2f8cff, Lightning: 0xffd21f, Psychic: 0xb44cff, Fighting: 0xd2691e,
  Darkness: 0x5b3a8c, Metal: 0xb0bec5, Fairy: 0xff7fd0, Dragon: 0xd4a017, Colorless: 0xf2f2f2,
};
export const typeColor = (type) => TYPE_COLORS[type] ?? TYPE_COLORS.Colorless;

const CARD_RATIO = 88 / 63;
const ease = {
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
};

// tan(half the horizontal angle) the battle camera needs to keep both Pokémon, with some room, in view.
const FRAME_HALF_WIDTH = 0.42;

/** True when this browser can draw WebGL. */
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** A rounded-rectangle shape with UVs running 0..1 across it (for card faces). */
function roundedCardGeometry(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ShapeGeometry(s, 6);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - x) / w;
    uv[i * 2 + 1] = (pos.getY(i) - y) / h;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** The back of every card: drawn here (our own design, not the real card back). */
function cardBackTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 358;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 179, 10, 128, 179, 220);
  grad.addColorStop(0, '#3b82f6');
  grad.addColorStop(1, '#0b1f4d');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 358);
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 10;
  g.strokeRect(10, 10, 236, 338);
  g.fillStyle = '#ef4444';
  g.beginPath();
  g.arc(128, 179, 52, Math.PI, 0);
  g.fill();
  g.fillStyle = '#f8fafc';
  g.beginPath();
  g.arc(128, 179, 52, 0, Math.PI);
  g.fill();
  g.fillStyle = '#0f172a';
  g.fillRect(76, 175, 104, 8);
  g.beginPath();
  g.arc(128, 179, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f8fafc';
  g.beginPath();
  g.arc(128, 179, 9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.font = '700 18px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('MY POKÉDEX', 128, 300);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A plain card face with the name, for cards without a usable picture. */
function nameCardTexture(name, color) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 358;
  const g = c.getContext('2d');
  g.fillStyle = '#facc15';
  g.fillRect(0, 0, 256, 358);
  g.fillStyle = `#${new THREE.Color(color).getHexString()}`;
  g.fillRect(14, 14, 228, 330);
  g.fillStyle = '#111827';
  g.font = '700 26px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(String(name).slice(0, 16), 128, 190);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The platforms' stone: grey with lighter and darker flecks. */
function stoneTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b9b5ac';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 120 + Math.floor(Math.random() * 110);
    g.fillStyle = `rgba(${v},${v - 4},${v - 10},${0.25 + Math.random() * 0.4})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

function softCircleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class BattleStage {
  /**
   * @param {HTMLElement} host  element to draw into (gets a canvas and an overlay layer)
   * @param {{mode?: 'battle'|'showcase', dark?: boolean}} options
   */
  constructor(host, { mode = 'battle', dark = false, environment = 'meadow', weather = 'clear', arena = null } = {}) {
    this.host = host;
    this.mode = mode;
    this.slots = [null, null];
    this.anchors = new Set();
    // The card is the Pokémon's base (as in an AR card scanner): big enough to stand on.
    this.cardW = mode === 'showcase' ? 1.3 : 1.1;
    this.cardH = this.cardW * CARD_RATIO;
    this.tweens = new Set();
    this.effects = new Set();
    this.clock = new THREE.Clock();
    this.skipping = false;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    shaderChecks(this.renderer);
    this.renderer.domElement.className = 'stage-canvas';
    this.overlay = document.createElement('div');
    this.overlay.className = 'stage-overlay';
    // A soft dark vignette at the edges, and a white flash when a hit lands.
    this.vignette = document.createElement('div');
    this.vignette.className = 'stage-vignette';
    this.flashEl = document.createElement('div');
    this.flashEl.className = 'stage-flash';
    host.append(this.renderer.domElement, this.vignette, this.flashEl, this.overlay);
    this.meter = createFrameMeter(host); // F3: frame times
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.shakeAmount = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(mode === 'showcase' ? 40 : 46, 16 / 9, 0.1, 4000);
    if (mode === 'showcase') {
      this.camera.position.set(0, 2.0, 5.0);
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.target.set(0, 0.9, 0);
      this.controls.enablePan = false;
      this.controls.minDistance = 2.5;
      this.controls.maxDistance = 9;
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.controls.update();
    } else {
      // A three-quarter view from behind your Pokémon (front left) across the field to the opponent,
      // with the lake, woods and peaks behind; it drifts slowly, and shakes when a hit lands.
      this.camBase = new THREE.Vector3(-4.4, 2.3, 6.4);
      this.camLook = new THREE.Vector3(0.7, 1.45, -1.6);
    }
    this.freeCamera = false; // true: something else moves the camera (the arena editor's fly camera)
    this.dolly = 1; // how much further back the battle camera stands in a narrow window
    this.inset = 0; // height (px) of the controls laid over the bottom of the stage
    this.insetTarget = 0;
    this.#fitCamera(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight)); // before the world is built around it

    // The world: physical sky and sun, sky lighting, soft shadows, grass field, arena, trees, haze.
    this.world = buildWorld({ scene: this.scene, renderer: this.renderer, camera: this.camera, dark, mode, environment, weather, arena, quality: markLoad(preferredQuality(this.renderer)) });
    // Fewer pixels when frames are slow; and once it has drawn for a while, the load counts as safe.
    this.perf = createPerf(this.renderer, () => this.world.pixelTop, this.world.effects);
    this.loadTimer = setTimeout(clearLoad, 12000);
    this.flash = new THREE.PointLight(0xffffff, 0, 6);
    this.scene.add(this.flash);

    this.dot = softCircleTexture();
    // Real-time battles: dust, landing rings, afterimages and speed lines (moveFx.js).
    this.moveFx = createMoveFx({ scene: this.scene, dot: this.dot, environment: this.world.environment, quality: () => this.world.quality });
    this.backTexture = cardBackTexture();
    this.textureLoader = new THREE.TextureLoader();
    const models = createModelLoader();
    this.loader = models.loader;
    this.draco = models;

    this.resize = this.resize.bind(this);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(host);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Where each side stands. In a showcase, slot 1 is the practice target. */
  position(slot) {
    if (this.mode === 'showcase') return slot === 0 ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(2.4, 0, -2.6);
    return slot === 0 ? new THREE.Vector3(-1.55, 0, 1.0) : new THREE.Vector3(1.75, 0, -1.6);
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.#fitCamera(w, h);
    this.world?.resize(w, h);
  }

  /**
   * Frame the scene for a window of any shape. In a narrow (upright phone) window the battle
   * camera first widens its lens, then steps back, so both Pokémon stay in view; and the picture
   * is shifted up by half the height of the controls over its bottom edge, so they cover ground,
   * not Pokémon.
   */
  #fitCamera(w, h) {
    this.camera.aspect = w / h;
    if (this.camBase && !this.freeCamera) {
      const need = FRAME_HALF_WIDTH / this.camera.aspect; // tan(half the vertical angle) that shows both sides
      const half = Math.min(Math.max(need, Math.tan(THREE.MathUtils.degToRad(23))), Math.tan(THREE.MathUtils.degToRad(36)));
      this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half));
      this.dolly = Math.max(1, need / half);
      this.camera.position.copy(this.#look()).addScaledVector(this.camBase.clone().sub(this.camLook), this.dolly * (this.sizeFrame ?? 1));
      this.camera.lookAt(this.#look());
    }
    const shift = Math.min(this.inset, h * 0.6) / 2;
    if (shift > 0.5) this.camera.setViewOffset(w, h, 0, shift, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Where the battle camera looks: higher up for tall fighters (see setSizeScale). */
  #look() {
    return this.camLook.clone().setY(this.camLook.y * (this.sizeFrame ?? 1));
  }

  /** The controls over the bottom of the stage are `px` tall: keep the Pokémon above them. */
  setInset(px) {
    this.insetTarget = Math.max(0, px);
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const now = performance.now();
    if (isPaused()) { // the last picture stays, and moves under way carry on from where they were
      for (const tw of this.tweens) tw.start += now - (this.lastFrame ?? now);
      this.lastFrame = now;
      return;
    }
    this.perf.frame(now - (this.lastFrame ?? now));
    if (this.lastFrame != null) this.meter?.frame(now - this.lastFrame);
    this.lastFrame = now;
    this.beforeFrame?.(dt); // a real-time battle advances here, once per drawn frame
    for (const tw of [...this.tweens]) {
      const t = this.skipping ? 1 : Math.min(1, (now - tw.start) / tw.ms);
      tw.update(tw.ease(t), t);
      if (t >= 1) {
        this.tweens.delete(tw);
        tw.done();
      }
    }
    for (const fx of [...this.effects]) if (fx.update(dt) === false) { this.scene.remove(fx.object); fx.dispose?.(); this.effects.delete(fx); }
    this.moveFx?.update(dt);
    for (const tr of this.trainers ?? []) tr?.update(dt, now / 1000);
    for (const s of this.slots) {
      if (!s) continue;
      s.mixer?.update(dt);
      s.breath?.update(now / 1000);
      // Its own gait (walk, trot, slither, swim, wing beats, hover), at its real speed; a playing
      // clip (an attack) keeps the bones meanwhile.
      if (s.anim && s.ready && !s.fainted) s.anim.update(dt, { speed: (s.liveSpeed ?? 0) / s.realScale, air: (s.poseY ?? 0) > 0.05, posing: !(s.clipUntil > now) });
      if (s.ready && !s.fainted) {
        const t = now / 1000 + s.phase;
        s.body.position.y = s.lift + s.air + (s.poseY ?? 0) + (s.anim?.anim ? 0 : Math.sin(t * 2.2) * 0.035);
        s.body.scale.setScalar(s.scale * (1 + Math.sin(t * 2.2 + 1) * 0.012));
        if (s.aura) s.aura.material.opacity = 0.35 + Math.sin(t * 6) * 0.2;
        if (s.aura && s.live) s.aura.position.set(s.base.x, 0.3 + (s.poseY ?? 0), s.base.z);
      }
    }
    this.controls?.update();
    if (Math.abs(this.insetTarget - this.inset) > 0.5) {
      // Glide to the new framing when the controls appear or change height.
      this.inset += (this.insetTarget - this.inset) * (this.calm || this.skipping ? 1 : Math.min(1, dt * 5));
      this.#fitCamera(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight));
    }
    if (this.camBase && !this.freeCamera) {
      const t = now / 1000;
      this.shakeAmount = this.shakeAmount < 0.004 ? 0 : this.shakeAmount * 0.88 ** (dt * 60);
      const k = this.shakeAmount;
      const drift = this.calm ? 0 : 1;
      this.camera.position.copy(this.#look()).addScaledVector(this.camBase.clone().sub(this.camLook), this.dolly * (this.sizeFrame ?? 1));
      this.camera.position.x += Math.sin(t * 0.2) * 0.2 * drift + (Math.random() - 0.5) * k;
      this.camera.position.y += Math.sin(t * 0.27) * 0.07 * drift + (Math.random() - 0.5) * k * 0.5;
      this.camera.lookAt(this.#look());
    }
    this.world.update(now / 1000);
    this.world.render();
    this.#placeAnchors();
    this.afterFrame?.();
  }

  /**
   * Keep an HTML label floating above a fighter (like an AR info banner), inside the stage.
   * The label follows the camera (orbiting in the showcase) and goes away with its element.
   */
  anchor(el, slot) {
    el.classList.add('anchored');
    this.anchors.add({ el, slot });
  }

  #placeAnchors() {
    if (!this.anchors.size) return;
    const W = this.host.clientWidth;
    const H = this.host.clientHeight;
    for (const a of [...this.anchors]) {
      if (!a.el.isConnected) { this.anchors.delete(a); continue; }
      const s = this.slots[a.slot];
      if (!s) continue;
      const p = s.base.clone().setY(s.lift + s.height + 0.25).project(this.camera);
      const w = a.el.offsetWidth;
      const h = a.el.offsetHeight;
      const x = Math.min(W - w / 2 - 8, Math.max(w / 2 + 8, (p.x * 0.5 + 0.5) * W));
      const y = Math.min(H - 8, Math.max(h + 8, (-p.y * 0.5 + 0.5) * H));
      a.el.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
    }
  }

  tween(ms, update, easing = ease.inOut) {
    return new Promise((done) => this.tweens.add({ start: performance.now(), ms, update, ease: easing, done }));
  }

  wait(ms) {
    return this.skipping ? Promise.resolve() : new Promise((r) => setTimeout(r, ms));
  }

  /** Graphics quality: "high" (shadows, ambient occlusion, bloom, dense grass) or "standard". */
  get quality() { return this.world.quality; }

  setQuality(q) {
    this.world.setQuality(q);
    saveQuality(this.world.quality);
    this.perf?.settle();
    this.resize();
  }

  /** Fast-forward the summon sequence (the "Skip" button) until `resume()`. */
  skip() {
    this.skipping = true;
  }

  resume() {
    this.skipping = false;
  }

  /** The platform under a fighter: a disc with a rim in the fighter's type colour. */
  #platform(pos, color) {
    const k = this.cardW * 0.95;
    const group = new THREE.Group();
    this.platformTex ??= stoneTexture();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95 * k, 1.05 * k, 0.12, 48), new THREE.MeshStandardMaterial({ map: this.platformTex, color: 0xf2e6d2, roughness: 0.85, envMapIntensity: 0.45 }));
    disc.position.y = 0.06;
    disc.castShadow = true;
    disc.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.0 * k, 0.035, 8, 64), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.12;
    group.add(disc, rim);
    group.position.copy(pos);
    this.scene.add(group);
    return group;
  }

  async #texture(urls, name, color) {
    for (const url of urls.filter(Boolean)) {
      try {
        const t = await this.textureLoader.loadAsync(url);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        return t;
      } catch { /* try the next picture */ }
    }
    return nameCardTexture(name, color);
  }

  /** A fighter's 3D model, normalised to `height` and standing on y = 0 (null if it can't load). */
  #model(url, height, types = [], measure = 'fit') {
    return loadModel(this.loader, url, height, { realistic: this.world.quality !== 'basic', types, measure });
  }

  /**
   * Sizes: the battle's scale (body.js battleScale), set before the fighters are added.
   */
  setSizeScale(scale) {
    this.sizeScale = scale;
  }

  /** Step the camera back (and look higher) when a fighter stands taller than about 1.3 units. */
  #frameSizes() {
    const tallest = Math.max(1.05, ...this.slots.filter(Boolean).map((s) => s.height + (s.air ?? 0)));
    this.sizeFrame = this.mode === 'showcase' ? 1 : Math.max(1, tallest / 1.3);
    this.#fitCamera(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight));
  }

  /**
   * Put a fighter on the stage, still hidden in its card. `info`: { name, types, modelUrl, cardUrls[],
   * plan? }: with a body plan (creature/body.js) it is drawn at the plan's height (times the battle's
   * scale, see setSizeScale) and moves the way it does. Returns { hasModel }.
   */
  async addFighter(slot, info) {
    this.removeFighter(slot);
    const color = typeColor(info.types?.[0]);
    const pos = this.position(slot);
    const platform = this.#platform(pos, color);
    // Its height by its body plan (real height, compressed to fit); without one (or in the showcase),
    // about the card's width, as in an AR card scanner.
    const real = info.plan && this.mode !== 'showcase';
    const scale = this.sizeScale ?? 1;
    const height = real ? Math.max(0.3, info.plan.heightM * scale) : this.mode === 'showcase' ? 1.2 : 1.05; // never too small to see
    const [front, model] = await Promise.all([this.#texture(info.cardUrls ?? [], info.name, color), this.#model(info.modelUrl, height, info.types, real ? info.plan.measure : 'fit')]);

    const card = new THREE.Group();
    const CARD_W = this.cardW;
    const CARD_H = this.cardH;
    const geo = roundedCardGeometry(CARD_W, CARD_H, 0.05);
    const faceMat = new THREE.MeshStandardMaterial({ map: front, roughness: 0.32, metalness: 0.05, transparent: true, side: THREE.FrontSide });
    const backMat = new THREE.MeshStandardMaterial({ map: this.backTexture, roughness: 0.6, transparent: true, side: THREE.FrontSide });
    const face = new THREE.Mesh(geo, faceMat);
    const back = new THREE.Mesh(geo, backMat);
    back.rotation.y = Math.PI;
    face.position.z = 0.004;
    back.position.z = -0.004;
    for (const m of [face, back]) { m.castShadow = true; m.receiveShadow = true; }
    card.add(face, back);
    card.visible = false;
    this.scene.add(card);

    // The Pokémon stands on the card's upper half; its Poké Ball sits on the lower half.
    const base = pos.clone().add(new THREE.Vector3(0, 0, -CARD_H * 0.14));
    const body = new THREE.Group();
    body.position.copy(base);
    const target = this.position(1 - slot);
    const faceAngle = Math.atan2(target.x - pos.x, target.z - pos.z);
    // Face the opponent, turned a little towards the camera so the front side shows.
    body.rotation.y = this.mode === 'showcase' ? 0 : faceAngle * 0.65 + (slot === 0 ? 0.25 : -0.15);
    let fighterObject;
    if (model) {
      fighterObject = model.object;
    } else {
      // No model: the card stands up and is the fighter.
      const stand = new THREE.Group();
      const standCard = new THREE.Mesh(geo, faceMat.clone());
      const standBack = new THREE.Mesh(geo, backMat.clone());
      standBack.rotation.y = Math.PI;
      standCard.position.set(0, CARD_H / 2 * 1.25, 0.004);
      standBack.position.set(0, CARD_H / 2 * 1.25, -0.004);
      for (const m of [standCard, standBack]) m.castShadow = true;
      stand.add(standCard, standBack);
      stand.scale.setScalar(1.25);
      fighterObject = stand;
    }
    body.add(fighterObject);
    body.visible = false;
    this.scene.add(body);
    const mixer = model?.clips.length ? new THREE.AnimationMixer(model.object.children[0]) : null;
    // It moves in code the way its body plan says, unless it has a walk of its own (creature/animate.js).
    // Alive: its gait (unless it has a walk of its own), blinking eyes and burning flames (creature/life.js).
    const anim = model ? bringToLife(model, info.plan, { dexId: info.dexId ?? null, quality: this.world.quality, animate: Boolean(info.plan) && !pickClips(model.clips).walk }) : null;
    const breath = model && !mixer && !anim?.anim ? breathing(model.object) : null; // a skeleton without clips still breathes
    if (model) await warmUp(this.renderer, model.object, this.camera, this.scene); // ready to draw before the battle starts
    const fly = info.plan ? battleBody(info.plan, real ? scale : 1.05 / info.plan.heightM) : null;
    const ball = this.#pokeBall(this.mode === 'showcase' ? 0.15 : 0.13);
    ball.group.position.copy(pos).add(new THREE.Vector3(CARD_W * 0.22, 0, CARD_H * 0.3));
    ball.group.visible = false;
    this.scene.add(ball.group);

    this.slots[slot] = {
      slot, info, color, pos, base, platform, card, faceMat, backMat, body, model, mixer, breath, ball, anim,
      air: fly?.air ?? 0, // flyers and levitators float above the card
      realScale: real ? scale : 1.05 / (info.plan?.heightM || 1.05), // field units per real metre
      height: model?.height ?? CARD_H * 1.25 * 1.25,
      lift: 0, scale: 1, phase: slot * 1.7, ready: false, fainted: false, aura: null,
    };
    this.#frameSizes();
    return { hasModel: Boolean(model) };
  }

  removeFighter(slot) {
    const s = this.slots[slot];
    if (!s) return;
    s.windup?.geometry.dispose();
    s.windup?.material.dispose();
    this.scene.remove(s.platform, s.card, s.body, s.ball?.group);
    this.slots[slot] = null;
  }

  /** A Poké Ball (our own simple model): the top half is hinged at the back so it can open. */
  #pokeBall(r) {
    const group = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0xe11d2a, roughness: 0.35, metalness: 0.05 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const black = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), white);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, r * 0.14, 32, 1, true), black);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.26, r * 0.26, r * 0.12, 24), white);
    button.rotation.x = Math.PI / 2;
    button.position.z = r * 0.98;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.36, r * 0.36, r * 0.08, 24), black);
    ring.rotation.x = Math.PI / 2;
    ring.position.z = r * 0.95;
    const lid = new THREE.Group(); // hinge at the back edge
    lid.position.z = -r;
    const top = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), red);
    top.position.z = r;
    lid.add(top);
    const inner = new THREE.Group();
    inner.position.y = r;
    inner.add(bottom, band, ring, button, lid);
    inner.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.add(inner);
    // Face the camera with its button.
    group.userData.radius = r;
    return { group, lid, radius: r };
  }

  /**
   * The summon: the card lands face up, a Poké Ball drops onto it and pops open, and the
   * Pokémon comes out standing on the card (like an AR card scanner, but no scanning needed).
   */
  async summon(slot) {
    const s = this.slots[slot];
    if (!s) return;
    const { card, pos, color, ball } = s;
    card.visible = true;
    card.position.set(pos.x, 3.2, pos.z + 0.4);
    card.rotation.set(-0.2, 0, 0.3);
    // 1. The card falls in, spinning, and lands flat (face up) on the platform.
    await this.tween(650, (t) => {
      card.position.y = 3.2 + (0.135 - 3.2) * t;
      card.position.z = pos.z + 0.4 * (1 - t);
      card.rotation.x = -0.2 + (-Math.PI / 2 + 0.2) * t + Math.sin(t * Math.PI) * 0.6;
      card.rotation.z = 0.3 * (1 - t) + Math.PI * 2 * t;
    }, ease.out);
    card.rotation.set(-Math.PI / 2, 0, 0);
    this.#burst(new THREE.Vector3(pos.x, 0.15, pos.z), 0xffffff, { count: 24, speed: 1.2, life: 0.45, size: 0.06 });

    // 2. The Poké Ball drops onto the card and bounces.
    const bx = ball.group.position.x;
    const bz = ball.group.position.z;
    ball.group.rotation.y = Math.atan2(this.camera.position.x - bx, this.camera.position.z - bz);
    ball.group.visible = true;
    ball.lid.rotation.x = 0;
    await this.tween(650, (t) => {
      const bounce = Math.abs(Math.cos(t * Math.PI * 2.5)) * (1 - t) ** 1.6;
      ball.group.position.y = 0.135 + bounce * 2.2;
      ball.group.rotation.z = Math.sin(t * 20) * 0.15 * (1 - t);
    }, (t) => t);
    ball.group.position.y = 0.135;

    // 3. Charge-up: the ball wobbles, a ring and a beam of light rise in the type colour.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(s.base.x, 0.15, s.base.z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 2.6, 32, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(s.base.x, 1.4, s.base.z);
    this.scene.add(ring, beam);
    this.#sparkles(new THREE.Vector3(pos.x, 0.2, pos.z), color, 0.9);
    await this.tween(800, (t) => {
      ball.group.rotation.z = Math.sin(t * Math.PI * 6) * 0.25 * Math.sin(t * Math.PI);
      ring.scale.setScalar(1 + t * 1.4);
      ring.material.opacity = 0.9 * (1 - t * 0.6);
      beam.material.opacity = Math.sin(t * Math.PI) * 0.45;
      beam.scale.set(1, 0.3 + t * 0.7, 1);
      s.faceMat.emissive = new THREE.Color(color);
      s.faceMat.emissiveIntensity = Math.sin(t * Math.PI) * 0.6;
    });
    ball.group.rotation.z = 0;

    // 4. The ball pops open with a flash, and the Pokémon comes out onto the card.
    this.flash.color.set(color);
    this.flash.position.set(s.base.x, 1, s.base.z + 0.6);
    s.body.visible = true;
    s.body.scale.setScalar(0.001);
    s.body.position.set(s.base.x, -0.3, s.base.z);
    const ballTop = ball.group.position.clone().setY(0.135 + ball.radius * 2);
    this.#burst(ballTop, 0xffffff, { count: 40, speed: 2.2, life: 0.6, size: 0.08 });
    this.#burst(new THREE.Vector3(s.base.x, 0.4, s.base.z), color, { count: 70, speed: 2.6, life: 0.8, size: 0.09 });
    await this.tween(700, (t) => {
      ball.lid.rotation.x = -1.9 * Math.min(1, t * 2.2);
      s.body.scale.setScalar(Math.max(0.001, t));
      s.body.position.y = -0.3 + 0.44 * Math.min(1, t * 1.2);
      this.flash.intensity = 25 * Math.sin(Math.min(1, t * 1.6) * Math.PI);
      beam.material.opacity = 0.45 * (1 - t);
      ring.material.opacity = 0.35 * (1 - t);
    }, ease.back);
    this.flash.intensity = 0;
    this.scene.remove(ring, beam);
    s.faceMat.emissiveIntensity = 0;
    s.lift = 0.14;
    s.scale = 1;
    s.ready = true;
    if (s.model?.attackClip && s.mixer) this.#playClip(s, s.model.attackClip);
    // The ball closes again and stays on the card.
    await this.tween(350, (t) => { ball.lid.rotation.x = -1.9 * (1 - t); });
  }

  #playClip(s, clip, fade = 0.15) {
    const action = s.mixer.clipAction(clip);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = false;
    action.fadeIn(fade).play();
    s.clipUntil = performance.now() + clip.duration * 1000;
    return action;
  }

  /** Screen position (px, relative to the host) of a point above a fighter, for floating text. */
  screenPoint(slot, y = 1.6) {
    const s = this.slots[slot];
    const p = (s ? (s.base ?? s.pos).clone() : this.position(slot)).setY(s?.height ? s.lift + (s.air ?? 0) + s.height * 0.8 : y).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.host.clientWidth, y: (-p.y * 0.5 + 0.5) * this.host.clientHeight };
  }

  float(slot, text, kind = 'damage') {
    const { x, y } = this.screenPoint(slot);
    const el = document.createElement('div');
    el.className = `stage-float ${kind}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.overlay.append(el);
    setTimeout(() => el.remove(), 1400);
  }

  /** Lunge at the other side and send a type-coloured effect. */
  async attack(slot, { type } = {}) {
    const s = this.slots[slot];
    if (!s?.ready) return;
    const color = typeColor(type ?? s.info.types?.[0]);
    const from = s.base.clone();
    const to = this.slots[1 - slot]?.base?.clone() ?? this.position(1 - slot);
    const dir = to.clone().sub(from).setY(0).normalize();
    s.anim?.gesture(); // arms thrown forward
    this.trainers?.[slot]?.cheer();
    if (s.model?.attackClip && s.mixer) this.#playClip(s, s.model.attackClip);
    // Wind up (a step back), then lunge forward and let the move fly.
    const step = (k) => s.body.position.set(from.x + dir.x * k, s.body.position.y, from.z + dir.z * k);
    await this.tween(130, (t) => step(-0.3 * t), ease.out);
    await this.tween(220, (t) => step(-0.3 + 1.0 * t), ease.out);
    const projectile = this.#projectile(from.clone().setY(0.9), to.clone().setY(0.8), color, type);
    await this.tween(260, (t) => s.body.position.set(from.x + dir.x * 0.7 * (1 - t), s.body.position.y, from.z + dir.z * 0.7 * (1 - t)));
    await projectile;
  }

  /** Take a hit: shake, a red flash, and the damage number. */
  async hit(slot, { amount = 0, weakness = false } = {}) {
    const s = this.slots[slot];
    if (!s) return;
    this.float(slot, amount > 0 ? `-${amount}` : 'No damage', weakness ? 'damage weak' : amount > 0 ? 'damage' : 'miss');
    if (amount <= 0) return this.wait(300);
    this.#impact(weakness ? 0.24 : 0.17);
    const mats = [];
    s.body.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if ('emissive' in m) mats.push([m, m.emissive.clone(), m.emissiveIntensity]); });
    const x0 = s.base.x;
    await this.tween(420, (t) => {
      if (!s.live) s.body.position.x = x0 + Math.sin(t * Math.PI * 8) * 0.12 * (1 - t); // (a live fighter is moved by the battle)
      const k = Math.sin(t * Math.PI * 3) > 0 ? 1 : 0;
      for (const [m] of mats) { m.emissive.setRGB(k, 0.05 * k, 0.05 * k); m.emissiveIntensity = k * 0.9; }
    }, (t) => t);
    for (const [m, e, i] of mats) { m.emissive.copy(e); m.emissiveIntensity = i; }
    if (!s.live) s.body.position.x = x0;
  }

  async heal(slot, amount) {
    const s = this.slots[slot];
    if (!s) return;
    this.float(slot, `+${amount}`, 'heal');
    this.#sparkles((s.live ? s.base : s.pos).clone().setY(0.2), 0x4ade80, 1.4);
    await this.wait(700);
  }

  async charge(slot, amount = 1) {
    const s = this.slots[slot];
    if (!s) return;
    this.float(slot, `+${amount} energy`, 'energy');
    this.#sparkles((s.live ? s.base : s.pos).clone().setY(0.2), 0xfacc15, 1.1);
    await this.wait(600);
  }

  /** Power-up from an ability: a glowing ring stays around the fighter until its next attack. */
  async boost(slot, on = true) {
    const s = this.slots[slot];
    if (!s) return;
    if (s.aura) { this.scene.remove(s.aura); s.aura = null; }
    if (!on) return;
    const aura = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 8, 64), new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    aura.rotation.x = Math.PI / 2;
    aura.position.copy(s.base).setY(0.3);
    this.scene.add(aura);
    s.aura = aura;
    this.float(slot, 'Powered up!', 'energy');
    this.#burst(s.pos.clone().setY(0.6), s.color, { count: 40, speed: 1.6, life: 0.7, size: 0.07 });
    await this.wait(700);
  }

  async faint(slot) {
    const s = this.slots[slot];
    if (!s) return;
    s.fainted = true;
    this.trainers?.[slot]?.slump();
    if (s.aura) { this.scene.remove(s.aura); s.aura = null; }
    if (s.model?.faintClip && s.mixer) this.#playClip(s, s.model.faintClip);
    const mats = [];
    s.body.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) { m.transparent = true; mats.push(m); } });
    const y0 = s.body.position.y;
    const z0 = s.body.rotation.z;
    // Topple over sideways and sink, fading away.
    await this.tween(1100, (t) => {
      s.body.position.y = y0 - t * 0.6;
      s.body.rotation.z = z0 + t * 1.35 * (s.slot === 0 ? -1 : 1);
      for (const m of mats) m.opacity = 1 - t;
      s.faceMat.opacity = 1 - t * 0.45;
    });
    s.body.visible = false;
  }

  // ---- real-time battles ----

  /**
   * Each side's trainer, behind its Pokémon (battle/trainers.js). `sides`: [{ model: { url } | null,
   * preset }] for slot 0 and 1. Not in the showcase. Resolves once their models are loaded.
   */
  async addTrainers(sides) {
    if (this.mode === 'showcase') return;
    for (const tr of this.trainers ?? []) tr?.dispose();
    this.trainers = sides.map((side, slot) => {
      if (!side) return null;
      const tr = battleTrainer(THREE, { ...side, scale: this.sizeScale ?? 1, loader: this.loader, loadModel, pickClips, realistic: this.world.quality !== 'basic', prepare: (o) => warmUp(this.renderer, o, this.camera, this.scene) });
      // Yours stands to the left of your Pokémon, a little behind (the camera is behind your side); the
      // rival's stands behind theirs, a step aside.
      const at = trainerSpot(this.position(slot), this.position(1 - slot), slot === 0 ? { back: 0.35, aside: -1.5 } : { back: 1.2, aside: 0.7 });
      tr.avatar.position.set(at.x, 0, at.z);
      tr.avatar.rotation.y = at.facing;
      tr.home = at;
      this.scene.add(tr.avatar);
      return tr;
    });
    await Promise.all(this.trainers.map((tr) => tr?.ready));
  }

  /**
   * After the intro of a real-time battle: the cards, platforms and Poké Balls go away and the
   * Pokémon move freely (setPose each frame); the camera follows behind your Pokémon (slot 0).
   * The trainers step back to the field's edge (`ring`: its radius plus a little).
   */
  goLive({ ring = null } = {}) {
    if (ring) {
      for (const tr of this.trainers ?? []) {
        if (!tr) continue;
        const d = Math.hypot(tr.home.x, tr.home.z) || 1;
        tr.avatar.position.set((tr.home.x / d) * ring, 0, (tr.home.z / d) * ring);
        tr.avatar.rotation.y = Math.atan2(-tr.home.x, -tr.home.z); // facing the middle of the field
      }
    }
    for (const s of this.slots) {
      if (!s) continue;
      s.live = true;
      this.scene.remove(s.platform, s.card, s.ball?.group);
      s.lift = 0.02;
      if (s.mixer) {
        s.mixer.stopAllAction();
        const { idle, walk } = pickClips(s.model.clips);
        s.liveIdle = idle ? s.mixer.clipAction(idle) : null;
        s.liveWalk = walk ? s.mixer.clipAction(walk) : null;
        s.liveAttack = s.model.clips.find((clip) => /attack|shoot|strike|special|cast|move[_ -]?\d/i.test(clip.name)
          && clip !== idle && clip !== walk) ?? null;
      }
      s.windup = new THREE.Mesh(new THREE.RingGeometry(0.47, 0.58, 32),
        new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      s.windup.rotation.x = -Math.PI / 2;
      s.windup.position.y = 0.08;
      s.windup.visible = false;
      s.body.add(s.windup);
    }
    this.liveFx = { shots: new Map(), zone: null };
  }

  /** Position and movement from the real-time simulation. */
  setPose(slot, { x, y = 0, z, facing = 0, down = false, speed = 0, dt = 1 / 60 }) {
    const s = this.slots[slot];
    if (!s?.live || s.fainted) return;
    s.base.set(x, 0, z);
    s.body.position.x = x;
    s.body.position.z = z;
    s.poseY = y;
    s.liveSpeed = speed;
    s.body.rotation.y = facing;
    this.moveFx.track(slot, x, y, z, facing);
    const blend = 1 - Math.exp(-dt * 16);
    s.body.rotation.z += ((down ? 1.25 * (slot ? 1 : -1) : 0) - s.body.rotation.z) * blend;
    s.body.rotation.x += ((s.windup?.visible && !s.liveAttack ? -0.16 : 0) - s.body.rotation.x) * blend;
    const gait = down || s.liveCastAction?.isRunning() ? null : (y < 0.05 && speed > 0.35 ? s.liveWalk : s.liveIdle) ?? s.liveIdle;
    if (gait !== s.liveGait) {
      s.liveGait?.fadeOut(0.1);
      gait?.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.1).play();
      s.liveGait = gait;
    }
    if (gait && gait === s.liveWalk) gait.setEffectiveTimeScale(Math.max(0.65, Math.min(2, speed / 2.5)));
  }

  /** The chase camera: behind fighter `me`, looking past it at `foe` (smoothed). */
  follow(me, foe, dt = 1 / 60) {
    if (!this.camBase) return;
    const dx = foe.x - me.x;
    const dz = foe.z - me.z;
    const d = Math.hypot(dx, dz) || 1;
    const fx = dx / d;
    const fz = dz / d;
    const back = 5.4 + Math.min(2.5, d * 0.3);
    // (Reused vectors: this runs every frame.)
    const goalBase = (this.goalBase ??= new THREE.Vector3()).set(me.x - fx * back - fz * 1.6, 3.1 + Math.min(1.4, d * 0.1), me.z - fz * back + fx * 1.6);
    const goalLook = (this.goalLook ??= new THREE.Vector3()).set(me.x + fx * Math.min(d, 4) * 0.55, 1.0, me.z + fz * Math.min(d, 4) * 0.55);
    const k = this.calm ? 1 : 1 - Math.exp(-dt * 7.7); // 0.12 a frame at 60 Hz, the same glide at 144
    this.camBase.lerp(goalBase, k);
    this.camLook.lerp(goalLook, k);
  }

  liveCastStart(slot, moveType) {
    const s = this.slots[slot];
    if (!s?.live || s.fainted) return;
    s.windup.material.color.set(typeColor(moveType));
    s.windup.visible = true;
    s.anim?.gesture();
    this.trainers?.[slot]?.cheer(0.6);
    if (s.liveAttack) s.liveCastAction = this.#playClip(s, s.liveAttack, 0.07);
  }

  liveCastEnd(slot, interrupted) {
    const s = this.slots[slot];
    if (!s?.windup) return;
    s.windup.visible = false;
    if (interrupted) {
      s.liveCastAction?.fadeOut(0.08);
      s.liveCastAction = null;
    }
  }

  /** Impact visuals start at the move's simulation release. */
  liveMove(slot, { kind, moveType, x, y, z }) {
    const s = this.slots[slot];
    if (!s?.live) return;
    const color = typeColor(moveType ?? s.info.types?.[0]);
    const f = s.body.rotation.y;
    const at = new THREE.Vector3(x + Math.sin(f) * 0.8, y + 0.7, z + Math.cos(f) * 0.8);
    const close = kind === 'melee' || kind === 'rush';
    this.#burst(at, color, close ? { count: 30, speed: 2.2, life: 0.35, size: 0.08 } : { count: 14, speed: 1, life: 0.25, size: 0.06 });
    if (close) this.moveFx.speedLines(x, z, f, color);
  }

  /** The projectiles in flight, by id: glowing orbs in their type's colour; gone ones are removed. */
  syncShots(shots) {
    const live = this.liveFx?.shots;
    if (!live) return;
    const seen = new Set();
    for (const p of shots) {
      seen.add(p.id);
      let orb = live.get(p.id);
      if (!orb) {
        const color = typeColor(p.move.type);
        orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        orb.scale.setScalar(0.75);
        const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        core.scale.setScalar(0.45);
        orb.add(core);
        this.scene.add(orb);
        live.set(p.id, orb);
      }
      orb.position.set(p.x, p.y, p.z);
    }
    for (const [id, orb] of live) {
      if (seen.has(id)) continue;
      this.scene.remove(orb);
      orb.material.dispose();
      live.delete(id);
    }
  }

  /** A projectile bursts (on a hit, or fizzling out at the edge). */
  burstAt(x, z, type, small = false) {
    this.#burst(new THREE.Vector3(x, 0.75, z), typeColor(type), small ? { count: 12, speed: 0.8, life: 0.3, size: 0.06 } : { count: 36, speed: 2, life: 0.45, size: 0.09 });
  }

  /** A dodge: a quick white puff where it started. */
  dodgeFx(slot) {
    const s = this.slots[slot];
    if (s) this.#burst(s.base.clone().setY((s.poseY ?? 0) + 0.4), 0xffffff, { count: 18, speed: 1.4, life: 0.3, size: 0.07 });
    if (s) this.moveFx.dash(slot, s.body, typeColor(s.info.types?.[0]));
  }

  /** The edge of the field when it closes in (League Stadium): a glowing ring on the ground. */
  setZone(radius) {
    if (!this.liveFx) return;
    let ring = this.liveFx.zone;
    if (!ring) {
      ring = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96), new THREE.MeshBasicMaterial({ color: 0xff6a4a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      this.scene.add(ring);
      this.liveFx.zone = ring;
    }
    ring.scale.setScalar(radius);
  }

  // ---- effects ----

  /** A hit lands: the camera shakes and the screen flashes white for a moment. */
  #impact(shake) {
    if (this.calm) return;
    this.shakeAmount = Math.max(this.shakeAmount, shake);
    this.flashEl.classList.add('on');
    setTimeout(() => this.flashEl.classList.remove('on'), 70);
  }

  #points(count, color, size) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const mat = new THREE.PointsMaterial({ color, size, map: this.dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    return new THREE.Points(geo, mat);
  }

  /** Particles bursting out from a point. */
  #burst(at, color, { count = 40, speed = 2, life = 0.7, size = 0.08, gravity = -2.5 } = {}) {
    const pts = this.#points(count, color, size);
    const pos = pts.geometry.attributes.position;
    const vel = [];
    for (let i = 0; i < count; i++) {
      pos.setXYZ(i, at.x, at.y, at.z);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      vel.push(v);
    }
    let age = 0;
    this.scene.add(pts);
    this.effects.add({
      object: pts,
      dispose: () => { pts.geometry.dispose(); pts.material.dispose(); },
      update: (dt) => {
        age += dt;
        for (let i = 0; i < count; i++) {
          vel[i].y += gravity * dt;
          pos.setXYZ(i, pos.getX(i) + vel[i].x * dt, pos.getY(i) + vel[i].y * dt, pos.getZ(i) + vel[i].z * dt);
        }
        pos.needsUpdate = true;
        pts.material.opacity = Math.max(0, 1 - age / life);
        return age < life;
      },
    });
  }

  /** Sparkles rising around a spot (charge, heal, summon). */
  #sparkles(at, color, life = 1) {
    const count = 40;
    const pts = this.#points(count, color, 0.07);
    const pos = pts.geometry.attributes.position;
    const seeds = Array.from({ length: count }, () => ({ a: Math.random() * Math.PI * 2, r: 0.2 + Math.random() * 0.5, v: 0.6 + Math.random() * 1.2 }));
    let age = 0;
    this.scene.add(pts);
    this.effects.add({
      object: pts,
      dispose: () => { pts.geometry.dispose(); pts.material.dispose(); },
      update: (dt) => {
        age += dt;
        seeds.forEach((s, i) => {
          const a = s.a + age * 3;
          pos.setXYZ(i, at.x + Math.cos(a) * s.r, at.y + age * s.v, at.z + Math.sin(a) * s.r);
        });
        pos.needsUpdate = true;
        pts.material.opacity = Math.max(0, 1 - age / life);
        return age < life;
      },
    });
  }

  /** The move itself: a stream of particles in an arc, a zig-zag bolt for Lightning, then a burst. */
  #projectile(from, to, color, type) {
    return new Promise((resolve) => {
      const count = 46;
      const pts = this.#points(count, color, type === 'Water' ? 0.1 : 0.12);
      const pos = pts.geometry.attributes.position;
      const offsets = Array.from({ length: count }, () => [Math.random() * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25]);
      let age = 0;
      const life = 0.45;
      let bolt = null;
      if (type === 'Lightning') {
        const pointsArr = [];
        for (let i = 0; i <= 10; i++) {
          const p = to.clone().setY(3.2 - i * 0.26);
          if (i > 0 && i < 10) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4));
          pointsArr.push(p);
        }
        bolt = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pointsArr), new THREE.LineBasicMaterial({ color: 0xfff7a0, transparent: true }));
        bolt.visible = false;
        this.scene.add(bolt);
      }
      this.scene.add(pts);
      this.effects.add({
        object: pts,
        dispose: () => { pts.geometry.dispose(); pts.material.dispose(); if (bolt) { this.scene.remove(bolt); bolt.geometry.dispose(); } },
        update: (dt) => {
          age += dt;
          const k = Math.min(1, age / life);
          for (let i = 0; i < count; i++) {
            const lag = Math.max(0, Math.min(1, k * 1.3 - offsets[i][0]));
            const p = from.clone().lerp(to, lag);
            p.y += Math.sin(lag * Math.PI) * 0.6;
            pos.setXYZ(i, p.x + offsets[i][1], p.y + offsets[i][2], p.z + offsets[i][1]);
          }
          pos.needsUpdate = true;
          if (bolt) bolt.visible = k > 0.6 && Math.random() > 0.3;
          if (k >= 1) {
            this.#burst(to, color, { count: 60, speed: 2.4, life: 0.6, size: 0.09 });
            this.flash.color.set(color);
            this.flash.position.copy(to).setY(1.2);
            this.flash.intensity = 12;
            setTimeout(() => { this.flash.intensity = 0; }, 140);
            resolve();
            return false;
          }
          return true;
        },
      });
      if (this.skipping) resolve();
    });
  }

  /** A practice target for the showcase (slot 1): a simple ring target on a post. */
  addTarget() {
    const pos = this.position(1);
    const group = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 12), new THREE.MeshStandardMaterial({ color: 0x8b5a2b }));
    post.position.y = 0.45;
    group.add(post);
    [[0.45, 0xef4444], [0.32, 0xffffff], [0.19, 0xef4444]].forEach(([r, c], i) => {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide }));
      disc.position.set(0, 1.25, 0.01 * i);
      group.add(disc);
    });
    group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.position.copy(pos);
    group.lookAt(this.position(0).setY(0));
    this.scene.add(group);
    this.slots[1] = { slot: 1, info: { types: ['Colorless'] }, pos, base: pos.clone(), height: 1.5, body: group, card: new THREE.Group(), faceMat: new THREE.MeshBasicMaterial(), platform: new THREE.Group(), lift: 0, scale: 1, phase: 0, ready: false, fainted: false };
  }

  dispose() {
    for (const s of this.slots) {
      s?.windup?.geometry.dispose();
      s?.windup?.material.dispose();
    }
    for (const tr of this.trainers ?? []) tr?.dispose();
    this.moveFx?.dispose();
    clearTimeout(this.loadTimer);
    clearLoad(); // left on purpose: not a crash
    this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    this.world.dispose();
    this.meter?.dispose();
    this.controls?.dispose();
    this.draco.dispose();
    this.scene.traverse((o) => {
      o.geometry?.dispose?.();
      for (const m of [].concat(o.material ?? [])) { m.map?.dispose?.(); m.dispose?.(); }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.overlay.remove();
    this.vignette.remove();
    this.flashEl.remove();
  }
}

/**
 * The same stage without WebGL: the cards themselves on a flat arena, with CSS animations.
 * Same methods as BattleStage, so the page doesn't care which one it got.
 */
export class FlatStage {
  constructor(host, { mode = 'battle' } = {}) {
    this.host = host;
    this.mode = mode;
    this.el = document.createElement('div');
    this.el.className = `flat-stage ${mode}`;
    this.overlay = document.createElement('div');
    this.overlay.className = 'stage-overlay';
    host.append(this.el, this.overlay);
    this.slots = [null, null];
  }

  /** The controls over the bottom are `px` tall: the cards stay above them. */
  setInset(px) { this.el.style.setProperty('--dock', `${Math.max(0, px)}px`); }

  wait(ms) { return this.skipping ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)); }
  skip() { this.skipping = true; }
  resume() { this.skipping = false; }

  async addFighter(slot, info) {
    const el = document.createElement('div');
    el.className = `flat-fighter slot-${slot}`;
    const img = document.createElement('img');
    img.alt = info.name;
    img.src = info.cardUrls?.find(Boolean) ?? '';
    el.append(img);
    el.style.setProperty('--type', `#${typeColor(info.types?.[0]).toString(16).padStart(6, '0')}`);
    this.el.append(el);
    this.slots[slot] = el;
    return { hasModel: false };
  }

  addTarget() {
    const el = document.createElement('div');
    el.className = 'flat-fighter slot-1 target';
    el.textContent = '🎯';
    this.el.append(el);
    this.slots[1] = el;
  }

  async #anim(slot, cls, ms) {
    const el = this.slots[slot];
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    await this.wait(ms);
    el.classList.remove(cls);
  }

  screenPoint(slot) {
    const el = this.slots[slot];
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const h = this.host.getBoundingClientRect();
    return { x: r.left - h.left + r.width / 2, y: r.top - h.top + 10 };
  }

  float(slot, text, kind = 'damage') {
    const { x, y } = this.screenPoint(slot);
    const el = document.createElement('div');
    el.className = `stage-float ${kind}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.overlay.append(el);
    setTimeout(() => el.remove(), 1400);
  }

  summon(slot) { return this.#anim(slot, 'summon', 900); }
  attack(slot) { return this.#anim(slot, `lunge-${slot}`, 500); }
  async hit(slot, { amount = 0, weakness = false } = {}) {
    this.float(slot, amount > 0 ? `-${amount}` : 'No damage', weakness ? 'damage weak' : amount > 0 ? 'damage' : 'miss');
    if (amount > 0) await this.#anim(slot, 'shake', 450);
  }
  async heal(slot, amount) { this.float(slot, `+${amount}`, 'heal'); await this.wait(600); }
  async charge(slot, amount = 1) { this.float(slot, `+${amount} energy`, 'energy'); await this.wait(500); }
  async boost(slot, on = true) { this.slots[slot]?.classList.toggle('boosted', on); if (on) this.float(slot, 'Powered up!', 'energy'); await this.wait(on ? 500 : 0); }
  async faint(slot) { this.slots[slot]?.classList.add('fainted'); await this.wait(900); }
  dispose() { this.el.remove(); this.overlay.remove(); }
}
