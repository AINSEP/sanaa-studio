import assert from 'node:assert/strict';
import { exampleId, type Job, type Records } from '@sanaa/contracts';
import { memoryRecords, recordsContract } from '../../../development/test-support/memory.js';
import { bindVideo } from '../src/bind.js';
import type { MediaEngine } from '../src/ports.js';

const idAt = (n: number) => exampleId.slice(0, -1) + n;
const request = { operation: 'probe', assetId: exampleId } as const;
const queued = { id: exampleId, state: 'queued', request, progress: null, result: null, message: null, updatedAt: 0 } satisfies Job;
export const createMemoryVideo = () => memoryRecords<Job>();
export const fakeMedia: MediaEngine = {
  async status() { return { ready: true, missing: [], installerAvailable: false }; },
  async install() { return this.status(); },
  async setOpenH264() { return this.status(); },
  async silence() { return { state: 'ok', ranges: [] }; },
  async run(_, input) {
    input.progress(0.5);
    await new Promise<void>((_, reject) => {
      const cancel = () => reject(input.signal.reason);
      if (input.signal.aborted) cancel();
      else input.signal.addEventListener('abort', cancel, { once: true });
    });
    return { probe: {} };
  },
};

export async function runVideoContract(jobs: Records<Job>) {
  await recordsContract(jobs, queued, { ...queued, id: idAt(2) });
  const host = await bindVideo({ jobs, media: fakeMedia, clock: () => 10, report: error => { throw error; } });
  try {
    assert.equal((await host.service.get(queued.id)).state, 'failed', 'A restart reconciles queued jobs without repeating side effects.');
    const first = await host.service.start({ id: idAt(3), request });
    const replay = await host.service.start({ id: idAt(3), request });
    assert.equal(replay.id, first.id, 'Retrying reuses the persisted job.');
    await host.service.start({ id: idAt(4), request });
    const cancelled = await host.service.cancel(idAt(4));
    assert.equal(cancelled.state, 'cancelled', 'Cancelling queued work persists a terminal state.');
  } finally { await host.service.close(); }
  assert.equal((await jobs.get(idAt(3)))?.state, 'cancelled', 'Shutdown waits for cancellation of active work.');
}
