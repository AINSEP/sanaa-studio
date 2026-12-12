import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, projectTimelineEdits, type ProjectDocument } from '@sanaa/contracts';
import { clipBounds } from '../src/pages/project-timeline.js';
import { timelineCall } from '../src/pages/timeline/dispatch.js';
import { previewPosition, snapTime, timelineModel } from '../src/pages/timeline/model.js';

const node = { name: '', markers: [], metadata: {} };
const at = (value: number, rate = 30) => ({ value, rate });
const gap = { ...node, kind: 'gap' as const, range: { start: at(0, 1), duration: at(12, 24) } };
const clip = { ...node, kind: 'clip' as const, range: { start: at(15), duration: at(90) },
  reference: { key: 'default', name: '', targetUrl: null, availableRange: null, metadata: {} } };
const document: ProjectDocument = { ...node, globalStart: null, stack: node, tracks: [
  { ...node, kind: 'Video', items: [gap, clip] }, { ...node, kind: 'Audio', items: [gap] },
] };
const project = { id: exampleId, revision: 4, document };
const model = timelineModel(document, { playhead: at(45), selected: '0:1' });

test('timeline positions are rational, separate from source offsets and keyed by track and item', () => {
  assert.deepEqual(model.duration, at(105));
  assert.deepEqual(model.tracks[0]?.items.map(({ key, start, end }) => [key, start, end]),
    [['0:0', at(0), at(15)], ['0:1', at(15), at(105)]]);
  assert.deepEqual(model.tracks[1]?.items[0]?.duration, at(12, 24));
  assert.deepEqual(clipBounds(clip), { start: 500, end: 3500 });
  assert.equal(previewPosition({ item: clip, start: at(15), at: at(45) }), 1500);
});

test('drag dispatch sends the same tool contract as an assistant call', () => {
  const moved = timelineCall({ kind: 'move', key: '0:1', toTrack: 0, at: at(107) }, project, model);
  assert.deepEqual(moved, { id: 'project.clip.move',
    input: { id: exampleId, revision: 4, from: { track: 0, item: 1 }, to: { track: 0, at: at(107) } } });
  assert.ok(moved && moved.id !== 'project.history.step' && projectTimelineEdits.includes(moved.id));
  assert.equal(timelineCall({ kind: 'delete', key: '0:0', mode: 'gap' }, project, model), undefined);
  assert.equal(timelineCall({ kind: 'seek', at: at(15) }, project, model), undefined);
});

test('snapping chooses nearby edges and the playhead, with whole frames outside the radius', () => {
  assert.deepEqual(snapTime(model, 17, { radius: 3 }), at(15));
  assert.deepEqual(snapTime(model, 43, { radius: 3 }), at(45));
  assert.deepEqual(snapTime(model, 17.7, { radius: 4, exclude: '0:1' }), at(18));
  assert.deepEqual(snapTime(model, 43, { radius: 3, playhead: false }), at(43));
});
