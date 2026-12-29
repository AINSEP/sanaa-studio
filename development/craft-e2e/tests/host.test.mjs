import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { studioHost } from '../lib/host.mjs';

test('a throwaway Studio starts independently of its parent’s trace configuration', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'craft-host-test-'));
  const host = studioHost({ logPath: join(folder, 'studio.log') });
  const previous = process.env.SANAA_TRACE_PATH;
  // A relative trace path aborts Studio startup if the host forwards it.
  process.env.SANAA_TRACE_PATH = 'parent.sqlite';
  try {
    await host.start();
  } finally {
    if (previous === undefined) delete process.env.SANAA_TRACE_PATH;
    else process.env.SANAA_TRACE_PATH = previous;
    await host.close();
    await rm(folder, { recursive: true, force: true });
  }
});
