import test from 'node:test';
import assert from 'node:assert/strict';
import type { Layer } from '@sanaa/contracts';
import { bindCanvas, migrations } from '../index.js';
import { createCanvasRepo } from '../src/adapters/sql/repo.js';
import { canvasTestDeps, createMemoryCanvas, runCanvasContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('canvas memory repository satisfies the document contract', () => runCanvasContract(createMemoryCanvas()));
test('canvas SQL repository satisfies the document contract', async () => {
  const db = await testDatabase(migrations);
  try { await runCanvasContract(createCanvasRepo(db.port)); }
  finally { db.close(); }
});

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' is not ' + expected);

test('resize copy scales and pins layers, keeps the source and undoes in one step', async () => {
  const { service } = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const created = await service.create({ id: crypto.randomUUID(), name: 'Social', pageId: crypto.randomUUID(), artboardId: crypto.randomUUID() });
  const added = await service.addBoard({ documentId: created.id, revision: 0, pageId: created.pages[0]!.id,
    artboard: { id: crypto.randomUUID(), name: 'Wide', width: 1920, height: 1080 } });
  const artboardId = added.pages[0]!.artboards[1]!.id;
  const centred: Layer = { id: crypto.randomUUID(), parentId: null, name: 'Centred', rotation: 0,
    bounds: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 }, content: { kind: 'shape', shape: 'rectangle', color: '#ffffff' } };
  const pinned: Layer = { id: crypto.randomUUID(), parentId: null, name: 'Pinned', rotation: 0,
    bounds: { x: 0.9, y: 0.9, width: 0.1, height: 0.1 }, content: { kind: 'text', text: 'Edge', color: '#ffffff' } };
  const target = { documentId: created.id, artboardId };
  await service.add({ ...target, revision: 1, layer: centred });
  await service.add({ ...target, revision: 2, layer: pinned });
  const before = await service.get(created.id);

  const resized = await service.resizeCopy({ ...target, revision: 3, preset: 'story' });
  const source = resized.pages[0]!.artboards[1]!;
  const copy = resized.pages[0]!.artboards[2]!;
  assert.equal(copy.name, 'Wide · story');
  assert.deepEqual([copy.width, copy.height], [1080, 1920], 'The copy uses the story size.');
  assert.deepEqual(source.layers, before.pages[0]!.artboards[1]!.layers, 'The source artboard is unchanged.');
  const copiedCentred = copy.layers.find(layer => layer.id === centred.id)!;
  near(copiedCentred.bounds.x + copiedCentred.bounds.width / 2, 0.5);
  near(copiedCentred.bounds.y + copiedCentred.bounds.height / 2, 0.5);
  const copiedPinned = copy.layers.find(layer => layer.id === pinned.id)!;
  near(copiedPinned.bounds.x + copiedPinned.bounds.width, 1);
  near(copiedPinned.bounds.y + copiedPinned.bounds.height, 1);
  assert.equal(copiedPinned.content.kind === 'text' && copiedPinned.content.text, 'Edge');

  const undone = await service.undo({ documentId: created.id, revision: 4 });
  assert.equal(undone.pages[0]!.artboards.length, 2, 'One undo removes the copy.');
});
