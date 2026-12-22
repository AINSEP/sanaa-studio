import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Artboard, Layer, LayerResize } from '@sanaa/contracts';
import { bindCanvas } from '../index.js';
import { renderSvg } from '../src/svg.js';
import { canvasTestDeps, createMemoryCanvas } from '../testing/index.js';

const shape: Layer['content'] = { kind: 'shape', shape: 'rectangle', color: '#ffffff' };
const bounds = { x: 0.1, y: 0.2, width: 0.2, height: 0.2 };

function layer(content: Layer['content'] = shape): Layer {
  return { id: randomUUID(), parentId: null, name: 'Artwork', bounds, rotation: 0, content };
}

async function setup({ width = 200 } = {}) {
  const canvas = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  await canvas.service.create({ ...target, id: target.documentId, pageId: randomUUID(), name: 'Poster', width, height: 100 });
  return { ...canvas, target };
}

const custom = { preset: 'custom', width: 100, height: 200 } as const;

function expectPixels(board: Artboard, index: number, expected: readonly number[]) {
  const { x, y, width, height } = board.layers[index]!.bounds;
  const actual = [x * board.width, y * board.height, width * board.width, height * board.height];
  actual.forEach((value, axis) => assert.ok(Math.abs(value - expected[axis]!) < 1e-9, actual + ' differs from ' + expected));
}

const cases: { name: string; resize: LayerResize; box: number[] }[] = [
  { name: 'fit with left and top gaps', resize: { scale: 'fit', pin: ['left', 'top'] }, box: [10, 10, 20, 10] },
  { name: 'fill with right and bottom gaps', resize: { scale: 'fill', pin: ['right', 'bottom'] }, box: [-50, 130, 80, 40] },
  { name: 'none with center pins', resize: { scale: 'none', pin: ['centerX', 'centerY'] }, box: [30, 90, 40, 20] },
  { name: 'stretch with no pins', resize: { scale: 'stretch', pin: [] }, box: [10, 40, 20, 40] },
  { name: 'opposite pins override fit on both axes', resize: { scale: 'fit', pin: ['left', 'right', 'top', 'bottom'] }, box: [10, 10, 20, 160] },
];

for (const { name, resize, box } of cases) {
  test('resize copy uses ' + name, async () => {
    const { service, target } = await setup();
    await service.add({ ...target, revision: 0, layer: { ...layer(), resize } });
    const result = await service.resizeCopy({ ...target, ...custom, revision: 1 });
    const copy = result.pages[0]!.artboards[1]!;
    expectPixels(copy, 0, box);
    assert.deepEqual(copy.layers[0]!.resize, resize);
  });
}

test('none preserves pixel size even when the destination is smaller than the layer', async () => {
  const { service, target } = await setup();
  await service.add({ ...target, revision: 0, layer: { ...layer(), resize: { scale: 'none', pin: ['left', 'top'] } } });
  const result = await service.resizeCopy({ ...target, revision: 1, preset: 'custom', width: 16, height: 16 });
  expectPixels(result.pages[0]!.artboards[1]!, 0, [1.6, 1.6, 40, 20]);
});

test('resize copy covers the destination with full-bleed image and shape layers by default', async () => {
  const { service, target } = await setup();
  const bleed = { x: 0, y: 0.01, width: 1, height: 0.99 };
  const image = { ...layer({ kind: 'image', assetId: randomUUID() }), bounds: bleed };
  const background = { ...layer(), bounds: { x: 0, y: 0, width: 1, height: 1 } };
  const inset = { ...layer(), bounds: { x: 0, y: 0.02, width: 1, height: 0.98 } };
  const explicit = { ...background, id: randomUUID() };
  await service.add({ ...target, revision: 0, layer: image });
  await service.add({ ...target, revision: 1, layer: background });
  await service.add({ ...target, revision: 2, layer: inset });
  await service.add({ ...target, revision: 3, layer: { ...explicit, resize: { scale: 'fit', pin: [] } } });
  const result = await service.resizeCopy({ ...target, ...custom, revision: 4 });
  const copy = result.pages[0]!.artboards[1]!;
  expectPixels(copy, 0, [(100 - 200 * 200 / 99) / 2, 0, 200 * 200 / 99, 200]);
  expectPixels(copy, 1, [-150, 0, 400, 200]);
  expectPixels(copy, 2, [0, 151, 100, 49]);
  expectPixels(copy, 3, [0, 75, 100, 50]);
});

test('resize rules are editable and a stretched text copy scales type uniformly in one undo step', async () => {
  const { service, tools, derived, target } = await setup();
  const text = layer({ kind: 'text', text: 'Title', color: '#ffffff' });
  await service.add({ ...target, revision: 0, layer: text });
  const toolId = 'canvas.layer.resize_rules.set';
  const tool = tools.find(entry => entry.id === toolId)!;
  assert.equal(derived[toolId], 'write');
  const resize = { scale: 'stretch', pin: ['top', 'bottom'] };
  const execute = (revision: number, rules: object | null) =>
    tool.execute({ ...target, id: text.id, revision, resize: rules }, { caller: 'agent' });
  await execute(1, resize);
  const before = await service.get(target.documentId);
  assert.deepEqual(before.pages[0]!.artboards[0]!.layers[0]!.resize, resize);
  const result = await service.resizeCopy({ ...target, ...custom, revision: 2 });
  const copy = result.pages[0]!.artboards[1]!;
  expectPixels(copy, 0, [10, 10, 20, 160]);
  assert.match(await renderSvg({ board: copy, image: async () => '' }), /font-size="8"/);
  assert.deepEqual((await service.historyList(target)).undo[0], { command: 'artboard.resize_copy', revision: 3 });
  assert.deepEqual(await service.undo({ ...target, revision: 3 }), { ...before, revision: 4 });
  await execute(4, null);
  assert.equal((await service.layers(target))[0]!.resize, undefined);
});

test('resize copy preserves grouped and nested spacing across aspect changes and undo removes only the copy', async () => {
  const { service, target } = await setup({ width: 100 });
  const outer = { ...layer({ kind: 'group' }), bounds: { x: 0, y: 0, width: 0.1, height: 0.3 } };
  const inner = { ...layer({ kind: 'group' }), parentId: outer.id, bounds: { x: 0, y: 0.1, width: 0.1, height: 0.2 } };
  const top = { ...layer(), parentId: outer.id, bounds: { x: 0, y: 0, width: 0.1, height: 0.1 } };
  const middle = { ...layer(), parentId: inner.id, bounds: { ...top.bounds, y: 0.1 } };
  const bottom = { ...layer(), parentId: inner.id, bounds: { ...top.bounds, y: 0.2 } };
  const pinned = { ...layer(), parentId: inner.id, bounds: { ...top.bounds, y: 0.2 }, resize: { scale: 'fit', pin: ['bottom'] } satisfies LayerResize };
  const artwork = [outer, top, inner, middle, bottom, pinned];
  for (const [revision, item] of artwork.entries()) await service.add({ ...target, revision, layer: item });

  const before = await service.get(target.documentId);
  const revision = artwork.length;
  const result = await service.resizeCopy({ ...target, ...custom, revision });
  const [source, copy] = result.pages[0]!.artboards;
  assert.deepEqual(source, before.pages[0]!.artboards[0]);
  assert.deepEqual(copy!.layers.map(item => item.parentId), artwork.map(item => item.parentId));
  expectPixels(copy!, 0, [0, 0, 10, 30]);
  expectPixels(copy!, 1, [0, 0, 10, 10]);
  expectPixels(copy!, 2, [0, 10, 10, 20]);
  expectPixels(copy!, 3, [0, 10, 10, 10]);
  expectPixels(copy!, 4, [0, 20, 10, 10]);
  expectPixels(copy!, 5, [0, 120, 10, 10]);
  assert.deepEqual(await service.undo({ ...target, revision: revision + 1 }), { ...before, revision: revision + 2 });
});

test('resize copy retains distinct preset suffixes without splitting a long emoji name', async () => {
  const { service, target } = await setup();
  const pageId = (await service.get(target.documentId)).pages[0]!.id;
  const emoji = '👩‍🎨';
  const artboard = { id: randomUUID(), name: emoji.repeat(32), width: 100, height: 100 };
  assert.equal(artboard.name.length, 160);
  await service.addBoard({ documentId: target.documentId, pageId, revision: 0, artboard });
  const source = { ...target, artboardId: artboard.id };
  await service.resizeCopy({ ...source, preset: 'instagram-square', revision: 1 });
  const result = await service.resizeCopy({ ...source, preset: 'story', revision: 2 });
  assert.deepEqual(result.pages[0]!.artboards.slice(1).map(board => board.name), [
    artboard.name, emoji.repeat(28) + ' · instagram-square', emoji.repeat(30) + ' · story',
  ]);
});
