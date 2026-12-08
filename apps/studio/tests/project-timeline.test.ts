import assert from 'node:assert/strict';
import test from 'node:test';
import { type ProjectTrack } from '@sanaa/contracts';
import { clipBounds, timelineLayout } from '../src/pages/project-timeline.js';

const node = { name: '', markers: [], metadata: {} };
const gap = { ...node, kind: 'gap' as const, range: { start: { value: 0, rate: 1 }, duration: { value: 12, rate: 24 } } };
const clip = { ...node, kind: 'clip' as const, range: { start: { value: 15, rate: 30 }, duration: { value: 90, rate: 30 } },
  reference: { key: 'default', name: '', targetUrl: null, availableRange: null, metadata: {} } };

test('timeline distinguishes project positions from source positions and aligns mixed rates', () => {
  const tracks: ProjectTrack[] = [{ ...node, kind: 'Video', items: [gap, clip] }, { ...node, kind: 'Audio', items: [gap] }];
  const timeline = timelineLayout(tracks);
  assert.equal(timeline.end, 3500);
  assert.deepEqual(timeline.lanes[0]?.items.map(({ key, start, end }) => [key, start, end]), [['0:0', 0, 500], ['0:1', 500, 3500]]);
  assert.equal(timeline.lanes[1]?.end, 500);
  assert.deepEqual(clipBounds(clip), { start: 500, end: 3500 });
  assert.deepEqual(timelineLayout([]), { end: 0, lanes: [] });
});
