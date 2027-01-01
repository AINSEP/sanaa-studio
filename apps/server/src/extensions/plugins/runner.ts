import { Worker } from 'node:worker_threads';
import { decodeTier2Reply, type Tier2CallRunner } from '@jini-ai/plugins/host/worker';
import { Refusal } from '@sanaa/contracts';

const entry = new URL(import.meta.url.endsWith('.ts') ? './plugin-worker.ts' : './plugin-worker.mjs', import.meta.url);

export const runBundled: Tier2CallRunner = async request => {
  if (request.plugin.pluginId !== 'word-count' || request.plugin.entryPath !== 'word-count') {
    throw new Refusal('unavailable', 'Choose a registered Studio plugin.');
  }
  const worker = new Worker(entry, { workerData: { studioPlugin: request }, env: {}, execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 96 } });
  const timeout = setTimeout(() => { void worker.terminate(); }, 10000);
  try {
    const message = await new Promise<unknown>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('Plugin stopped before sending its result.')));
    });
    return decodeTier2Reply({ message, expectedKind: request.kind });
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
  }
};
