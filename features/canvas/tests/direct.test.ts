import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildPenPath } from '../engine.js';
import { bindCanvas, migrations } from '../index.js';
import { createCanvasRepo } from '../src/adapters/sql/repo.js';
import { canvasTestDeps, createMemoryCanvas } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';
import type { Layer } from '@sanaa/contracts';

type Service = ReturnType<typeof bindCanvas>['service'];
async function fixture(service: Service) {
  const documentId = randomUUID(), artboardId = randomUUID();
  const doc = await service.create({ id: documentId, name: 'Canvas', pageId: randomUUID(), artboardId, mode: 'photo' });
  const target = { documentId, artboardId };
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Test shape', content: { kind: 'shape', shape: 'rectangle', color: '#cc0044' },
    rotation: 0, bounds: { x: 0.1, y: 0.1, width: 0.25, height: 0.25 } };
  return { target, doc, layer };
}

async function directContract(service: Service) {
  const { target, doc, layer } = await fixture(service);
  assert.equal(doc.engine, 'design', 'The new photo document uses its configured default.');
  await service.add({ ...target, revision: 0, layer });
  const another = { ...layer, id: randomUUID(), name: 'Second' };
  await service.add({ ...target, revision: 1, layer: another });
  const first = { id: layer.id, bounds: { x: 0.2, y: 0.2, width: 0.3, height: 0.3 }, rotation: 45 };
  const second = { ...first, id: another.id, rotation: 90 };
  await service.setInteraction({ ...target, selection: [layer.id, another.id], viewport: { x: 0.1, y: 0.2, zoom: 2 } });
  assert.equal((await service.get(target.documentId)).revision, 2, 'Selection and viewport do not consume undo revisions.');
  await service.pose({ ...target, revision: 2, poses: [first, second] });
  await assert.rejects(service.pose({ ...target, revision: 2, poses: [first] }), /revision/, 'Stale gestures are refused.');
  const hit = await service.hit({ ...target, x: 448, y: 252 });
  assert.equal(hit?.id, another.id, 'Hit-test follows the authoritative artboard stack.');
  await service.undo({ documentId: target.documentId, revision: 3 });
  const restored = await service.layers(target);
  assert.deepEqual(restored, [layer, another], 'One undo reverses the whole two-layer transform.');
  assert.equal((await service.getInteraction(target)).viewport.zoom, 2, 'Undo does not reset the current view.');
  await service.engineSet({ documentId: target.documentId, revision: 4, mode: 'sketch' });
  const swapped = await service.get(target.documentId);
  assert.equal(swapped.engine, 'sketch', 'Switching mode selects the Sketch default on this document.');
  assert.deepEqual(await service.layers(target), [layer, another], 'Switching preserves both document layer IDs and geometry.');
  await service.undo({ documentId: target.documentId, revision: 5 });
  assert.equal((await service.get(target.documentId)).mode, 'photo', 'Undo restores the per-document engine and mode.');
}

test('atomic gestures and engine changes obey the same contract on memory and SQL', async () => {
  await directContract(bindCanvas(canvasTestDeps(createMemoryCanvas())).service);
  const db = await testDatabase(migrations);
  try { await directContract(bindCanvas(canvasTestDeps(createCanvasRepo(db.port))).service); }
  finally { db.close(); }
});

test('ink becomes path geometry, erases atomically and can be restored', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target, layer } = await fixture(service);
  const stroke = { id: randomUUID(), bounds: layer.bounds, rotation: 0, points: [[0, 0], [1, 1]] as [number, number][] };
  await service.add({ ...target, revision: 0, layer });
  await service.ink({ ...target, revision: 1, strokes: [stroke], remove: [] });
  const paths = await service.layers(target);
  assert.equal(paths[1]?.content.kind, 'path', 'Ink is drawn as a normal layer in the design editor and PNG export.');
  await assert.rejects(service.ink({ ...target, revision: 2, strokes: [], remove: [layer.id] }), /only removes sketch ink/,
    'An eraser cannot remove backing artwork.');
  await service.ink({ ...target, revision: 2, strokes: [], remove: [stroke.id] });
  assert.deepEqual(await service.layers(target), [layer], 'The image or underlying artwork is unchanged.');
  await service.undo({ documentId: target.documentId, revision: 3 });
  assert.deepEqual(await service.layers(target), paths, 'Undo restores the erased stroke.');
});

test('finishing a pen path through layer.add records one undoable edit', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target, doc } = await fixture(service);
  const board = doc.pages[0]!.artboards[0]!;
  const path = buildPenPath([{ point: { x: 10, y: 20 } }, { point: { x: 50, y: 30 } }], { ...board, closed: false })!;
  const layer = { ...path, id: randomUUID(), parentId: null, rotation: 0, name: 'Pen path' };
  const next = await service.add({ ...target, revision: 0, layer });
  assert.equal(next.revision, 1);
  assert.deepEqual(await service.layers(target), [layer]);
  await service.undo({ documentId: target.documentId, revision: 1 });
  assert.deepEqual(await service.layers(target), []);
});

test('tab views inherit once and focus claims change the active view', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target, layer } = await fixture(service);
  await service.add({ ...target, revision: 0, layer });
  const a = { ...target, view: 'tab-a' }, b = { ...target, view: 'tab-b' };
  const first = await service.setInteraction({ ...a, selection: [layer.id], viewport: { x: 1, y: 2, zoom: 2 } });
  assert.deepEqual(await service.getInteraction(b), first, 'A new tab starts from the active view.');
  const updated = await service.setInteraction({ ...target, sketchTool: 'select' });
  assert.deepEqual(await service.getInteraction(a), updated, 'Creating a background view does not claim the active view.');
  const second = await service.setInteraction({ ...b, selection: [], viewport: { x: 0, y: 0, zoom: 3 }, sketchTool: 'pan' });
  assert.deepEqual(await service.getInteraction(a), updated, 'A background read keeps its own camera, selection and tool.');
  assert.deepEqual(await service.getInteraction(target), updated, 'A background write does not claim the active view.');
  await service.setInteraction(b);
  assert.deepEqual(await service.getInteraction(target), second, 'A background read does not claim the active view.');
  await service.setInteraction(a);
  assert.deepEqual(await service.getInteraction(target), updated, 'A focus write claims an existing view without changing it.');
  const agent = await service.setInteraction({ ...target, selection: [], sketchTool: 'erase' });
  assert.deepEqual(await service.getInteraction(a), agent);
  assert.deepEqual(await service.getInteraction(b), second);
});

test('view storage drops the least recently read or written view', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target } = await fixture(service);
  const viewport = { x: 0, y: 0, zoom: 2 };
  for (let index = 0; index < 16; index++) {
    await service.setInteraction({ ...target, view: 'tab-' + index, viewport: { ...viewport, x: index } });
  }
  await service.getInteraction({ ...target, view: 'tab-0' });
  await service.setInteraction({ ...target, view: 'new-tab', viewport: { ...viewport, x: 20 } });
  await service.setInteraction({ ...target, view: 'new-tab' });
  assert.equal((await service.getInteraction({ ...target, view: 'tab-0' })).viewport.x, 0, 'The reread tab keeps its camera.');
  assert.equal((await service.getInteraction({ ...target, view: 'tab-1' })).viewport.x, 20, 'The evicted tab starts from the active view again.');
});

test('reading a document after artboard deletion clears all views of the deleted board', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target, doc } = await fixture(service);
  const other = { ...target, artboardId: randomUUID() };
  await service.addBoard({ ...target, revision: 0, pageId: doc.pages[0]!.id,
    artboard: { id: other.artboardId, name: 'Other', width: 100, height: 100 } });
  const tab = { ...target, view: 'tab' };
  await service.setInteraction({ ...tab, viewport: { x: 0, y: 0, zoom: 2 } });
  await service.setInteraction({ ...target, view: 'second', sketchTool: 'pan' });
  await service.deleteBoard({ ...target, revision: 1 });
  await service.getInteraction(other);
  await service.undo({ ...target, revision: 2 });
  assert.equal((await service.getInteraction(target)).sketchTool, 'draw', 'The active view was cleared.');
  assert.equal((await service.getInteraction(tab)).viewport.zoom, 1, 'The inactive view was cleared too.');
});

test('a second tab reads shared edits and drops a deleted layer from its selection', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target, layer } = await fixture(service);
  const editingTab = { ...target, view: 'editing' }, watchingTab = { ...target, view: 'watching' };
  await service.add({ ...target, revision: 0, layer });
  await service.setInteraction({ ...editingTab, selection: [layer.id] });
  assert.deepEqual((await service.getInteraction(watchingTab)).selection, [layer.id]);
  const moved = { ...layer.bounds, x: 0.4 };
  await service.pose({ ...target, revision: 1, poses: [{ id: layer.id, bounds: moved, rotation: 0 }] });
  assert.deepEqual((await service.layers(watchingTab))[0]?.bounds, moved);
  await service.deleteLayers({ ...target, revision: 2, ids: [layer.id] });
  assert.deepEqual(await service.layers(watchingTab), []);
  assert.deepEqual((await service.getInteraction(watchingTab)).selection, []);
  await service.undo({ ...target, revision: 3 });
  assert.deepEqual((await service.getInteraction(watchingTab)).selection, [layer.id], 'Undo makes the original selection visible again.');
});

test('claiming a view with a deleted selection preserves the selection for undo', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const { target, layer } = await fixture(service);
  const view = { ...target, view: 'tab-a' };
  await service.add({ ...target, revision: 0, layer });
  await service.setInteraction({ ...view, selection: [layer.id] });
  await service.deleteLayers({ ...target, revision: 1, ids: [layer.id] });
  await service.setInteraction({ ...target, view: 'tab-b', selection: [] });
  assert.deepEqual((await service.setInteraction(view)).selection, []);
  await service.undo({ documentId: target.documentId, revision: 2 });
  assert.deepEqual((await service.getInteraction(target)).selection, [layer.id]);
});
