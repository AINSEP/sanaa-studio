import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Layer } from '@sanaa/contracts';
import { renderSvg } from '../engine.js';
import { bindCanvas } from '../index.js';
import { canvasTestDeps, createMemoryCanvas } from '../testing/index.js';

function layer(content: Layer['content'], extra: Partial<Layer> = {}): Layer {
  return { id: randomUUID(), name: 'Layer', rotation: 0, parentId: null, bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.1 }, content, ...extra };
}

async function studio(layers: Layer[]) {
  const bound = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  await bound.service.create({ id: target.documentId, artboardId: target.artboardId, name: 'Style', pageId: randomUUID() });
  await bound.service.batch({ ...target, revision: 0, edits: layers.map(item => ({ kind: 'add' as const, layer: item })) });
  const style = bound.tools.find(tool => tool.id === 'canvas.layer.style')!;
  return { ...bound, target, style };
}

test('canvas.layer.style restyles the existing layer in one undoable edit', async () => {
  const title = layer({ kind: 'text', text: 'Hi', color: '#000000' });
  const back = layer({ kind: 'shape', shape: 'rectangle', color: '#ffffff' });
  const line = layer({ kind: 'path', d: 'M0 0L1 1', viewBox: { x: 0, y: 0, width: 1, height: 1 }, fill: null, stroke: '#000000' });
  const { service, target, style } = await studio([title, back, line]);
  const input = style.input.parse({ ...target, revision: 1, id: title.id, color: '#112233', fontSize: 200, opacity: 0.5 });
  assert.equal(style.risk, 'write');
  await service.style(input as Parameters<typeof service.style>[0]);
  const [restyled, ...rest] = await service.layers(target);
  assert.equal(rest.length, 2, 'No copy is added.');
  assert.deepEqual(restyled, { ...title, opacity: 0.5, content: { ...title.content, color: '#112233', fontSize: 200 } });
  const svg = await renderSvg({ board: (await service.get(target.documentId)).pages[0]!.artboards[0]!, image: async () => '' });
  assert.match(svg, /font-size="200"/, 'fontSize is in artboard pixels and is drawn even when taller than the box.');
  await service.undo({ documentId: target.documentId, revision: 2 });
  assert.deepEqual((await service.layers(target))[0], title, 'One undo restores every property.');
  await service.batch({ ...target, revision: 3, edits: [{ kind: 'style', id: back.id, color: '#1d3557' }, { kind: 'style', id: line.id, color: '#ff0000' }] });
  const [, shape, path] = await service.layers(target);
  assert.equal(shape?.content.kind === 'shape' && shape.content.color, '#1d3557');
  assert.equal(path?.content.kind === 'path' && path.content.stroke, '#ff0000');
  assert.equal(path?.content.kind === 'path' && path.content.fill, null);
  assert.equal((await service.historyList(target)).undo[0]?.command, 'batch');
});

test('canvas.layer.style refuses locked layers, wrong kinds and empty changes', async () => {
  const locked = layer({ kind: 'text', text: 'Hi', color: '#000000' }, { locked: true });
  const back = layer({ kind: 'shape', shape: 'rectangle', color: '#ffffff' });
  const group = layer({ kind: 'group' });
  const { service, target } = await studio([locked, back, group]);
  const edit = { ...target, revision: 1 };
  await assert.rejects(async () => service.style({ ...edit, id: locked.id, color: '#112233' }), /Unlock/);
  await assert.rejects(async () => service.style({ ...edit, id: back.id, fontSize: 20 }), /text layer/);
  await assert.rejects(async () => service.style({ ...edit, id: group.id, color: '#112233' }), /have a color/);
  await assert.rejects(async () => service.style({ ...edit, id: back.id }), /Give color/);
  assert.equal((await service.get(target.documentId)).revision, 1, 'A refused change saves nothing.');
});
