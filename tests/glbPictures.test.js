import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { pngModel, pngPicture, withPngPictures } from '../server/glbPictures.js';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** A triangle with a picture of `channels` colours (4: half see-through) in `format`. */
async function model(format, channels = 4) {
  const [width, height] = [5, 3];
  const pixels = Buffer.from(Array.from({ length: width * height * channels }, (_, i) => (i % channels === 3 ? 128 : (i * 37) % 256)));
  const image = await sharp(pixels, { raw: { width, height, channels } })[format]({ lossless: true, exact: true }).toBuffer();
  const doc = new Document();
  if (format === 'webp') doc.createExtension(EXTTextureWebP).setRequired(true);
  const buffer = doc.createBuffer();
  const position = doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])).setBuffer(buffer);
  const material = doc.createMaterial('m').setBaseColorTexture(doc.createTexture('t').setImage(image).setMimeType(`image/${format}`));
  const mesh = doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', position).setMaterial(material));
  doc.createScene().addChild(doc.createNode('n').setMesh(mesh));
  return { glb: Buffer.from(await io.writeBinary(doc)), pixels };
}

test('WebP pictures in a model become PNG with the same pixels', async () => {
  for (const channels of [3, 4]) {
    const { glb, pixels } = await model('webp', channels);
    const out = await withPngPictures(glb);
    assert.equal(out.readUInt32LE(8), out.length);
    const doc = await io.readBinary(out);
    assert.deepEqual(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName), []);
    const [texture] = doc.getRoot().listTextures();
    assert.equal(texture.getMimeType(), 'image/png');
    assert.equal(doc.getRoot().listMaterials()[0].getBaseColorTexture(), texture);
    const { data, info } = await sharp(texture.getImage()).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [5, 3, channels]);
    assert.ok(data.equals(pixels));
    assert.deepEqual([...doc.getRoot().listAccessors()[0].getArray()], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
  }
});

test('a model without WebP pictures is used as it is; a broken one is an error', async () => {
  assert.equal(await withPngPictures((await model('png')).glb), null);
  await assert.rejects(withPngPictures(Buffer.from('not a model at all, sorry')), /binary glTF/);
});

test('the converted model is kept beside the original, and made again when that changes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-'));
  const file = path.join(dir, '25.glb');
  fs.writeFileSync(file, (await model('webp')).glb);
  const [copy, same] = await Promise.all([pngModel(file), pngModel(file)]);
  assert.equal(copy, path.join(dir, 'png', '25.glb'));
  assert.equal(same, copy);
  const made = fs.statSync(copy).mtimeMs;
  assert.equal(await pngModel(file), copy);
  assert.equal(fs.statSync(copy).mtimeMs, made, 'not converted twice');
  fs.writeFileSync(file, (await model('png')).glb);
  fs.utimesSync(file, new Date(made + 5000), new Date(made + 5000));
  assert.equal(await pngModel(file), file, 'the new one has no WebP');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a card picture: WebP becomes PNG, others are used as they are', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'picture-'));
  const red = sharp({ create: { width: 6, height: 8, channels: 3, background: '#c02020' } });
  for (const format of ['webp', 'jpeg']) await red.clone()[format]().toFile(path.join(folder, format));
  const made = await sharp(await pngPicture(path.join(folder, 'webp'))).metadata();
  assert.deepEqual([made.format, made.width, made.height], ['png', 6, 8]);
  assert.equal(await pngPicture(path.join(folder, 'jpeg')), null);
  fs.rmSync(folder, { recursive: true });
});
