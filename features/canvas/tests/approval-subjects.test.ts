import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteArtboard, deleteLayers, editBatch, editInk } from '../src/approval-subjects.js';

const layers = [{ id: 'group', name: 'Header', parentId: null }, { id: 'child', name: 'Title', parentId: 'group' }, { id: 'ink', name: 'Ink', parentId: null }];
const document = { name: 'Poster', pages: [{ artboards: [{ id: 'board', name: 'Front', layers }] }] };
const canvas = { get: async () => document as never };
const ref = { documentId: 'document', artboardId: 'board', revision: 2 };

test('canvas deletions name the artboard, the design and every layer that goes', async () => {
  assert.deepEqual((await deleteArtboard(canvas, ref)).values, { artboard: 'Front', design: 'Poster' });
  const removed = await deleteLayers(canvas, { ...ref, ids: ['group'] });
  assert.deepEqual(removed.values, { artboard: 'Front', design: 'Poster', layers: ['Header', 'Title'] });
  assert.ok(removed.covers.includes('ids'));
  const ink = await editInk(canvas, { ...ref, strokes: [], remove: ['ink'] });
  assert.deepEqual(ink.values.layers, ['Ink']);
  assert.ok(ink.covers.includes('strokes'));
});

test('a batch or an ink change that does more than delete leaves the rest unstated', async () => {
  const remove = { kind: 'delete', ids: ['ink'] };
  const only = await editBatch(canvas, { ...ref, edits: [remove] });
  assert.ok(only.covers.includes('edits'));
  const mixed = await editBatch(canvas, { ...ref, edits: [remove, { kind: 'move' }] });
  assert.equal(mixed.values.count, 2);
  assert.ok(!mixed.covers.includes('edits'));
  assert.ok(!(await editInk(canvas, { ...ref, strokes: [{}], remove: ['ink'] })).covers.includes('strokes'));
});

test('an unknown artboard or layer covers nothing', async () => {
  const unread = [
    await deleteArtboard(canvas, { ...ref, artboardId: 'other' }),
    await deleteLayers(canvas, { ...ref, ids: ['ink', 'other'] }),
    await editBatch(canvas, { ...ref, edits: [{ kind: 'delete', ids: ['other'] }] }),
    await editInk(canvas, { ...ref, strokes: [], remove: ['other'] }),
  ];
  for (const subject of unread) {
    assert.match(subject.sentence, /could not be looked up/);
    assert.deepEqual(subject.covers, []);
  }
});
