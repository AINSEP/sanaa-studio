import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { CanvasDocument, Layer } from '@sanaa/contracts';
import { testDatabase } from '../../../development/test-support/sql.js';
import { bindCanvas, migrations } from '../index.js';
import { decodeHistory } from '../src/adapters/sql/history-codec.js';
import { createCanvasRepo } from '../src/adapters/sql/repo.js';
import { createMutator } from '../src/edit.js';
import { canvasTestDeps } from '../testing/index.js';

type IndexedDocument = { pages: { artboards: { layers: number[] }[] }[] };
type Journal = {
  v: number;
  parts: Layer[];
  past: { before: IndexedDocument; after: IndexedDocument }[];
  future: { before: IndexedDocument; after: IndexedDocument }[];
};

async function fixture(t: TestContext, layers: Layer[]) {
  const db = await testDatabase(migrations);
  t.after(() => db.close());
  const repo = createCanvasRepo(db.port);
  const deps = canvasTestDeps(repo);
  const { service } = bindCanvas(deps);
  const documentId = randomUUID();
  const mutate = createMutator(deps, service.get);
  const initial: CanvasDocument = { id: documentId, slug: 'drawing', name: 'Drawing', revision: 0, pages: [{
    id: randomUUID(), name: 'Page', artboards: [{ id: randomUUID(), name: 'Board', width: 100, height: 100, layers }],
  }] };
  assert.ok(await repo.insert(initial));
  async function read() {
    const { rows } = await db.port.query({ text: 'SELECT history, previous FROM canvas_documents WHERE id = ?', args: [documentId] });
    return rows[0] as { history: string; previous: string | null };
  }
  function write(history: string | null, previous: string | null, current: CanvasDocument) {
    return db.port.query({ text: 'UPDATE canvas_documents SET history = ?, previous = ?, payload = ?, revision = ? WHERE id = ?',
      args: [history, previous, JSON.stringify(current), current.revision, documentId] });
  }
  return { initial, documentId, service, read, write, mutate };
}

const makeLayer = (content: Layer['content'] = { kind: 'shape', shape: 'ellipse', color: '#123456' }): Layer =>
  ({ id: randomUUID(), parentId: null, name: 'Layer', bounds: { x: 0, y: 0, width: 1, height: 1 }, rotation: 0, content });

for (const legacy of ['previous', 'unversioned'] as const) {
  test(`an edit upgrades ${legacy} and every retained snapshot survives undo and redo`, async t => {
    const { initial, read, write, service, documentId, mutate } = await fixture(t, [makeLayer()]);
    const first = { ...initial, revision: 1, name: 'First' };
    const second = { ...first, revision: 2, name: 'Second' };
    const old = legacy === 'previous' ? null : JSON.stringify({ past: [
      { command: 'batch', revision: 1, before: initial, after: first },
      { command: 'batch', revision: 2, before: first, after: second },
    ], future: [] });
    await write(old, legacy === 'previous' ? JSON.stringify(first) : null, second);
    const last = await mutate({ documentId, revision: 2 }, draft => { draft.name = 'Third'; }, 'batch');
    const saved = await read();
    assert.equal(JSON.parse(saved.history).v, 2);
    assert.equal(saved.previous, null);
    const undo = legacy === 'previous' ? [second, first] : [second, first, initial];
    let revision = last.revision;
    for (const expected of undo) {
      const restored = await service.undo({ documentId, revision });
      assert.deepEqual(restored, { ...expected, revision: ++revision });
      assert.deepEqual(await service.get(documentId), restored);
    }
    for (const expected of [...undo.toReversed().slice(1), last]) {
      const restored = await service.redo({ documentId, revision });
      assert.deepEqual(restored, { ...expected, revision: ++revision });
      assert.deepEqual(await service.get(documentId), restored);
    }
  });
}

function layerIndexes({ past, future }: Journal): number[] {
  return [...past, ...future].flatMap(({ before, after }) => [before, after].flatMap(doc =>
    doc.pages.flatMap(page => page.artboards.flatMap(board => board.layers))));
}

for (const { count, large, steps } of [{ count: 503, large: false, steps: 100 }, { count: 5, large: true, steps: 2 }]) {
  test(`history compacts evicted layers at the ${large ? 'byte' : 'step'} limit`, async t => {
    const content: Layer['content'] = { kind: 'path', d: 'M0 0 L1 1 '.repeat(3200), fill: null,
      viewBox: { x: 0, y: 0, width: 10, height: 10 } };
    const layers = large ? Array.from({ length: 320 }, () => makeLayer(content)) : [makeLayer(), makeLayer()];
    const { initial, documentId, read, mutate } = await fixture(t, layers);
    const snapshots = [initial];
    for (let revision = 0; revision < count; revision++) {
      snapshots.push(await mutate({ documentId, revision }, draft => {
        for (const layer of draft.pages[0]!.artboards[0]!.layers) layer.rotation += 0.5;
      }, 'batch'));
    }
    const { history } = await read();
    assert.ok(Buffer.byteLength(history) <= 32_000_000);
    const journal: Journal = JSON.parse(history);
    const indexes = [...new Set(layerIndexes(journal))].sort((a, b) => a - b);
    assert.deepEqual(indexes, journal.parts.map((_, index) => index), 'Only referenced parts are stored');
    assert.equal(journal.parts.length, (steps + 1) * layers.length);
    assert.deepEqual(decodeHistory(journal).past, snapshots.slice(-steps).map((after, index) => ({
      command: 'batch', revision: after.revision, before: snapshots[count - steps + index], after,
    })));
  });
}

test('a canvas edit larger than the history budget saves without an undo step', async t => {
  const content: Layer['content'] = { kind: 'path', d: 'M0 0 L1 1 '.repeat(3200), fill: null,
    viewBox: { x: 0, y: 0, width: 10, height: 10 } };
  const { initial, documentId, service, read, mutate } = await fixture(t, Array.from({ length: 1000 }, () => makeLayer(content)));
  assert.ok(Buffer.byteLength(JSON.stringify(initial)) > 32_000_000);
  const saved = await mutate({ documentId, revision: 0 }, draft => { draft.name = 'Saved'; }, 'batch');
  assert.equal(saved.revision, 1);
  assert.equal((await service.get(documentId)).name, 'Saved');
  const { history } = await read();
  assert.deepEqual(JSON.parse(history), { v: 2, parts: [], past: [], future: [] });
  await assert.rejects(service.undo({ documentId, revision: 1 }), { code: 'not_found' });
});

test('bad indexes block listing and editing, while an invalid layer blocks its restore', async t => {
  const { documentId, read, write, service, mutate } = await fixture(t, [makeLayer()]);
  const rename = (revision: number) => mutate({ documentId, revision }, draft => { draft.name += '!'; }, 'batch');
  const first = await rename(0);
  const { history } = await read();
  const bad: Journal = JSON.parse(history);
  bad.past[0]!.before.pages[0]!.artboards[0]!.layers[0] = bad.parts.length;
  const invalidIndex = JSON.stringify(bad);
  await write(invalidIndex, null, first);
  await assert.rejects(service.historyList({ documentId }), /missing layer/);
  await assert.rejects(rename(1), /missing layer/);
  assert.equal((await read()).history, invalidIndex);

  const damaged: Journal = JSON.parse(history);
  damaged.parts.push({ ...damaged.parts[0]!, rotation: 999 });
  damaged.past[0]!.before.pages[0]!.artboards[0]!.layers[0] = damaged.parts.length - 1;
  await write(JSON.stringify(damaged), null, first);
  assert.equal((await service.historyList({ documentId })).undo.length, 1);
  await rename(1);
  const current = await service.undo({ documentId, revision: 2 });
  const beforeRestore = await read();
  await assert.rejects(service.undo({ documentId, revision: 3 }), /damaged snapshot/);
  assert.deepEqual(await service.get(documentId), current);
  assert.deepEqual(await read(), beforeRestore);
});

test('an in-range index cannot restore duplicate layer IDs', async t => {
  const { documentId, read, write, service, mutate } = await fixture(t, [makeLayer(), makeLayer()]);
  const current = await mutate({ documentId, revision: 0 }, draft => { draft.name += '!'; }, 'batch');
  const journal: Journal = JSON.parse((await read()).history);
  const layers = journal.past[0]!.before.pages[0]!.artboards[0]!.layers;
  layers[1] = layers[0]!;
  await write(JSON.stringify(journal), null, current);
  const saved = await read();
  await assert.rejects(service.undo({ documentId, revision: 1 }), /damaged snapshot/);
  assert.deepEqual(await service.get(documentId), current);
  assert.deepEqual(await read(), saved);
});

test('a board saved with duplicate layer IDs still opens, edits, undoes and redoes', async t => {
  const layer = makeLayer();
  const { documentId, service, mutate } = await fixture(t, [layer, { ...layer }]);
  const original = await service.get(documentId);
  assert.equal(original.pages[0]!.artboards[0]!.layers.length, 2);
  const edit = await mutate({ documentId, revision: 0 }, draft => { draft.name = 'Renamed'; }, 'batch');
  assert.equal(edit.name, 'Renamed');
  assert.equal(edit.pages[0]!.artboards[0]!.layers.length, 2);
  const undone = await service.undo({ documentId, revision: 1 });
  assert.deepEqual(undone, { ...original, revision: 2 });
  const redone = await service.redo({ documentId, revision: 2 });
  assert.deepEqual(redone, { ...edit, revision: 3 });
});

test('invalid legacy envelopes and numeric legacy layers block edits before a write', async t => {
  const { documentId, read, write, service, mutate } = await fixture(t, [makeLayer()]);
  const rename = (revision: number) => mutate({ documentId, revision }, draft => { draft.name += '!'; }, 'batch');
  const current = await rename(0);
  const { parts, past, future }: Journal = JSON.parse((await read()).history);
  for (const malformed of [{ parts, past: [], future }, { past, future }]) {
    const history = JSON.stringify(malformed);
    await write(history, null, current);
    await assert.rejects(rename(1), /saved canvas history is damaged/);
    assert.equal((await read()).history, history);
    assert.deepEqual(await service.get(documentId), current);
  }
});

test('undo restores an artboard deleted with legacy duplicate layer IDs', async t => {
  const layer = makeLayer();
  const { initial, documentId, service, mutate } = await fixture(t, [layer, { ...layer, name: 'Second layer' }]);
  const original = await mutate({ documentId, revision: 0 }, draft => {
    draft.pages[0]!.artboards.push({ id: randomUUID(), name: 'Other', width: 100, height: 100, layers: [] });
  }, 'artboard.add');
  const artboardId = initial.pages[0]!.artboards[0]!.id;
  const removed = await service.deleteBoard({ documentId, artboardId, revision: 1 });
  assert.equal(removed.pages[0]!.artboards.length, 1);
  assert.deepEqual(await service.undo({ documentId, revision: 2 }), { ...original, revision: 3 });
});
