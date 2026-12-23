import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, studioLimits, type ProjectTrack } from '@sanaa/contracts';
import { otio } from '@sanaa/project-formats';
import { renderPlan } from '../src/render/plan.js';
import { cut } from '../testing/fixture.js';

const cue = { startMs: 500, endMs: 1500, text: 'Opening' };
function fixture() {
  const document = otio.read(JSON.stringify(cut));
  const [video] = document.tracks;
  assert.ok(video);
  const clip = video.items[1];
  assert.ok(clip);
  clip.metadata = { sanaa: { assetId: exampleId } };
  document.metadata = { sanaa: { captions: { version: 1, cues: [cue] } } };
  const audio: ProjectTrack = { ...video, kind: 'Audio' };
  document.tracks = [video, audio, { ...audio, items: [clip, clip] }];
  return { project: { document, revision: 2, id: exampleId }, preset: 'landscape-720p' as const, burnCaptions: false };
}

test('picture, two audio tracks and captions retain rational source ranges and cumulative positions', () => {
  const input = fixture();
  const plan = renderPlan(input);
  assert.equal(plan.fps, 24);
  assert.deepEqual(plan.captions, [cue]);
  assert.deepEqual(plan.video, plan.audio[0]);
  assert.deepEqual(plan.video[0], { kind: 'gap', start: { value: 0, rate: 24 }, duration: { value: 12, rate: 24 } });
  assert.deepEqual(plan.video[1], { kind: 'clip', assetId: exampleId, start: { value: 12, rate: 24 },
    duration: { value: 60, rate: 30000 / 1001 }, sourceStart: { value: 30, rate: 30000 / 1001 } });
  assert.equal(plan.audio.length, 2);
  assert.ok(Math.abs(plan.duration.value / plan.duration.rate - 4.004) < 1e-8);
  input.project.document.globalStart = null;
  input.project.document.tracks.shift();
  const black = renderPlan(input);
  assert.equal(black.fps, 30);
  assert.deepEqual(black.video, [{ kind: 'gap', start: { value: 0, rate: 30 }, duration: black.duration }]);
});

test('render refuses stacked Video tracks, unlinked clips, bad captions and out-of-range media', () => {
  const input = fixture();
  const { tracks } = input.project.document;
  const [video] = tracks;
  assert.ok(video);
  const invalid = { code: 'invalid_input' };
  assert.throws(() => renderPlan(input, new Map([[exampleId, 3000]])), invalid);
  tracks.push(video);
  assert.throws(() => renderPlan(input), invalid);
  tracks.pop();
  const item = video.items[1];
  assert.ok(item);
  item.metadata = {};
  assert.throws(() => renderPlan(input), invalid);
  const bad = fixture();
  bad.project.document.metadata = { sanaa: { captions: {} } };
  assert.throws(() => renderPlan(bad), invalid);
});

test('render limits apply across tracks and count each linked asset once', () => {
  const input = fixture();
  const [video] = input.project.document.tracks;
  const item = video?.items[1];
  assert.ok(video && item);
  video.items = Array.from({ length: studioLimits.renderInputs + 1 }, () => ({ ...item, metadata: { sanaa: { assetId: randomUUID() } } }));
  assert.throws(() => renderPlan(input), { code: 'invalid_input', message: new RegExp(studioLimits.renderInputs + ' distinct') });
  video.items = Array.from({ length: studioLimits.renderSegments }, () => item);
  assert.throws(() => renderPlan(input), { code: 'invalid_input', message: new RegExp(studioLimits.renderSegments + ' segments') });
  input.project.document.tracks = [video];
  assert.equal(renderPlan(input).video.length, studioLimits.renderSegments);
});

test('the host can raise the concat budget without changing existing input validation', () => {
  const code = [
    "import { jobRequest } from '@sanaa/contracts';",
    "const input = { operation: 'concat', assetIds: Array(65).fill('00000000-0000-4000-8000-000000000001') };",
    "process.stdout.write(JSON.stringify(jobRequest.parse(input).assetIds.length));",
  ].join(' ');
  const result = execFileSync(process.execPath, ['--conditions=@sanaa/source', '--import', 'tsx', '--input-type=module', '-e', code],
    { env: { ...process.env, SANAA_LIMIT_CONCAT_CLIPS: '65' }, encoding: 'utf8' });
  assert.equal(result, '65');
});

test('a render plan carries the project name, and a file name only when the caller gave one', () => {
  const input = fixture();
  assert.equal(renderPlan(input).title, input.project.document.name);
  assert.equal('fileName' in renderPlan(input), false);
  assert.equal(renderPlan({ ...input, name: 'Final cut' }).fileName, 'Final cut');
});
