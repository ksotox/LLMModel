// Packs the Sanctuary's stylized nature from Quaternius' Stylized Nature MegaKit (Standard, CC0 1.0;
// quaternius.com) into one small web file: every model the Sanctuary uses in one GLB (shared textures
// once), vertex data quantized, textures as WebP (bark 1024, the rest 512). The owner supplied the pack; its
// glTF files are read from a folder outside the repository and only the built GLB is committed.
//
//   node scripts/build-sanctuary-nature.mjs <pack folder with the .gltf files> [out = public/assets/sanctuary-nature]

import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import { LEAF_COLOURS } from '../public/js/sanctuary/natureLayout.js';

const SRC = path.resolve(process.argv[2] ?? 'nature-pack');
const OUT = path.resolve(process.argv[3] ?? 'public/assets/sanctuary-nature');

/** The models the Sanctuary uses, by role (public/js/sanctuary/natureLayout.js places them). */
export const MODELS = {
  tree: ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_5'],
  pine: ['Pine_1', 'Pine_2', 'Pine_3'],
  twisted: ['TwistedTree_1'],
  dead: ['DeadTree_1'],
  bush: ['Bush_Common', 'Bush_Common_Flowers'],
  grass: ['Grass_Common_Short', 'Grass_Common_Tall', 'Grass_Wispy_Tall'],
  flower: ['Flower_3_Group', 'Flower_4_Group', 'Clover_1'],
  fern: ['Fern_1'],
  plant: ['Plant_1_Big'],
  mushroom: ['Mushroom_Common'],
  rock: ['Rock_Medium_1', 'Rock_Medium_2'],
  stone: ['RockPath_Round_Wide', 'Pebble_Round_1'],
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const triangles = (doc) => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives()
  .reduce((t, p) => t + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);

fs.mkdirSync(OUT, { recursive: true });
const manifest = {
  source: 'Stylized Nature MegaKit (Standard) by Quaternius, quaternius.com', licence: 'CC0 1.0',
  built: new Date().toISOString(), roles: MODELS,
};
// One file for all of them, so the shared bark, leaf and rock textures download once. Each model is a
// top-level node named after it (the game instances each node's meshes).
const target = new Document();
const scene = target.createScene('nature');
const counts = {};
const add = (doc, name) => {
  const map = mergeDocuments(target, doc);
  const holder = target.createNode(name);
  for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) holder.addChild(map.get(n));
  scene.addChild(holder);
  for (const s of target.getRoot().listScenes()) if (s !== scene) s.dispose();
};
for (const name of Object.values(MODELS).flat()) {
  const doc = await io.read(path.join(SRC, `${name}.gltf`));
  counts[name] = triangles(doc);
  add(doc, name);
}
for (const mat of target.getRoot().listMaterials()) {
  // Cut-out leaves stay cut out; bark and stone are solid (the pack marks some bark MASK for nothing).
  if (/^Bark|Rocks|PathRocks|Mushrooms/.test(mat.getName())) mat.setAlphaMode('OPAQUE');
  if (mat.getAlphaMode() === 'MASK') mat.setAlphaCutoff(0.45);
}
// Vertex data quantized (KHR_mesh_quantization, which three.js reads as is): about half the bytes.
await target.transform(dedup(), weld(), unpartition(), prune({ keepLeaves: true }), quantize(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 80, pattern: /^Bark/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82, pattern: /^(?!Bark)/ }));
// The pack's cut-out textures are white where they're see-through; far away (smaller mipmaps) that white
// bleeds into the leaf edges and the crowns look frosted. Spread each leaf colour into the see-through
// pixels (alpha unchanged), as a texture baker would.
for (const tex of target.getRoot().listTextures()) {
  const { data, info } = await sharp(tex.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (![...Array(64)].some((_, k) => data[Math.floor((k / 64) * info.width * info.height) * 4 + 3] < 128)) continue;
  const { width: W, height: H } = info;
  const solid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) solid[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
  for (let pass = 0; pass < 24; pass++) {
    const next = solid.slice();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (solid[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || !solid[yy * W + xx]) continue;
          const j = (yy * W + xx) * 4;
          r += data[j]; g += data[j + 1]; b += data[j + 2]; n++;
        }
        if (n) { data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n; next[i] = 1; }
      }
    }
    solid.set(next);
  }
  tex.setImage(await sharp(data, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 82, alphaQuality: 95 }).toBuffer()).setMimeType('image/webp');
}
// Colour variants of the leafy trees (CommonTree_1_Autumn, …): the same geometry and bark, a recoloured
// leaf texture (each leaf pixel's brightness, relative to the pack's leaf green, times the new colour).
const leaves = target.getRoot().listMaterials().find((m) => m.getName() === 'Leaves_NormalTree');
const { data: leafPx, info: leafInfo } = await sharp(leaves.getBaseColorTexture().getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const LEAF_BRIGHTNESS = 107; // the pack's leaf green (88, 122, 0), as luminance
const copyNode = (src, swap) => {
  const node = target.createNode(src.getName()).setTranslation(src.getTranslation()).setRotation(src.getRotation()).setScale(src.getScale());
  const mesh = src.getMesh();
  if (mesh) {
    const copy = target.createMesh(mesh.getName());
    for (const p of mesh.listPrimitives()) copy.addPrimitive(p.clone().setMaterial(p.getMaterial() === leaves ? swap : p.getMaterial()));
    node.setMesh(copy);
  }
  for (const child of src.listChildren()) node.addChild(copyNode(child, swap));
  return node;
};
const variants = {};
for (const [colour, [r, g, b]] of Object.entries(LEAF_COLOURS)) {
  const px = Buffer.from(leafPx);
  for (let i = 0; i < px.length; i += 4) {
    const k = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / LEAF_BRIGHTNESS;
    px[i] = Math.min(255, r * k); px[i + 1] = Math.min(255, g * k); px[i + 2] = Math.min(255, b * k);
  }
  const image = await sharp(px, { raw: { width: leafInfo.width, height: leafInfo.height, channels: 4 } }).webp({ quality: 82, alphaQuality: 95 }).toBuffer();
  const material = leaves.clone().setName(`Leaves_NormalTree_${colour}`)
    .setBaseColorTexture(target.createTexture(`Leaves_NormalTree_${colour}`).setImage(image).setMimeType('image/webp'));
  variants[colour.toLowerCase()] = [];
  for (const name of MODELS.tree) {
    const holder = copyNode(scene.listChildren().find((n) => n.getName() === name), material).setName(`${name}_${colour}`);
    scene.addChild(holder);
    counts[holder.getName()] = counts[name];
    variants[colour.toLowerCase()].push(holder.getName());
  }
}
manifest.roles = { ...MODELS, ...variants };
await io.write(path.join(OUT, 'nature.glb'), target);
const bytes = fs.statSync(path.join(OUT, 'nature.glb')).size;
Object.assign(manifest, { file: 'nature.glb', bytes, triangles: counts });
console.log(`✓ nature.glb: ${Object.keys(counts).length} models, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
