import assert from 'node:assert/strict';
import test from 'node:test';
import { otio } from '../../../packages/project-formats/src/otio.js';
import { cut } from '../testing/fixture.js';

test('OTIO round trip preserves gaps, markers, rational rates and metadata', () => {
  const read = otio.read(JSON.stringify(cut));
  const clip = read.tracks[0]!.items[1]!;
  assert.equal(clip.kind, 'clip');
  assert.equal(clip.range.start.value, 30);
  assert.equal(clip.range.duration.rate, 30000 / 1001);
  assert.equal(clip.markers[0]!.range.duration.value, 0);
  assert.deepEqual(otio.read(otio.write(read)), read);
  assert.equal(read.tracks[0]!.items[0]!.kind, 'gap');
  assert.equal(read.tracks[1]!.kind, 'Audio');
  assert.equal(read.metadata.editorial && typeof read.metadata.editorial, 'object');
});

test('OTIO refuses unsupported effects, nesting, invalid time and oversized or unsafe input', () => {
  for (const broken of [
    JSON.stringify(cut).replace('"Gap.1"', '"Transition.1"'),
    JSON.stringify(cut).replace('"effects":[]', '"effects":[{}]'),
    JSON.stringify(cut).replace('"rate":24', '"rate":0'),
    JSON.stringify(cut).replace('"editorial"', '"__proto__"'),
    ' '.repeat(96 * 1024 + 1),
    '{',
  ]) assert.throws(() => otio.read(broken), /project|OpenTimelineIO/i);
});
