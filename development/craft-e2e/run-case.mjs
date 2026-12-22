import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readCase } from './lib/cases.mjs';
import { saveEngines, seedEngines } from './lib/engines.mjs';
import { describe, out, writeJson } from './lib/files.mjs';
import { stageFixtures, userMessage } from './lib/fixtures.mjs';
import { closeOnSignal, studioHost } from './lib/host.mjs';
import { caseJobs, finishJobs } from './lib/jobs.mjs';
import { activateModules } from './lib/modules.mjs';
import { collectOutputs, outputChecks } from './lib/outputs.mjs';
import { openPage } from './lib/page.mjs';
import { createSeat } from './lib/seat-host.mjs';
import { added, snapshot } from './lib/state.mjs';
import { transcript } from './lib/transcript.mjs';
import { runTurn } from './lib/turn.mjs';

async function executeTurns(run) {
  const { studio, spec, result } = run;
  const conversation = await studio.call('chat.conversation.create');
  const uploads = run.fixtureUploads;
  const directory = join(run.directory, 'fixtures');
  await stageFixtures(studio, { names: spec.fixtures ?? [], directory, uploads, mayRefuse: Boolean(spec.cannot) });
  for (const record of result.turns) {
    record.message = userMessage(record.message, record.number === 1 ? uploads : []);
    const input = { conversationId: conversation.id, message: record.message };
    await runTurn({ studio, driverDir: run.driverDir, seat: run.seat, input, record, approve: !spec.decline });
    if (record.status !== 'ok') break;
  }
}

async function trackJobs({ studio, baseline, result }) {
  const after = await snapshot(studio);
  result.jobs = await finishJobs(studio, caseJobs(result.turns, added(baseline.videoJobs, after.videoJobs)));
}

async function stage(run, name, action) {
  try { await action(); }
  catch (error) { run.result.errors.push({ stage: name, message: describe(error) }); }
}

/** Studio, the case's modules and the starting inventory. A case without them is not worth a model's time. */
async function prepare(run, host) {
  const { engines } = run.spec;
  const { studio, data, driverDir } = await host.start(folder => seedEngines(folder, engines));
  Object.assign(run, { studio, driverDir });
  run.result.modules = await activateModules(studio, engines);
  await saveEngines(data);
  run.closePage = await openPage(studio.baseUrl);
  run.result.studioWindow = Boolean(run.closePage);
  run.baseline = await snapshot(studio);
}

async function execute(run, host) {
  await stage(run, 'studio', () => prepare(run, host));
  if (!run.baseline) return;
  await stage(run, 'conversation', () => executeTurns(run));
  await run.seat.over();
  await stage(run, 'jobs', () => trackJobs(run));
  await stage(run, 'outputs', () => collectOutputs(run));
}

function newResult({ id, intent, engines, judgeCriteria, cannot, note, turns }) {
  return {
    id, intent, engines, judgeCriteria, cannot, note, studioWindow: false,
    turns: turns.map((message, index) => ({
      number: index + 1, message, status: 'not_run', text: '', calls: [], approvals: [], events: [], errors: [], timeMs: null,
    })),
    errors: [], modules: [], jobs: [], outputs: [], imports: [], previews: [],
  };
}

async function main(path) {
  const spec = await readCase(path);
  const directory = join(out, spec.id);
  const started = performance.now();
  await mkdir(out, { recursive: true });
  await mkdir(directory);
  const seat = await createSeat(join(directory, 'driver'));
  const host = studioHost({ logPath: join(directory, 'studio.log') });
  const result = newResult(spec);
  const run = { spec, directory, result, seat, fixtureUploads: [] };
  const close = async () => { await seat.over(); await run.closePage?.(); await host.close(); };
  closeOnSignal(close);
  process.stdout.write('SEAT ' + seat.directory + '\n');
  try { await execute(run, host); }
  finally { await close(); }
  result.outputChecks = outputChecks(spec.expectedOutputs, result.outputs);
  result.timeMs = Math.round(performance.now() - started);
  await writeJson(join(directory, 'result.json'), result);
  await writeFile(join(directory, 'transcript.md'), transcript(result), { mode: 0o600 });
  if (result.turns.some(turn => turn.status !== 'ok') || result.errors.length) process.exitCode = 1;
}

if (process.argv.length !== 3) throw new Error('Usage: node development/craft-e2e/run-case.mjs <case.json>');
await main(process.argv[2]);
