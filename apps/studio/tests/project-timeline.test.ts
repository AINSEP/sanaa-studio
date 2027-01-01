import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, projectTimelineEdits, timeFraction, type ProjectDocument } from '@sanaa/contracts';
import { clipBounds } from '../src/pages/project-timeline.js';
import { snapTime } from '../src/pages/timeline/adapters/xzdarcy/snap.js';
import { selectionAfterEdit, timelineCall } from '../src/pages/timeline/dispatch.js';
import { previewPosition, timelineModel, timelinePlayhead } from '../src/pages/timeline/model.js';
import { useTimelineEdits } from '../src/pages/ProjectTimeline.js';
import { useTools } from '../src/shared/hooks.js';
import { createApi } from '../src/shared/api.js';
import { runHook } from './run-hook.js';
import { dragIntent, dropIntent, keyIntent } from '../src/pages/timeline/adapters/xzdarcy/gestures.js';

const node = { name: '', markers: [], metadata: {} };
const at = (value: number, rate = 30) => ({ value, rate });
const time = (value: number) => timeFraction(at(value));
const gap = { ...node, kind: 'gap' as const, range: { start: at(0, 1), duration: at(12, 24) } };
const clip = { ...node, kind: 'clip' as const, range: { start: at(15), duration: at(90) },
  reference: { key: 'default', name: '', targetUrl: null, availableRange: null, metadata: {} } };
const document: ProjectDocument = { ...node, globalStart: null, stack: node, tracks: [
  { ...node, kind: 'Video', items: [gap, clip] }, { ...node, kind: 'Audio', items: [gap] },
] };
const project = { id: exampleId, revision: 4, document };
const model = timelineModel(document, { playhead: at(45), selected: '0:1' });

test('timeline positions are rational, separate from source offsets and keyed by track and item', () => {
  assert.deepEqual(model.duration, time(105));
  assert.deepEqual(model.tracks[0]?.items.map(({ key, start, end }) => [key, start, end]),
    [['0:0', time(0), time(15)], ['0:1', time(15), time(105)]]);
  assert.deepEqual(model.tracks[1]?.items[0]?.duration, at(12, 24));
  assert.deepEqual(clipBounds(clip), { start: 500, end: 3500 });
  assert.equal(previewPosition({ item: clip, start: time(15), at: at(45) }), 1500);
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

test('selection matches the exact destination across rates even beside a sub-frame clip', () => {
  const almostOne = { ...gap, range: { ...gap.range, duration: at(0.99999997) } };
  const tiny = { ...clip, range: { ...clip.range, duration: at(1, 1e9) } };
  const tracks = [{ ...node, kind: 'Video' as const, items: [almostOne, tiny, clip] }];
  const next = { ...project, document: { ...document, tracks } };
  const move = { kind: 'move' as const, key: '0:1', toTrack: 0 };
  assert.equal(selectionAfterEdit({ ...move, at: at(1) }, model, next), '0:2');
  assert.equal(selectionAfterEdit({ ...move, at: at(2, 60) }, model, next), '0:2');
  assert.equal(selectionAfterEdit({ ...move, at: at(0.99999999) }, model, next), undefined);
});

test('the playhead keeps its elapsed time when the frame rate changes and clamps to the timeline', () => {
  const layout = timelineModel({ ...document, globalStart: at(0, 24) }, { playhead: at(0) });
  assert.deepEqual(timelinePlayhead(layout, at(45)), at(36, 24));
  assert.deepEqual(timelinePlayhead(layout, at(1)), at(0.8, 24));
  assert.deepEqual(timelinePlayhead(layout, at(150)), at(84, 24));
});

test('trimming an end keeps selection at the original start and splitting selects the right-hand clip', () => {
  const shortened = { ...clip, range: { start: at(15), duration: at(30) } };
  const right = { ...clip, range: { start: at(45), duration: at(60) } };
  const track = { ...node, kind: 'Video' as const, items: [gap, shortened] };
  const trimmed = { ...project, document: { ...document, tracks: [track] } };
  const split = { ...project, document: { ...document, tracks: [{ ...track, items: [gap, shortened, right] }] } };
  assert.equal(selectionAfterEdit({ kind: 'trim', key: '0:1', edge: 'end', at: at(45) }, model, trimmed), '0:1');
  assert.equal(selectionAfterEdit({ kind: 'split', key: '0:1', at: at(45) }, model, split), '0:2');
});

test('timeline trim and split use the clip address and current project revision', () => {
  const input = { id: exampleId, revision: 4, track: 0, item: 1, at: at(45) };
  assert.deepEqual(timelineCall({ kind: 'trim', key: '0:1', edge: 'end', at: at(45) }, project, model), {
    id: 'project.clip.trim', input: { ...input, edge: 'end' },
  });
  assert.deepEqual(timelineCall({ kind: 'split', key: '0:1', at: at(45) }, project, model), { id: 'project.clip.split', input });
});


test('a refused cross-track drag refreshes without selecting or saving a speculative position', async () => {
  const calls: unknown[] = [];
  const api = createApi(async (_, request) => {
    calls.push(JSON.parse(String(request?.body)));
    return Response.json({ ok: false, code: 'conflict', message: 'Changed' });
  });
  const events: string[] = [];
  const hook = runHook(() => useTimelineEdits({
    current: project, model, media: [], session: { ...useTools(api), refresh: () => events.push('refresh') },
    onSelect: () => events.push('select'), onSaved: () => events.push('save'), onSeek: () => events.push('seek'),
  }));
  try {
    hook.current.onIntent({ kind: 'move', key: '0:1', toTrack: 1, at: at(12, 29.97) });
    await hook.settle();
    assert.deepEqual(events, ['refresh']);
    assert.deepEqual(calls, [{ id: 'project.clip.move', input: { id: exampleId, revision: 4,
      from: { track: 0, item: 1 }, to: { track: 1, at: at(12, 29.97) } } }]);
    assert.equal(hook.current.busy, false);
  } finally { hook.unmount(); await hook.settle(); }
});


test('track moves, frame rounding and zoom-dependent trim snapping preserve the clip address', () => {
  const key = '0:1';
  assert.equal(dragIntent(model, { key, scale: 30 }, { start: 15, track: 0 }), undefined);
  assert.deepEqual(dragIntent(model, { key, scale: 30 }, { start: 15, track: 1 }), { kind: 'move', key, toTrack: 1, at: at(15) });
  assert.deepEqual(dragIntent({ ...model, rate: 29.97 }, { key, scale: 30 }, { start: 22.6, track: 1 }),
    { kind: 'move', key, toTrack: 1, at: at(23, 29.97) });
  const resize = { start: 15, end: 47, dir: 'right' } as const;
  for (const [scale, frame] of [[96, 45], [8, 47]] as const) {
    assert.deepEqual(dragIntent(model, { key, scale }, resize), { kind: 'trim', key, edge: 'end', at: at(frame) });
  }
});

test('keyboard deletion leaves a gap and ignores empty selection', () => {
  for (const key of ['Backspace', 'Delete']) {
    assert.deepEqual(keyIntent(model, key), { kind: 'delete', key: '0:1', mode: 'gap' });
    assert.equal(keyIntent({ ...model, selected: undefined }, key), undefined);
  }
});

test('a scrolled drop accounts for the ruler inset and snaps to the playhead', () => {
  const source = { assetId: exampleId, sourceStart: at(0), duration: at(90) };
  assert.deepEqual(dropIntent(model, source, { track: 1, scale: 96, offset: 16 + 47 }), { kind: 'add', track: 1, at: at(45), ...source });
});
