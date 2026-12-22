import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { bindCanvas } from '@sanaa/canvas';
import { canvasTestDeps, createMemoryCanvas } from '@sanaa/canvas/testing';
import type { Layer } from '@sanaa/contracts';
import { createPaperGeometry } from '@sanaa/vector-paper';

type Service = ReturnType<typeof bindCanvas>['service'];
async function fixture(service: Service) {
  const documentId = randomUUID(), artboardId = randomUUID();
  const doc = await service.create({ id: documentId, name: 'Canvas', pageId: randomUUID(), artboardId, mode: 'photo' });
  const target = { documentId, artboardId };
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Test shape', content: { kind: 'shape', shape: 'rectangle', color: '#cc0044' },
    rotation: 0, bounds: { x: 0.1, y: 0.1, width: 0.25, height: 0.25 } };
  return { target, doc, layer };
}

test('SVG imports and ordered booleans produce ordinary undoable layers', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas(), { vector: createPaperGeometry() })).service;
  const { target } = await fixture(service);
  await service.importSvg({ ...target, revision: 0, name: 'Fixture', svg: '<svg viewBox="0 0 20 20"><rect width="10" height="10"/><rect x="5" width="10" height="10"/></svg>' });
  const paths = await service.layers(target);
  assert.equal(paths.length, 2, 'Each SVG shape becomes a layer.');
  assert.ok(paths.every(layer => layer.content.kind === 'path'), 'The adapter does not store XML or vendor state.');
  const resultId = randomUUID();
  await service.boolean({ ...target, revision: 1, left: paths[0]!.id, right: paths[1]!.id, id: resultId }, { operation: 'subtract' });
  assert.deepEqual((await service.layers(target)).map(layer => layer.id), [resultId], 'The boolean consumes the chosen operands and returns a stable ID.');
  await service.undo({ documentId: target.documentId, revision: 2 });
  assert.deepEqual(await service.layers(target), paths, 'Undo restores both source paths.');
});

test('SVG tool receipts include skipped elements and committed group membership', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas(), { vector: createPaperGeometry() })).service;
  const { target } = await fixture(service);
  const result = await service.importSvg({ ...target, revision: 0, name: 'Logo',
    svg: '<svg viewBox="0 0 20 20" onload="alert(1)"><g><rect width="10" height="10"/></g><script/></svg>' });
  assert.deepEqual(result.skipped, ['svg@onload', 'script']);
  assert.equal(result.document.revision, 1);
  const [group, child] = await service.layers(target);
  assert.equal(group?.content.kind, 'group');
  assert.equal(child?.parentId, group!.id);
  await service.undo({ documentId: target.documentId, revision: 1 });
  assert.deepEqual(await service.layers(target), []);
});
