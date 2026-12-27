import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Layer } from '@sanaa/contracts';
import { openDatabase } from '../src/adapters/sql/database.js';
import { bindCanvas, migrations } from '@sanaa/canvas';
import { createCanvasRepo } from '@sanaa/canvas/sql';
import { canvasTestDeps, createMemoryCanvas } from '@sanaa/canvas/testing';

function text(): Layer {
  return { id: randomUUID(), parentId: null, name: 'Headline', rotation: 0,
    content: { kind: 'text', text: 'Initial', color: '#402060' },
    bounds: { x: 0.15, y: 0.15, width: 0.2, height: 0.1 } };
}

type Service = ReturnType<typeof bindCanvas>['service'];
async function fixture(service: Service) {
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  await service.create({ ...target, id: target.documentId, name: 'Canvas', pageId: randomUUID() });
  return target;
}

test('typed batches are atomic and multiple undo and redo steps are directional', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const target = await fixture(service);
  const layer = text();
  await service.add({ ...target, revision: 0, layer });
  await assert.rejects(service.batch({ ...target, revision: 1, edits: [
    { kind: 'text', id: layer.id, text: 'No commit' }, { kind: 'delete', ids: [randomUUID()] },
  ] }), /not found/, 'The second operation fails the whole batch.');
  assert.deepEqual(await service.layers(target), [layer], 'A failed batch publishes no partial layer change.');
  await service.batch({ ...target, revision: 1, edits: [
    { kind: 'text', id: layer.id, text: 'Edited' }, { kind: 'flags', id: layer.id, locked: true },
  ] });
  assert.deepEqual((await service.historyList(target)).undo.map(row => row.command), ['batch', 'layer.add'], 'The batch adds one typed history entry.');
  await service.undo({ ...target, revision: 2 });
  assert.deepEqual(await service.layers(target), [layer], 'Both batch edits are undone together.');
  await service.undo({ ...target, revision: 3 });
  assert.deepEqual(await service.layers(target), [], 'The second undo does not toggle the first.');
  assert.equal((await service.redo({ ...target, revision: 4 })).revision, 5, 'Redo advances the monotonic revision.');
  await service.redo({ ...target, revision: 5 });
  assert.equal((await service.layers(target))[0]?.locked, true, 'Redo reapplies the entire batch.');
  await service.undo({ ...target, revision: 6 });
  await service.text({ ...target, revision: 7, id: layer.id, text: 'New branch' });
  assert.deepEqual((await service.historyList(target)).redo, [], 'Branching drops the obsolete redo path.');
  await service.text({ ...target, revision: 8, id: layer.id, text: 'New branch' });
  assert.equal((await service.get(target.documentId)).revision, 8, 'An unchanged edit does not consume history.');
});

test('history retains the most recent 100 commands per document', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const a = await fixture(service);
  const b = await fixture(service);
  const layer = text();
  await service.add({ ...a, revision: 0, layer });
  for (let revision = 1; revision <= 502; revision++) await service.text({ ...a, revision, id: layer.id, text: String(revision) });
  const { limit, undo } = await service.historyList(a);
  assert.equal(limit, 100);
  assert.equal(undo.length, limit, 'At capacity, oldest edits are evicted.');
  assert.equal(undo[0]?.revision, 503, 'The latest edit is kept.');
  assert.equal((await service.historyList(b)).undo.length, 0, 'The history is isolated by document.');
});

test('competing writes at the same revision have one winner', async () => {
  const service = bindCanvas(canvasTestDeps(createMemoryCanvas())).service;
  const target = await fixture(service);
  const results = await Promise.allSettled([text(), text()].map(layer => service.add({ ...target, revision: 0, layer })));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1, 'Only one document and history update can win.');
  assert.equal((await service.historyList(target)).undo.length, 1, 'Losing writes do not change the cursor.');
});

test('SIGKILL during a SQLite write recovers artboard, revision and redo history', async () => {
  const temp = await mkdtemp(join('.cache', 'canvas-crash-'));
  const path = join(temp, 'studio.sqlite');
  try {
    const target = await seedDisk(path);
    await interrupt(path, target.documentId);
    const recovered = await openDatabase({ path, migrations });
    try {
      const service = bindCanvas(canvasTestDeps(createCanvasRepo(recovered.port))).service;
      assert.equal((await service.get(target.documentId)).name, 'Canvas', 'Uncommitted payload does not appear after restart.');
      assert.equal((await service.get(target.documentId)).revision, 3, 'The last acknowledged revision survives.');
      assert.equal((await service.historyList(target)).redo[0]?.command, 'layer.text', 'Uncommitted history does not replace redo.');
      await service.redo({ ...target, revision: 3 });
      const [first] = await service.layers(target);
      assert.deepEqual(first?.content, { kind: 'text', text: 'Redo me', color: '#402060' }, 'Redo still restores the saved content.');
    } finally { recovered.close(); }
  } finally { await rm(temp, { recursive: true, force: true }); }
});

async function seedDisk(path: string) {
  const db = await openDatabase({ path, migrations });
  try {
    const service = bindCanvas(canvasTestDeps(createCanvasRepo(db.port))).service;
    const target = await fixture(service);
    const layers = Array.from({ length: 45 }, text);
    await service.batch({ ...target, revision: 0, edits: layers.map(layer => ({ kind: 'add', layer })) });
    await service.text({ ...target, revision: 1, id: layers[0]!.id, text: 'Redo me' });
    await service.undo({ ...target, revision: 2 });
    return target;
  } finally { db.close(); }
}

async function interrupt(path: string, id: string) {
  const script = fileURLToPath(new URL('./fixtures/canvas-interrupt-write.ts', import.meta.url));
  const child = fork(script, [path, id], { execArgv: ['--conditions=@sanaa/source', '--import', 'tsx'] });
  const exited = once(child, 'exit');
  try {
    const [message] = await once(child, 'message', { signal: AbortSignal.timeout(10_000) });
    assert.equal(message, 'uncommitted-write', 'The child completed the UPDATE inside the open transaction.');
    assert.ok((await stat(path + '-journal')).size > 0, 'SQLite has started a real rollback journal.');
    assert.equal(child.kill('SIGKILL'), true, 'The writer is forcibly killed, without cleanup.');
    assert.deepEqual(await exited, [null, 'SIGKILL'], 'The writer did not run a graceful shutdown.');
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
  }
}

test('the memory repository records history only after the document was replaced', async () => {
  const repo = createMemoryCanvas();
  const stored = { id: randomUUID(), slug: 'canvas', name: 'Canvas', pages: [], revision: 0 };
  await repo.insert(stored);
  const before = await repo.history(stored.id);
  const uncloneable = { ...stored, revision: 1, name: (() => 'not data') as unknown as string };
  await assert.rejects(repo.commit({ next: uncloneable, expected: 0, history: { ...before, past: [{}] as never } }));
  assert.deepEqual(await repo.history(stored.id), before);
});
