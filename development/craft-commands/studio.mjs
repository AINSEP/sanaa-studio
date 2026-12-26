import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { basename, dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { compose } from '../../apps/server/src/composition/index.ts';
import { install } from '../../apps/server/tests/fixtures/craft-live.ts';
import { createSource } from '../../apps/server/tests/fixtures/craft-live-media.ts';
import { craftFinalStates } from '@sanaa/contracts';
import { evidence } from './log.mjs';
import { transcript } from './attempt.mjs';
import { verifyFile } from './fixture.mjs';
import { compareReplies } from './studio-replay.mjs';

const minimum = 15;

export async function runStudio({ entry, input, root, write, seen, run, stage }) {
  const { engine } = entry;
  const spec = input.studio;
  if (!spec) {
    await write({ kind: 'studio-coverage', via: 'studio', minimum, attempted: 0, reason: 'Studio recipes are missing.' });
    return false;
  }
  const previous = process.env.SANAA_DATA_DIR;
  process.env.SANAA_DATA_DIR = root;
  try {
    const host = await compose({ root, path: process.env.PATH ?? '', parentPid: process.pid, pid: process.pid, windows: false });
    try {
      const events = [];
      try { await install(host, engine, (stage, detail) => events.push({ kind: 'studio-install', via: 'studio', stage, detail })); }
      finally { for (const event of events) await write(event); }
      return await studioCases({ host, spec, root, engine, write, seen, run, stage });
    } finally { await host.close(); }
  } catch (error) {
    await write({ kind: 'studio-coverage', via: 'studio', minimum, attempted: 0, reason: error.message });
    return false;
  } finally {
    if (previous === undefined) delete process.env.SANAA_DATA_DIR;
    else process.env.SANAA_DATA_DIR = previous;
  }
}

async function studioCases(context) {
  const { spec, write, seen } = context;
  const assetId = await sourceAsset(context);
  const sourcePath = assetId && await libraryPath(context.host, assetId);
  const cases = Object.entries(spec.cases).filter(([command]) => seen.has(command));
  let equivalent = 0;
  for (const [command, recipe] of cases) {
    // A tool which takes another kind of source than the engine's commands names its own document.
    const own = recipe.sourceDocument && await sourceAsset({ ...context, spec: recipe });
    const row = await studioCase({
      ...context, assetId: own || assetId, sourcePath: recipe.noSource ? undefined : sourcePath, baseline: seen.get(command),
    }, command, recipe);
    await write(row);
    if (row.ran === 'passed' && row.checked === 'confirmed') equivalent++;
  }
  await write({ kind: 'studio-coverage', via: 'studio', minimum, attempted: cases.length, equivalent });
  return equivalent >= minimum;
}

async function libraryPath(host, id) {
  return host.library.locate(await checkedCall(host, 'asset.get', { id })).path;
}

async function sourceAsset(context) {
  const { host, spec, root } = context;
  if (spec.sourceDocument) {
    const { name, bytes } = await generatedDocument(context, spec.sourceDocument);
    return importAsset(host, name, bytes);
  }
  if (!spec.source) return undefined;
  if (typeof spec.source === 'string') {
    return importAsset(host, spec.source, await createSource({ source: spec.source }, root));
  }
  const id = randomUUID();
  const { tool, input } = spec.source;
  await checkedCall(host, tool, { id, ...input });
  const job = await finishedJob(host, tool, id);
  if (job.state !== 'succeeded' || !job.resultAssetIds?.length) throw new Error('The Studio fixture job failed.');
  return job.resultAssetIds[0];
}

async function generatedDocument({ run, stage, engine, write }, recipe) {
  const trace = transcript();
  try {
    return await run({ stage, observeRequest: trace.observeRequest, observeReply: trace.observeReply }, async session => {
      const context = { session, trace };
      await recipe.sourceRecipe(context);
      const { command, params, file } = recipe.save(context);
      const result = await trace.invoke(session, session.command(command, params), 'studio-fixture');
      if (result.reason) throw new Error(result.reason);
      await verifyFile(engine, session.folders.output, { file, mime: recipe.mime });
      return { name: file, bytes: await readFile(join(session.folders.output, file)) };
    });
  } finally { await write({ kind: 'studio-fixture', via: 'studio', attempts: trace.attempts }); }
}

async function importAsset(host, name, bytes) {
  const { uploadId } = await host.files.stage(bytes, { name });
  const result = await checkedCall(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null });
  return result.id;
}

async function studioCase(context, command, recipe) {
  const { host, spec, assetId, baseline } = context;
  const name = recipe.tool ?? spec.namespace + '.run_command';
  const id = randomUUID();
  const request = recipe.tool ? recipe.input : { steps: recipe.steps ?? [{ command, params: recipe.params ?? {} }], ...spec.options };
  const input = { id, ...assetId && !recipe.noSource ? { assetId } : {}, ...request };
  const base = { kind: 'studio', via: 'studio', command, input: { name, arguments: input } };
  const start = performance.now();
  let raw;
  try {
    raw = await host.dispatcher.call({ id: name, input }, 'owner');
    if (!raw.ok) throw new Error(raw.message ?? 'Studio refused the request.');
    const job = await finishedJob(host, name, id);
    raw = { dispatch: raw, job };
    if (job.state !== 'succeeded') throw new Error(job.message ?? 'The Studio job failed.');
    const proof = await studioProof(context, { job, command, recipe, steps: request.steps }).catch(error => ({
      checked: 'wrong', compared: { direct: baseline.ran }, reason: error.message,
    }));
    return row(base, { ran: 'passed', ...proof, fault: proof.checked === 'wrong' ? 'unknown' : null }, { raw, start });
  } catch (error) {
    return row(base, { ran: 'failed', checked: 'not-checked', compared: { direct: baseline.ran }, reason: error.message, fault: 'unknown' }, { raw, start });
  }
}

function row(base, result, { raw, start }) {
  return { ...base, ...evidence(raw === undefined ? undefined : JSON.stringify(raw)), milliseconds: performance.now() - start, ...result };
}

async function studioProof(context, { job, command, recipe, steps }) {
  const { host, engine, baseline } = context;
  const outputs = [];
  for (const id of job.resultAssetIds ?? []) {
    const asset = await checkedCall(host, 'asset.get', { id });
    const { path } = host.library.locate(asset);
    const file = await verifyFile(engine, dirname(path), { file: basename(path), mime: asset.mime, name: asset.name });
    outputs.push({ ...file, name: asset.name });
  }
  // A dedicated tool is judged by its files; a command by its reply, unless the recipe names the files it must save.
  const byFiles = Boolean(recipe.tool || recipe.dimensions || recipe.saved);
  const { equivalent, cut } = !outputs.length ? { equivalent: false }
    : byFiles ? { equivalent: compareShapes(baseline, recipe, outputs) }
      : await compareReplies(context, { job, command, recipe, steps });
  return {
    checked: equivalent === undefined ? 'not-checked' : equivalent ? 'confirmed' : 'wrong',
    compared: { direct: baseline.ran, directCheck: baseline.checked, outputs, equivalent: equivalent ?? null, replyCut: cut ?? false },
    reason: equivalent === true ? null : equivalent === false ? 'Studio and direct results differ.' : 'No comparable, complete direct result.',
  };
}

function compareShapes(baseline, recipe, outputs) {
  if (baseline.ran !== 'passed') return false;
  // The job's first result is the document itself.
  if (recipe.saved) return isDeepStrictEqual(outputs.slice(1).map(output => output.name), recipe.saved);
  if (!recipe.dimensions) return compareFiles(baseline, outputs);
  return baseline.checked === 'confirmed' &&
    isDeepStrictEqual(baseline.compared.after, recipe.dimensions) && isDeepStrictEqual(outputs[0].dimensions, recipe.dimensions);
}

async function checkedCall(host, name, input) {
  const result = await host.dispatcher.call({ id: name, input }, 'owner');
  if (!result.ok) throw new Error(name + ': ' + JSON.stringify(result));
  return result.value;
}

async function finishedJob(host, tool, id) {
  const signal = AbortSignal.timeout(240_000);
  const name = tool.split('.')[0] + '.job.get';
  for (;;) {
    signal.throwIfAborted();
    const job = await checkedCall(host, name, { id });
    if (craftFinalStates.includes(job.state)) return job;
    await wait(200, undefined, { signal });
  }
}

function compareFiles(baseline, outputs) {
  const direct = Array.isArray(baseline.compared) ? baseline.compared : [];
  if (baseline.checked !== 'confirmed' || !direct.length) return undefined;
  const shape = files => files.map(({ mime, dimensions }) => ({ mime, dimensions }));
  return isDeepStrictEqual(shape(outputs), shape(direct));
}
