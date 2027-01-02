import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { exampleId, projectCaptionData, type Job } from '@sanaa/contracts';
import { migrations as projectMigrations } from '@sanaa/project';
import { otio } from '@sanaa/project-formats';
import { captions } from '@sanaa/project-formats/captions';
import { bindVideo, migrations as videoMigrations } from '@sanaa/video';
import { fakeMedia } from '@sanaa/video/testing';
import { createProjects } from '../../../features/project/src/service.js';
import { createProjectRepo } from '../../../features/project/src/adapters/sql/repo.js';
import { createVideoRepo } from '../../../features/video/src/adapters/sql/repo.js';
import { testDatabase } from '../../../development/test-support/sql.js';

const jobId = '00000000-0000-4000-8000-000000000003';

/** Generate captions for a one-second project. `write`: whether the job's success can be recorded. */
async function generate(t: TestContext, write: boolean) {
  const db = await testDatabase([...videoMigrations, ...projectMigrations]);
  t.after(() => db.close());
  const jobs = createVideoRepo(db.port);
  const replace = async (value: Job) => {
    if (!write && value.state === 'succeeded') throw new Error('The disk is full.');
    return jobs.replace(value);
  };
  const { service: video } = await bindVideo({ jobs: { ...jobs, replace }, media: fakeMedia, clock: () => 10, report: () => 'ERR',
    transaction: work => db.port.transaction(work) });
  const service = createProjects({ projects: createProjectRepo(db.port), format: otio, captionFormat: captions,
    render: { start: async () => assert.fail('Unexpected video render') },
    media: { available: async () => true, requireAsset: async () => ({ name: 'Speech', durationMs: 1000 }) },
    captionGeneration: {
      status: async () => ({ available: true }), start: video.startCaption, transcribe: async () => 'Hello there',
      prepareAudio: async () => ({ mix: async (_work, hear) => hear({
        levels: async () => ({ values: new Float32Array(50).fill(0.5), durationMs: 1000 }), pcm: async () => new Uint8Array(),
      }) }),
    },
  });
  const { id, revision } = await service.create({ id: exampleId, name: 'Example' });
  const edited = await service.timeline.addClip({ id, revision, track: 1, assetId: exampleId,
    at: { value: 0, rate: 30 }, sourceStart: { value: 0, rate: 30 }, duration: { value: 30, rate: 30 } });
  await service.captions.generate({ id, revision: edited.revision, jobId });
  while (['queued', 'running'].includes((await video.get(jobId)).state)) await setImmediate();
  await video.close();
  const project = await service.get({ id });
  return { job: await video.get(jobId), edited, project, cues: projectCaptionData(project.document.metadata) };
}

test('a caption job whose success cannot be recorded leaves the project without its captions', async t => {
  const { job, edited, project, cues } = await generate(t, false);
  assert.equal(job.state, 'failed');
  assert.equal(cues, undefined);
  assert.equal(project.revision, edited.revision);
});

test('a caption job that succeeded has saved its captions, and names their revision', async t => {
  const { job, project, cues } = await generate(t, true);
  assert.equal(job.state, 'succeeded');
  assert.equal(job.result?.captions?.savedRevision, project.revision);
  assert.deepEqual(cues, { version: 1, cues: job.result?.captions?.cues });
});
