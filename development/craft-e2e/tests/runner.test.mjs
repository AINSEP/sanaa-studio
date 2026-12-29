// The runner against a real Studio with a scripted model at the seat. No AI, engine downloads, sandbox or launcher.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readCase } from '../lib/cases.mjs';
import { generateFixture } from '../lib/fixtures.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tinyPath = join(root, 'tests/cases/tiny-poster.json');

async function temporary(context) {
  const directory = await mkdtemp(join(tmpdir(), 'craft-test-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

/** Starts the runner on the test case and waits for its seat. */
async function startRunner(context, env = {}) {
  const out = await mkdtemp(join(tmpdir(), 'craft-test-'));
  let seat;
  const child = spawn(process.execPath, [join(root, 'run-case.mjs'), tinyPath], {
    env: { ...process.env, HOME: out, USERPROFILE: out, CRAFT_E2E_OUT: out, CRAFT_E2E_ENGINES: join(out, 'engines'), CRAFT_E2E_PAGE: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'], timeout: 90_000,
  });
  const exit = once(child, 'exit');
  context.after(async () => {
    // The runner can still write to the seat and output until it finishes shutting down.
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await exit;
    } finally {
      try {
        if (seat) await rm(seat, { recursive: true, force: true });
      } finally {
        await rm(out, { recursive: true, force: true });
      }
    }
  });
  const [line] = await once(createInterface({ input: child.stdout }), 'line');
  seat = /^SEAT (.+)$/.exec(line)[1];
  const directory = join(out, 'tiny-poster');
  const result = async () => {
    const [code] = await exit;
    return { code, ...JSON.parse(await readFile(join(directory, 'result.json'), 'utf8')) };
  };
  return { child, seat, directory, result };
}

function sit(seat, args = [], input = '') {
  return new Promise(resolve => {
    const child = execFile(process.execPath, [join(seat, 'seat.mjs'), ...args], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => resolve(stdout));
    child.stdin.end(input);
  });
}

const run = (seat, toolId, input) => sit(seat, ['tool', 'execute_delegated_tool'], JSON.stringify({ toolId, input }));

/** Turn one: import the chart and place it, with one unsendable and one deliberately bad call on the way. */
async function compose(seat, ids) {
  const first = await sit(seat);
  assert.match(first, /=== System ===[\s\S]*--- execute_delegated_tool ---[\s\S]*Input schema:[\s\S]*=== User ===/);
  assert.match(await sit(seat, ['tool', 'search_tools'], '{'), /not valid JSON/);
  const uploadId = /uploadId ([0-9a-f-]{36})/.exec(first)[1];
  await run(seat, 'asset.import', { id: ids.asset, uploadId, name: 'chart.png', folderId: null });
  await run(seat, 'canvas.document.create', { id: ids.document, pageId: ids.page, artboardId: ids.artboard, name: 'Poster', preset: 'instagram-square' });
  await run(seat, 'canvas.layer.add', { documentId: ids.document, artboardId: ids.artboard, revision: 0, layer: {
    id: ids.layer, name: 'Chart', parentId: null, rotation: 0, bounds: { x: 0.1, y: 0.2, width: 0.8, height: 0.45 },
    content: { kind: 'image', assetId: ids.asset } } });
  const preview = await run(seat, 'canvas.artboard.preview', { documentId: ids.document, artboardId: ids.artboard });
  const image = /\[image saved to (.+)\]/.exec(preview)?.[1];
  assert.ok(image && (await stat(image)).size > 0, preview.slice(0, 500));
  assert.match(await run(seat, 'canvas.export.png', {}), /isError: the call failed/);
  const second = await sit(seat, ['say'], 'The chart is on a new artwork.');
  assert.match(second, /=== User ===\nExport the artwork as a PNG\./);
  assert.doesNotMatch(second, /=== System ===|Previous Studio conversation/);
}

test('every case is valid, has its own id and uses fixtures that can be made', async context => {
  const cases = join(root, 'cases');
  const paths = [...(await readdir(cases)).filter(name => name.endsWith('.json')).map(name => join(cases, name)), tinyPath];
  const specs = await Promise.all(paths.map(readCase));
  assert.equal(new Set(specs.map(spec => spec.id)).size, specs.length);
  const directory = await temporary(context);
  const names = [...new Set(specs.flatMap(spec => spec.fixtures ?? []))];
  await Promise.all(names.map(async name => assert.ok((await stat(await generateFixture(name, directory))).size > 0, name)));
});

test('a scripted model plays a case through the seat', async context => {
  const { seat, directory, result: finished } = await startRunner(context);
  const ids = Object.fromEntries(['asset', 'document', 'page', 'artboard', 'layer', 'png'].map(key => [key, randomUUID()]));
  await compose(seat, ids);
  await run(seat, 'canvas.export.png', { documentId: ids.document, artboardId: ids.artboard, id: ids.png });
  assert.match(await sit(seat, ['say'], 'Exported.'), /CONVERSATION OVER/);
  const result = await finished();
  assert.equal(result.code, 0, JSON.stringify(result.errors));
  assert.deepEqual(result.turns.map(turn => turn.status), ['ok', 'ok']);
  const calls = result.turns.flatMap(turn => turn.calls);
  assert.deepEqual([calls.length, calls.filter(call => call.isError).length], [6, 1]);
  assert.equal(result.outputChecks[0].present, true);
  const png = await readFile(join(directory, result.outputs[0].path));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.ok(png.length > 1000);
  assert.deepEqual(result.imports.map(row => [row.name, row.unchanged]), [['chart.png', true]]);
  assert.match(await readFile(join(directory, 'transcript.md'), 'utf8'), /Result \(FAILED\)/);
  const spec = await readCase(tinyPath);
  const seen = await Promise.all((await readdir(seat)).map(async name => name + await readFile(join(seat, name), 'latin1')));
  for (const secret of [spec.id, spec.intent, ...spec.judgeCriteria, ...spec.expectedOutputs[0].checks, basename(directory)]) {
    assert.ok(!seen.join('\n').includes(secret), 'The seat shows: ' + secret);
  }
});

test('a model that never answers fails the turn and leaves no Studio behind', async context => {
  const { seat, directory, result: finished } = await startRunner(context, { CRAFT_E2E_TURN_MS: '3000' });
  const result = await finished();
  assert.equal(result.code, 1);
  assert.deepEqual(result.turns.map(turn => turn.status), ['failed', 'not_run']);
  assert.match(result.turns[0].errors[0].message, /longer than 3 seconds/);
  const url = /^SANAA_READY (\S+)$/m.exec(await readFile(join(directory, 'studio.log'), 'utf8'))[1];
  await assert.rejects(fetch(url + '/api/health', { signal: AbortSignal.timeout(2000) }));
  // A model arriving late is told what happened and never waits.
  const late = [await sit(seat), await sit(seat), await sit(seat)].join('');
  assert.match(late, /ended early[\s\S]*CONVERSATION OVER/);
});

test('an unfinished case keeps its output until the runner has exited', async context => {
  let directory;
  let seat;
  let outputPresentAtExit;
  await context.test('end the fixture while the runner is still active', async active => {
    const runner = await startRunner(active);
    ({ directory, seat } = runner);
    runner.child.once('exit', () => { outputPresentAtExit = existsSync(directory); });
  });
  assert.equal(outputPresentAtExit, true);
  await assert.rejects(stat(dirname(directory)), { code: 'ENOENT' });
  await assert.rejects(stat(seat), { code: 'ENOENT' });
});
