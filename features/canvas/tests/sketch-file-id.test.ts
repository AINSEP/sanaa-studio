import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { fileId } from '../../../packages/canvas-sketch/src/file-id.js';

test('resizing the artboard gives a painted layer a new bitmap id', () => {
  const at = (width: number) => fileId({ documentId: exampleId, layers: [],
    board: { id: exampleId, name: 'Artboard', width, height: 100, layers: [] } }, { layerId: exampleId });
  assert.notEqual(at(100), at(200));
});
