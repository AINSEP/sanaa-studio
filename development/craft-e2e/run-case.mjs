import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readCase } from './lib/cases.mjs';
import { describe, out, writeJson } from './lib/files.mjs';
import { stageFixtures, userMessage } from './lib/fixtures.mjs';
import { caseJobs, finishJobs } from './lib/jobs.mjs';
import { activateModules } from './lib/modules.mjs';
import { collectOutputs, outputChecks } from './lib/outputs.mjs';
import { added, restore, snapshot } from './lib/state.mjs';
import { studioFromRun } from './lib/studio.mjs';
import { prepareTurn, runTurn } from './lib/turn.mjs';

async function executeTurns(studio, run) {
  const mailbox = join(run.directory, 'driver');
  await mkdir(mailbox);
  let prepared = await prepareTurn(studio);
  const conversation = await studio.newConversation();
  await stageFixtures(studio, run.spec.fixtures ?? [], run.fixtureUploads);
  for (const record of run.result.turns) {
    prepared ??= await prepareTurn(studio);
    const message = userMessage(record.message, record.number === 1 ? run.fixtureUploads : []);
    await runTurn({ studio, prepared, input: { conversationId: conversation.id, message },
      directory: mailbox, record });
    prepared = undefined;
    if (record.status !== 'ok') break;
  }
}

async function trackJobs(studio, { baseline, result }) {
  const after = await snapshot(studio);
  result.jobs = await finishJobs(studio, caseJobs(result.turns, added(baseline.videoJobs, after.videoJobs)));
}

async function stage(run, name, action) {
  try { return await action(); }
  catch (error) { run.result.errors.push({ stage: name, message: describe(error) }); }
}

async function execute(run) {
  const { result, spec } = run;
  const studio = await stage(run, 'connect', async () => {
    const client = await studioFromRun();
    if (!await client.health()) throw new Error('Studio is unhealthy.');
    return client;
  });
  if (!studio) return;
  run.baseline = await stage(run, 'baseline', () => snapshot(studio));
  if (!run.baseline) return;
  result.modules = await stage(run, 'modules', () => activateModules(studio, spec.engines)) ?? [];
  try {
    await stage(run, 'conversation', () => executeTurns(studio, run));
    await stage(run, 'jobs', () => trackJobs(studio, run));
    await stage(run, 'outputs', () => collectOutputs({ studio, baseline: run.baseline, run }));
  } finally {
    result.cleanup = await restore(studio, { baseline: run.baseline, fixtureUploads: run.fixtureUploads });
  }
}

async function main(path) {
  const spec = await readCase(path);
  const { id, intent, engines, judgeCriteria } = spec;
  const directory = join(out, id);
  const started = performance.now();
  const turns = spec.turns.map((message, index) => ({
    number: index + 1, message, status: 'not_run', text: '', events: [], errors: [], timeMs: null,
  }));
  const result = {
    id, intent, engines, judgeCriteria, turns, errors: [], modules: [], jobs: [], outputs: [], previews: [],
    cleanup: { ok: false, error: 'Studio state could not be checked.' },
  };
  await mkdir(out, { recursive: true });
  await mkdir(directory);
  await execute({ spec, directory, result, fixtureUploads: [] });
  result.outputChecks = outputChecks(spec.expectedOutputs, result.outputs);
  result.timeMs = Math.round(performance.now() - started);
  await writeJson(join(directory, 'result.json'), result);
  if (turns.some(turn => turn.status !== 'ok') || result.errors.length) process.exitCode = 1;
}

if (process.argv.length !== 3) throw new Error('Usage: node development/craft-e2e/run-case.mjs <case.json>');
await main(process.argv[2]);
