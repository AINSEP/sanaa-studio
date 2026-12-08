import assert from 'node:assert/strict';
import test from 'node:test';
import { silenceRanges } from '../src/adapters/media/silence.js';

test('silence reads leading, interior and trailing ranges from audio-only metadata', () => {
  const report = ['lavfi.silence_start=0', 'lavfi.silence_end=0.6', 'lavfi.silence_start=1.25', 'lavfi.silence_end=1.92',
    'lavfi.silence_start=2.25', 'out_time_us=3000000', 'progress=end'].join('\n');
  assert.deepEqual(silenceRanges(report), [
    { startMs: 0, endMs: 600, durationMs: 600 }, { startMs: 1250, endMs: 1920, durationMs: 670 },
    { startMs: 2250, endMs: 3000, durationMs: 750 },
  ]);
  assert.deepEqual(silenceRanges('lavfi.silence_start=0\nout_time_us=2000000\nprogress=end'), [
    { startMs: 0, endMs: 2000, durationMs: 2000 },
  ]);
});

test('silence never guesses where a partial stream ended', () => {
  assert.deepEqual(silenceRanges('lavfi.silence_end=1\nlavfi.silence_start=2\nout_time_us=3500000\nprogress=continue'), []);
  assert.deepEqual(silenceRanges('out_time_us=3000000\nprogress=end'), []);
});
