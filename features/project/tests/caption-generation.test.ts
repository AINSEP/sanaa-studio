import assert from 'node:assert/strict';
import test from 'node:test';
import { captionCueLimit, captionCues, exampleId, projectCaptionData, type Job } from '@sanaa/contracts';
import { captions } from '@sanaa/project-formats/captions';
import { otio } from '@sanaa/project-formats';
import { testDatabase } from '../../../development/test-support/sql.js';
import { migrations } from '../index.js';
import { createProjectRepo } from '../src/adapters/sql/repo.js';
import { buildCaptionCues } from '../src/caption-cues.js';
import { captionPieces } from '../src/caption-pieces.js';
import type { CaptionGeneration } from '../src/ports.js';
import { createProjects } from '../src/service.js';

test('caption pieces skip silence, join a short phrase, and cut long speech at its quietest eligible window', () => {
  const signal = new Float32Array(700);
  signal.fill(0.1, 10, 20);
  signal.fill(0.2, 30, 80);
  signal.fill(0.2, 100, 690);
  signal[550] = 0.02;
  assert.deepEqual(captionPieces(signal, 14_000), [
    { startMs: 200, endMs: 1600 },
    { startMs: 2000, endMs: 11_000 },
    { startMs: 11_000, endMs: 13_800 },
  ]);
  assert.deepEqual(captionPieces(new Float32Array(100), 2000), []);
});

test('cue splitting fits readable lines and lengthens cues without dropping words at the count limit', () => {
  const text = 'The quick brown fox jumps over the lazy dog. '.repeat(5).trim();
  const cues = buildCaptionCues([{ startMs: 200, endMs: 201, text }, { startMs: 250, endMs: 3000, text }], () => true);
  assert.equal(cues[0]?.startMs, 200);
  assert.equal(cues.at(-1)?.endMs, 3000);
  assert.ok(cues.every((cue, index) => cue.endMs > cue.startMs && cue.startMs >= (cues[index - 1]?.endMs ?? 0)));
  assert.ok(cues.every(cue => cue.text.split('\n').length <= 2));
  assert.equal(cues.map(cue => cue.text).join(' ').replaceAll('\n', ' '), text + ' ' + text);

  const normal = buildCaptionCues([{ startMs: 0, endMs: 1000, text }], () => true);
  assert.ok(normal.every(cue => cue.text.split('\n').every(line => line.length <= 42)));
  const many = Array.from({ length: captionCueLimit + 1 }, (_, n) => ({ startMs: n * 1000, endMs: n * 1000 + 900, text: 'hello' }));
  const combined = buildCaptionCues(many, () => true);
  assert.ok(captionCues.safeParse(combined).success);
  assert.equal(combined.flatMap(cue => cue.text.split(/\s+/)).length, many.length);
  assert.throws(() => buildCaptionCues([{ startMs: 0, endMs: 1, text: 'word '.repeat(300).trim() }], () => true), /caption limits/);
});

test('a project change during transcription keeps the generated cues in the job result', async t => {
  const db = await testDatabase(migrations);
  t.after(() => db.close());
  const projects = createProjectRepo(db.port);
  const jobId = '00000000-0000-4000-8000-000000000003';
  let work: Awaited<ReturnType<Parameters<CaptionGeneration['start']>[0]['prepare']>> | undefined;
  const service = createProjects({ projects, format: otio, captionFormat: captions,
    render: { start: async () => assert.fail('Unexpected video render') },
    media: { available: async () => true, requireAsset: async () => ({ name: 'Speech', durationMs: 1000 }) },
    captionGeneration: {
      status: async () => ({ available: true }),
      async start({ id, request, prepare }): Promise<Job> {
        work = await prepare();
        return { id, request, state: 'queued', progress: null, result: null, message: null, updatedAt: 0 };
      },
      prepareAudio: async () => ({
        mix: async (_work, withAudio) => withAudio({
          levels: async () => ({ values: new Float32Array(50).fill(0.5), durationMs: 1000 }),
          pcm: async () => new Uint8Array(),
        }),
      }),
      transcribe: async () => 'Keep this speech',
    },
  });
  const { id, revision } = await service.create({ id: exampleId, name: 'Example' });
  const edited = await service.timeline.addClip({ id, revision, track: 1, assetId: exampleId,
    at: { value: 0, rate: 30 }, sourceStart: { value: 0, rate: 30 }, duration: { value: 30, rate: 30 } });
  const queued = await service.captions.generate({ id, revision: edited.revision, jobId });
  assert.equal(queued.id, jobId);
  assert.equal(queued.state, 'queued');
  assert.deepEqual(queued.request, { operation: 'generate_captions', projectId: id, revision: edited.revision, replace: undefined });
  const saved = [{ startMs: 0, endMs: 250, text: 'Kept by the owner' }];
  const latest = await service.captions.update({ id, revision: edited.revision, cues: saved });
  assert.ok(work);
  let commits = 0;
  const result = await work({ signal: new AbortController().signal, progress: () => undefined }, { committing: () => { commits++; } });
  assert.equal(commits, 1);
  assert.deepEqual(result.captions, {
    cues: [{ startMs: 0, endMs: 1000, text: 'Keep this speech' }], failedPieces: 0, savedRevision: null,
  });
  assert.deepEqual(await service.get({ id }), latest);
  assert.deepEqual(projectCaptionData(latest.document.metadata), { version: 1, cues: saved });
});
