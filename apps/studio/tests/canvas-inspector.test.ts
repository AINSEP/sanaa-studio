import assert from 'node:assert/strict';
import test from 'node:test';
import { asset, exampleId, layer } from '@sanaa/contracts';
import { selectedImage } from '../src/pages/canvas-slots.js';

const layerId = '22222222-2222-4222-8222-222222222222';
const image = layer.parse({ id: layerId, name: 'Photo', parentId: null, rotation: 0,
  bounds: { x: 0, y: 0, width: 120, height: 80 }, content: { kind: 'image', assetId: exampleId } });
const media = asset.parse({
  id: exampleId, name: 'original.png', mime: 'image/png', blob: 'a'.repeat(64), bytes: 12000,
  folderId: null, trashedAt: null, createdAt: 1, provenance: null, probe: { width: 1600, height: 900 },
});

test('the canvas inspector receives original image dimensions for a single selected image', () => {
  assert.deepEqual(selectedImage({ selection: [layerId], layer: image, images: [media], links: [] }), {
    layerId, assetId: exampleId, width: 1600, height: 900, mime: 'image/png', missing: false,
  });
});

test('a missing image retains its asset identity so the inspector can relink it', () => {
  assert.deepEqual(selectedImage({ selection: [layerId], layer: image, images: [], links: [{ layerId, state: 'missing' }] }), {
    layerId, assetId: exampleId, width: undefined, height: undefined, mime: undefined, missing: true,
  });
});

test('the image inspector does not target another layer or a multi-selection', () => {
  const source = { layer: image, images: [media], links: [] };
  assert.equal(selectedImage({ ...source, selection: [exampleId] }), undefined);
  assert.equal(selectedImage({ ...source, selection: [layerId, exampleId] }), undefined);
  assert.equal(selectedImage({ ...source, selection: [layerId], layer: { ...image, content: { kind: 'group' } } }), undefined);
});
