import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Refusal, type Layer } from '@sanaa/contracts';
import { bindCanvas } from '../index.js';
import { canvasTestDeps, createMemoryCanvas } from '../testing/index.js';

function shape(x = 0.1, extra: Partial<Layer> = {}): Layer {
  return { id: randomUUID(), name: 'Shape', rotation: 0, parentId: null,
    bounds: { x, y: 0.1, width: 0.1, height: 0.15 }, content: { kind: 'shape', shape: 'rectangle', color: '#aabbcc' }, ...extra };
}

async function editor(layers: Layer[]) {
  const { service } = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  await service.create({ id: target.documentId, artboardId: target.artboardId, name: 'Basics', pageId: randomUUID() });
  await service.batch({ ...target, revision: 0, edits: layers.map(layer => ({ kind: 'add', layer })) });
  return { service, target };
}

test('marquee, select all and hit-test respect inherited flags', async () => {
  const group = shape(0.1, { content: { kind: 'group' }, hidden: true });
  const child = shape(0.15, { parentId: group.id });
  const visible = shape(0.6);
  const locked = shape(0.7, { locked: true });
  // Initial batch builds the group before locking it, so all layers can be created.
  const { service, target } = await editor([group, child, visible, locked]);
  assert.equal(await service.hit({ ...target, x: 210, y: 80 }), null, 'Hidden group descendants are not hit.');
  const result = await service.marquee({ ...target, box: { x: 0, y: 0, width: 1280, height: 720 }, additive: false });
  assert.deepEqual(result.selection, [visible.id], 'Marquee skips hidden and locked layers.');
  await service.flags({ ...target, revision: 1, id: group.id, hidden: false, locked: true });
  assert.deepEqual((await service.selectAll(target)).selection, [visible.id], 'Selection skips inherited locks.');
  await assert.rejects(service.deleteLayers({ ...target, revision: 2, ids: [child.id] }), /Unlock/, 'Tools obey the same group lock.');
});

test('clipboard preserves hierarchy and asset references with fresh stable layer IDs', async () => {
  const group = shape(0.1, { content: { kind: 'group' } });
  const assetId = randomUUID();
  const image = shape(0.2, { parentId: group.id, content: { kind: 'image', assetId } });
  const { service, target } = await editor([group, image]);
  await service.copy({ ...target, ids: [group.id] });
  await service.paste({ ...target, revision: 1 });
  const [, , pasted, inside] = await service.layers(target);
  assert.ok(pasted && pasted.id !== group.id, 'Paste creates a distinct group.');
  assert.equal(inside?.parentId, pasted.id, 'The copied child refers to the new group.');
  assert.deepEqual(inside?.content, { kind: 'image', assetId }, 'Copy does not duplicate asset bytes.');
  await service.duplicate({ ...target, revision: 2, ids: [image.id] });
  assert.equal((await service.layers(target)).at(-1)?.parentId, null, 'A standalone copy detaches from uncopied parents.');
  await service.undo({ ...target, revision: 3 });
  assert.equal((await service.layers(target)).length, 4, 'Duplicate is one undo step.');
});

test('arrange, order and keyboard nudge share normalized layer geometry', async () => {
  const layers = [shape(0.1), shape(0.2), shape(0.7)];
  const ids = layers.map(layer => layer.id);
  const { service, target } = await editor(layers);
  await service.arrange({ ...target, revision: 1, ids, mode: 'distribute-horizontal' });
  assert.ok(Math.abs((await service.layers(target))[1]!.bounds.x - 0.4) < 1e-8, 'Distribution evens the gaps.');
  await service.arrange({ ...target, revision: 2, ids, mode: 'center' });
  await service.nudge({ ...target, revision: 3, ids, dx: 10, dy: 0 });
  await service.order({ ...target, revision: 4, id: ids[0]!, index: 2 });
  const actual = await service.layers(target);
  assert.deepEqual(actual.map(item => item.id), [ids[1], ids[2], ids[0]], 'The requested layer becomes topmost.');
  assert.ok(actual.every(item => Math.abs(item.bounds.x - (0.4 + 10 / 1280)) < 1e-8), 'Aligned layers move 10 artboard pixels together.');
});

test('moving a group refuses a position that would push a child off the artboard', async () => {
  const group = shape(0.1, { content: { kind: 'group' } });
  const child = shape(0.8, { parentId: group.id });
  const { service, target } = await editor([group, child]);
  const move = { ...target, revision: 1, id: group.id, y: 0.1, anchor: 'top-left' as const };
  await assert.rejects(service.transform({ ...move, x: 0.5 }), /outside the artboard/);
  await service.transform({ ...move, x: 0.2 });
});

test('a brand colour applies to shapes without loading the brand font', async () => {
  const requireFont = async () => { throw new Refusal('not_found', 'That font is missing.'); };
  const { service } = bindCanvas({ ...canvasTestDeps(createMemoryCanvas()), requireFont });
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  await service.create({ id: target.documentId, artboardId: target.artboardId, name: 'Brand', pageId: randomUUID() });
  const layer = shape();
  await service.batch({ ...target, revision: 0, edits: [{ kind: 'add', layer }] });
  const styled = await service.applyStyle({ ...target, revision: 1, layerIds: [layer.id], color: '#112233', fontId: randomUUID() });
  assert.equal(styled.revision, 2);
});

test('a layer can be rotated without giving a position', async () => {
  const layer = shape();
  const { service, target } = await editor([layer]);
  const turned = await service.transform({ ...target, revision: 1, id: layer.id, anchor: 'top-left', rotation: 30 });
  assert.deepEqual(turned.pages[0]?.artboards[0]?.layers[0]?.bounds, layer.bounds);
  await assert.rejects(service.transform({ ...target, revision: 2, id: layer.id, anchor: 'top-left', x: 0.2 }), /both x and y/);
});

test('the view of a deleted artboard is dropped', async () => {
  const layer = shape();
  const { service, target } = await editor([layer]);
  const { pages } = await service.get(target.documentId);
  const other = { documentId: target.documentId, artboardId: randomUUID() };
  await service.addBoard({ documentId: target.documentId, revision: 1, pageId: pages[0]!.id,
    artboard: { id: other.artboardId, name: 'Second', width: 800, height: 600 } });
  await service.setInteraction({ ...other, viewport: { x: 5, y: 6, zoom: 2 } });
  await service.deleteBoard({ ...other, revision: 2 });
  await service.getInteraction(target);
  await service.undo({ documentId: target.documentId, revision: 3 });
  assert.deepEqual((await service.getInteraction(other)).viewport, { x: 0, y: 0, zoom: 1 });
});
