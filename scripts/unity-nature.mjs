// The Sanctuary's nature models (Quaternius, CC0; public/assets/sanctuary-nature) in a form Unity can read
// without help: plain numbers (nature.bytes, described by nature.json; Editor/NatureMaker.cs makes meshes of
// them) and their pictures as PNG (Unity has no WebP). Run after scripts/build-sanctuary-nature.mjs has made
// a new pack:
//   node scripts/unity-nature.mjs
// Writes unity/Anthropomorphic/Assets/Nature/. nature.bytes holds, for each mesh in nature.json's order and
// little-endian: its points (3 float32 each, in the contract's axes), normals (4 int8: x, y, z × 127
// and a spare), picture coordinates (2 float32, v down), then each part's triangle corners (uint16; one spare 0
// at the end when their number is odd).

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, dequantize, prune, simplifyPrimitive, weld, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const OUT = new URL('../unity/Anthropomorphic/Assets/Nature/', import.meta.url);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(fileURLToPath(new URL('../public/assets/sanctuary-nature/nature.glb', import.meta.url)));
const root = document.getRoot();
fs.mkdirSync(OUT, { recursive: true });

for (const texture of root.listTextures()) {
  const image = sharp(texture.getImage());
  const { hasAlpha } = await image.metadata();
  // (Palettes keep the leaves and rocks small and look the same; a normal map's slopes would show the steps.)
  const flat = !/_Normal$/.test(texture.getName());
  await image.png({ compressionLevel: 9, effort: 10, ...(flat ? { palette: true, quality: 92 } : {}) }).toFile(fileURLToPath(new URL(`${texture.getName()}.png`, OUT)));
  console.log(texture.getName(), hasAlpha ? 'cut out' : 'solid');
}
// Which pictures each material wears, for the Unity project's set-up.
const materials = root.listMaterials().map((m) => ({
  name: m.getName(), colour: m.getBaseColorTexture()?.getName() ?? '', normal: m.getNormalTexture()?.getName() ?? '', tint: m.getBaseColorFactor().slice(0, 3),
  cutout: m.getAlphaMode() === 'MASK' ? m.getAlphaCutoff() : 0,
}));
for (const m of root.listMaterials()) m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
await document.transform(dequantize());
for (const node of root.listNodes()) if (node.getMesh()) clearNodeTransform(node);
// The coloured trees share their shapes with the green ones: only the materials differ.
const models = root.listNodes().filter((n) => n.getMesh()).map((n) => ({
  name: n.getParentNode()?.getName() || n.getName(), mesh: n.getMesh().getName(), materials: n.getMesh().listPrimitives().map((p) => p.getMaterial().getName()),
}));
// Two simpler shapes of everything big or common, for when it is further away (<name>_far1, _far2): wood and
// rock lose triangles where it shows least; leaves (loose cards) lose whole cards, and the rest grow to fill in.
await MeshoptSimplifier.ready;
const LEAFY = /^(Leaves_NormalTree|Leaves_TwistedTree|Flowers)/; // (a pine's branches and a fern's fronds are few and big: those are simplified)
const FAR = [{ solid: 0.45, error: 0.01, cards: 0.45 }, { solid: 0.12, error: 0.04, cards: 0.16 }];
const byMesh = new Map(root.listNodes().filter((n) => n.getMesh()).reverse().map((n) => [n.getMesh().getName(), n])); // (the green tree, not its coloured copies)
const triangles = (mesh) => mesh.listPrimitives().reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
for (const model of models.filter((m) => !/_(Autumn|Lilac)$/.test(m.name) && !/^(Grass|Clover|Flower|Pebble)/.test(m.name))) {
  const mesh = byMesh.get(model.mesh).getMesh();
  FAR.forEach(({ solid, error, cards }, i) => {
    const far = document.createMesh(`${model.name}_far${i + 1}`);
    for (const p of mesh.listPrimitives()) {
      const copy = p.clone();
      for (const semantic of copy.listSemantics()) copy.setAttribute(semantic, p.getAttribute(semantic).clone());
      copy.setIndices(p.getIndices().clone());
      if (LEAFY.test(p.getMaterial().getName())) thinOut(copy, cards);
      else { weldPrimitive(copy); simplifyPrimitive(copy, { simplifier: MeshoptSimplifier, ratio: solid, error, lockBorder: false }); }
      if (copy.getIndices().getCount()) far.addPrimitive(copy);
    }
    root.listScenes()[0].addChild(document.createNode(far.getName()).setMesh(far));
    console.log(far.getName(), triangles(mesh), '->', triangles(far));
  });
}

/** Keep `share` of a primitive's loose pieces, spread evenly, each bigger so the crown stays as full. */
function thinOut(primitive, share) {
  const position = primitive.getAttribute('POSITION');
  const index = primitive.getIndices().getArray();
  const count = position.getCount();
  const parent = Array.from({ length: count }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const at = new Map(); // (points in the same place belong together)
  for (let i = 0; i < count; i++) {
    const key = position.getElement(i, []).map((v) => Math.round(v * 1e4)).join();
    if (at.has(key)) parent[find(i)] = find(at.get(key)); else at.set(key, i);
  }
  for (let t = 0; t < index.length; t += 3) { parent[find(index[t + 1])] = find(index[t]); parent[find(index[t + 2])] = find(index[t]); }
  const pieces = new Map(); // piece → its points
  for (let i = 0; i < count; i++) { const p = find(i); if (!pieces.has(p)) pieces.set(p, []); pieces.get(p).push(i); }
  const kept = new Set();
  let owed = 0;
  for (const [piece, points] of pieces) {
    owed += share;
    if (owed < 1 && pieces.size > 3) continue;
    owed = Math.max(0, owed - 1);
    kept.add(piece);
    const middle = [0, 1, 2].map((c) => points.reduce((n, i) => n + position.getElement(i, [])[c], 0) / points.length);
    const grow = pieces.size > 3 ? Math.sqrt(1 / share) * 0.92 : 1;
    for (const i of points) position.setElement(i, position.getElement(i, []).map((v, c) => middle[c] + (v - middle[c]) * grow));
  }
  primitive.getIndices().setArray(index.filter((_, k) => kept.has(find(index[k - (k % 3)]))));
  weldPrimitive(primitive); // (drops the points no longer used)
}

await document.transform(weld(), prune({ keepAttributes: true }));

// Every shape once (coloured trees share theirs), then the far ones. A part a far shape has lost stays, empty.
const partsOf = new Map(models.map((m) => [m.name, m.materials]));
const chunks = [];
const meshes = [];
for (const mesh of root.listNodes().map((n) => n.getMesh()).filter(Boolean)) {
  const name = mesh.getName();
  if (meshes.some((m) => m.name === name)) continue;
  const far = /^(.*)_far\d$/.exec(name);
  const own = mesh.listPrimitives();
  const parts = far ? partsOf.get(far[1]).map((material) => own.find((p) => p.getMaterial().getName() === material) ?? null) : own;
  const points = [];
  const normals = [];
  const uvs = [];
  const corners = parts.map((part) => {
    if (!part) return [];
    const first = points.length / 3;
    const count = part.getAttribute('POSITION').getCount();
    for (let v = 0; v < count; v++) {
      points.push(...part.getAttribute('POSITION').getElement(v, []));
      normals.push(...part.getAttribute('NORMAL').getElement(v, []).map((n) => Math.round(n * 127)), 0);
      uvs.push(...part.getAttribute('TEXCOORD_0').getElement(v, []));
    }
    return Array.from(part.getIndices().getArray(), (k) => k + first);
  });
  if (points.length / 3 > 65535) throw new Error(`${name} has too many points for uint16 corners`);
  chunks.push(Buffer.from(new Float32Array(points).buffer), Buffer.from(new Int8Array(normals).buffer), Buffer.from(new Float32Array(uvs).buffer));
  const all = corners.flat();
  chunks.push(Buffer.from(new Uint16Array(all.length % 2 ? [...all, 0] : all).buffer));
  meshes.push({ name, points: points.length / 3, corners: corners.map((list) => list.length) });
}
for (const model of models) {
  // (A coloured tree's far shapes are the green one's.)
  const base = model.name.replace(/_(Autumn|Lilac)$/, '');
  model.shapes = [model.mesh, `${base}_far1`, `${base}_far2`].filter((name) => meshes.some((m) => m.name === name));
  delete model.mesh;
}
fs.writeFileSync(new URL('nature.bytes', OUT), Buffer.concat(chunks));
fs.writeFileSync(new URL('nature.json', OUT), `${JSON.stringify({ models, meshes, materials }, null, 1)}\n`);
