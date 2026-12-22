import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { exampleId, type CanvasDocument, type Layer, type Records } from '@sanaa/contracts';
import { memoryRecords, recordsContract } from '../../../development/test-support/memory.js';
import type { CanvasDeps, CanvasRepo, VectorGeometry } from '../src/ports.js';
import { emptyHistory, type StoredHistory } from '../src/history.js';
import { bindCanvas } from '../src/bind.js';
/** `replace` is not part of the repository: tests use it to plant a stored document the service would not write. */
export function createMemoryCanvas(): CanvasRepo & Pick<Records<CanvasDocument>, 'replace'> {
  const docs = memoryRecords<CanvasDocument>();
  const history = new Map<string, StoredHistory>();
  let lane = Promise.resolve<unknown>(undefined);
  return { ...docs,
    commit({ next, expected, history: steps }) {
      const nextWrite = lane.then(async () => {
        if ((await docs.get(next.id))?.revision !== expected) return false;
        const replaced = await docs.replace(next);
        history.set(next.id, structuredClone(steps));
        return replaced;
      });
      lane = nextWrite.catch(() => undefined);
      return nextWrite;
    },
    async history(id) { return structuredClone(history.get(id) ?? emptyHistory); },
  };
}
const second = exampleId.slice(0, -1) + '2';
const third = exampleId.slice(0, -1) + '3';
const fourth = exampleId.slice(0, -1) + '4';
const layer: Layer = { id: exampleId, name: 'Heading', parentId: null,
  bounds: { x: 0.1, y: 0.1, width: 0.4, height: 0.2 }, rotation: 0,
  content: { kind: 'text', text: 'Open canvas', color: '#ffffff' } };

export { runEngineContract } from './engine.js';
export { runVectorContract } from './vector.js';

export function canvasTestDeps(documents: CanvasRepo, optional: { vector?: VectorGeometry } = {}): CanvasDeps {
  return { documents, nextId: randomUUID,
    vector: optional.vector ?? { importSvg: () => ({ layers: [], skipped: [] }), combine: () => null },
    engines: { defaults: { design: 'design', photo: 'design', sketch: 'sketch' },
      options: [{ id: 'design', label: 'Design', modes: ['design', 'photo', 'sketch'] }, { id: 'sketch', label: 'Sketch', modes: ['sketch'] }] },
    requireFont: async () => undefined, requireImage: async () => undefined, imageAvailable: async () => true, renderer: {
      previewPng: async () => '',
      async exportPng(input) {
        return { id: input.id, name: input.name, folderId: null, createdAt: 0, mime: 'image/png', bytes: 1, trashedAt: null,
          blob: 'a'.repeat(64), probe: {}, provenance: { operation: 'canvas.export.png', sourceIds: [], params: { revision: input.revision } } };
      },
      async exportSvg(input) {
        return { id: input.id, name: input.name, folderId: null, createdAt: 0, mime: 'image/svg+xml', bytes: 1, trashedAt: null,
          blob: 'b'.repeat(64), probe: {}, provenance: { operation: 'canvas.export.svg', sourceIds: [], params: { revision: input.revision } } };
      },
    },
  };
}

export async function runCanvasContract(documents: CanvasRepo) {
  const replace = (next: CanvasDocument) => documents.commit({ next, expected: next.revision, history: emptyHistory });
  await recordsContract({ ...documents, replace }, { id: exampleId, slug: 'one', name: 'One', pages: [], revision: 0 },
    { id: second, slug: 'two', name: 'Two', pages: [], revision: 0 });
  const { service } = bindCanvas(canvasTestDeps(documents));
  const initial = await service.create({ id: third, name: 'My artboard', pageId: exampleId, artboardId: second });
  const target = { documentId: initial.id, artboardId: second };
  const placed = await service.add({ ...target, revision: 0, layer });
  assert.equal(placed.revision, 1, 'Adding a layer advances the revision.');
  await assert.rejects(service.transform({ ...target, revision: 0, id: layer.id, x: 0.5, y: 0.5, anchor: 'centre' }), /revision/, 'Stale writes cannot silently overwrite a newer edit.');
  await assert.rejects(service.transform({ ...target, revision: 1, id: layer.id, x: 0, y: 0, anchor: 'centre' }), /outside/, 'Moves outside normalized geometry refuse instead of clamping.');
  await service.transform({ ...target, revision: 1, id: layer.id, x: 0.5, y: 0.5, anchor: 'centre' });
  const located = await service.find({ ...target, query: 'open canvas' });
  assert.deepEqual(located[0]?.bounds, { x: 0.3, y: 0.4, width: 0.4, height: 0.2 }, 'The locator returns normalized top-left bounds.');
  const asset = await service.exportPng({ ...target, id: third });
  assert.equal(asset.id, third, 'The render port receives the stable output ID.');
  const vector = await service.exportSvg({ ...target, id: fourth });
  assert.equal(vector.id, fourth, 'The SVG render port receives the stable output ID.');
  assert.equal(vector.mime, 'image/svg+xml', 'SVG export returns a vector library asset.');
  const undone = await service.undo({ documentId: initial.id, revision: 2 });
  assert.equal(undone.revision, 3, 'Undo is a new edit, not a rollback of the version number.');
  assert.deepEqual(undone.pages[0]?.artboards[0]?.layers[0]?.bounds, layer.bounds, 'Undo restores the preceding layer geometry.');
}
