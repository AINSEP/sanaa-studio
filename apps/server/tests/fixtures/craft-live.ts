import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { asset, craftFinalStates, engineJob } from '@sanaa/contracts';
import { z } from 'zod';
import { compose } from '../../src/composition/index.js';
import { checkOutput, createSource, type CraftCase } from './craft-live-media.js';
import type { Studio } from './craft-live-proofs.js';

type Host = Awaited<ReturnType<typeof compose>>;
const active = z.object({ id: z.string(), state: z.string() });
const completed = z.object({
  state: z.enum([...craftFinalStates, 'queued', 'running']),
  resultAssetIds: z.array(z.string()), message: z.string().nullable(),
});
type Stage = 'install' | 'enable' | 'run' | 'output';
type Report = (stage: Stage, detail: unknown) => void;

async function call(host: Host, id: string, input: unknown) {
  const result = await host.dispatcher.call({ id, input }, 'owner');
  if (!result.ok) throw new Error(id + ': ' + JSON.stringify(result));
  return result.value;
}

async function poll<T extends z.ZodType>(
  schema: T, read: () => Promise<unknown>, final: (value: z.output<T>) => boolean,
): Promise<z.output<T>> {
  const signal = AbortSignal.timeout(240_000);
  for (;;) {
    signal.throwIfAborted();
    const value = schema.parse(await read());
    if (final(value)) return value;
    await wait(200, undefined, { signal });
  }
}

export async function install(host: Host, engine: string, report: Report) {
  const first = engineJob.parse(await call(host, 'modules.engine.install', { id: engine }));
  const result = await poll(engineJob, () => call(host, 'modules.engine.job.get', { id: first.id }),
    job => job.state !== 'running');
  const installed = result.state === 'succeeded' || result.phase === 'activating';
  report('install', installed ? 'pass' : result);
  if (installed) report('enable', result.state === 'succeeded' ? 'pass' : result);
  assert.equal(result.state, 'succeeded', JSON.stringify(result));
  assert.equal(host.modules.catalog().find(row => row.id === engine)?.installed, true);
}

async function importSource(host: Host, name: string, bytes: Buffer) {
  const { uploadId } = await host.files.stage(bytes, { name });
  const source = await call(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null });
  return asset.parse(source).id;
}

async function runCraftJob(host: Host, entry: CraftCase, context: { root: string; report: Report }) {
  const { root, report } = context;
  const source = await createSource(entry, root);
  const assetId = source && entry.source && await importSource(host, entry.source, source);
  const id = randomUUID();
  const first = active.parse(await call(host, entry.tool, { id, ...assetId ? { assetId } : {}, ...entry.input }));
  assert.equal(first.id, id);
  const namespace = entry.tool.split('.')[0];
  const read = () => call(host, namespace + '.job.get', { id });
  const result = await poll(completed.loose(), read, job => craftFinalStates.includes(job.state));
  report('run', result.state === 'succeeded' ? 'pass' : result);
  assert.equal(result.state, 'succeeded', JSON.stringify(result));
  assert.deepEqual(result.resultAssetIds, [id]);
  const output = asset.parse(await call(host, 'asset.get', { id }));
  assert.equal(output.mime, entry.mime);
  const { path } = host.library.locate(output);
  const bytes = await readFile(path);
  assert.ok(bytes.length > 0);
  assert.equal(bytes.equals(source ?? Buffer.alloc(0)), false);
  await checkOutput(entry, { path, bytes });
  report('output', 'pass');
  if (assetId) await entry.proof?.(studio(host, assetId));
}

function studio(host: Host, sourceId: string): Studio {
  return {
    sourceId,
    call: (tool, input) => call(host, tool, input),
    async job(tool, input) {
      const id = randomUUID();
      await call(host, tool, { id, ...input });
      const read = () => call(host, tool.split('.')[0] + '.job.get', { id });
      const { state, message } = await poll(completed.loose(), read, job => craftFinalStates.includes(job.state));
      return { id, state, message };
    },
    path: async assetId => host.library.locate(asset.parse(await call(host, 'asset.get', { id: assetId }))).path,
  };
}

export async function probeCraft(entry: CraftCase, report: Report) {
  const root = await realpath(await mkdtemp(join(process.env.SANAA_CRAFT_SCRATCH ?? tmpdir(), 'sanaa-craft-')));
  const previous = process.env.SANAA_DATA_DIR;
  process.env.SANAA_DATA_DIR = root;
  try {
    const host = await compose({ root, path: process.env.PATH ?? '', parentPid: process.pid, pid: process.pid, windows: false });
    try {
      await install(host, entry.engine, report);
      await runCraftJob(host, entry, { root, report });
    } finally { await host.close(); }
  } finally {
    if (previous === undefined) delete process.env.SANAA_DATA_DIR;
    else process.env.SANAA_DATA_DIR = previous;
    await rm(root, { recursive: true, force: true });
  }
}
