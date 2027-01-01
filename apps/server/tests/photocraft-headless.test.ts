import { photocraftRelease } from '@sanaa/photocraft';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { pngBytes } from '@sanaa/photocraft/testing';
import { createPhotocraftEngine } from '../src/adapters/photocraft/engine.js';
import type { GuardLimits, MemoryWatch } from '../src/adapters/craft/guards.js';
import type { Confinement } from '../src/adapters/craft/confined.js';
import { macSandbox, unconfined } from '../src/adapters/craft/sandbox.js';
import { gone, jpegBytes, launcher, pastVersion, waitForPid, webpBytes, writeStandIn, type McpMode } from './fixtures/photocraft.js';

const posixOnly = { skip: process.platform === 'win32' };
type Engine = ReturnType<typeof createPhotocraftEngine>;
type Request = Parameters<Engine['runAny']>[0];
type Context = { root: string; bin: string; staging: string; library: string; engine: Engine; run(extra?: Partial<Request>): ReturnType<Engine['runAny']> };

/** No watch: tests that need one pass their own. */
const quiet: MemoryWatch = () => undefined;
const roomy: GuardLimits = { memoryBytes: 64 * 1024 ** 3, diskBytes: 64 * 1024 ** 3, tickMs: 20, diskEntries: 10_000 };

/**
 * A data root with a 40 × 30 Library PNG, a job staging folder and a stand-in whose headless mode behaves as `mode`. The
 * stand-in logs beside itself, outside the job, so it runs unconfined unless a test passes its own sandbox.
 */
async function withHeadless(mode: McpMode, work: (context: Context) => Promise<void>, confinement: Partial<Confinement> = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-photocraft-headless-')));
  const bin = join(root, 'bin');
  const staging = join(root, 'work', 'modules', 'photocraft', 'job-1');
  const library = join(root, 'library-blob');
  await writeStandIn(join(bin, 'photocraft-cli'), { mcp: mode });
  await Promise.all([
    writeFile(join(bin, 'out.png'), pngBytes(24, 32)), writeFile(join(bin, 'out.jpg'), jpegBytes(24, 32)),
    writeFile(join(bin, 'out.webp'), webpBytes(24, 32)), writeFile(library, pngBytes(40, 30)), mkdir(staging, { recursive: true }),
  ]);
  const engine = createPhotocraftEngine({
    root, release: photocraftRelease, platform: 'darwin', override: join(bin, 'photocraft-cli'), work: join(root, 'work'),
    confinement: { sandbox: unconfined(), memory: quiet, limits: roomy, ...confinement },
  });
  const run = (extra: Partial<Request> = {}) => engine.runAny({
    source: { path: library, mime: 'image/png' }, output: join(staging, 'result.png'), steps, format: 'png',
    signal: new AbortController().signal, progress: () => undefined, ...extra,
  });
  try { await work({ root, bin, staging, library, engine, run }); }
  finally { await rm(root, { recursive: true, force: true }); }
}
const steps = [{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }, { command: 'image.adjustments.invert', params: {} }];
const records = async (bin: string) => (await readFile(join(bin, 'mcp.log'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>);
const refusal = (code: string, pattern?: RegExp) => (error: unknown) => error instanceof Refusal && error.code === code && (!pattern || pattern.test(error.message));
const incident = (error: unknown) => error instanceof Error && !(error instanceof Refusal);
const size = async (job: ReturnType<Engine['runAny']>) => { const { width, height } = await job; return { width, height }; };
/** What the stand-in answers for one step, with the job's folders redacted. */
const answered = (command: string) => JSON.stringify({ ran: command, root: '<job>/in', home: '<job>/home' });

test('a headless job confines PhotoCraft to its staging, runs each step in order, exports document 0 and returns redacted step text', posixOnly, context => {
  // Node automatically propagates this runner variable even when spawn receives a clean env.
  // Coverage is already active here, and the external shell stand-in has no JavaScript to measure.
  const coverageDirectory = process.env.NODE_V8_COVERAGE;
  delete process.env.NODE_V8_COVERAGE;
  context.after(() => {
    if (coverageDirectory !== undefined) process.env.NODE_V8_COVERAGE = coverageDirectory;
  });
  return withHeadless('ok', verifyHeadlessJob);
});

async function verifyHeadlessJob({ bin, staging, run }: Context) {
  const progress: number[] = [];
  assert.deepEqual(await run({ progress: value => progress.push(value) }), { width: 24, height: 32, output: steps.map(step => answered(step.command)) });
  const [launch, ...messages] = await records(bin);
  assert.deepEqual(launch?.args, ['mcp', '--headless', '--no-gpu', '--automation-read-root', join(staging, 'in'), '--automation-write-root', join(staging, 'out')]);
  assert.equal(launch?.home, join(staging, 'home'));
  assert.equal(launch?.tmp, join(staging, 'home', 'tmp'));
  assert.equal(launch?.path, '');
  assert.equal(launch?.cwd, join(staging, 'home'), 'The root is already a real path, and home/ is gone after the job.');
  const home = join(staging, 'home');
  const tmp = join(home, 'tmp');
  const expected = {
    PATH: '', LANG: 'C', LC_ALL: 'C', HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'), TMPDIR: tmp, TEMP: tmp, TMP: tmp, XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'), XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local', 'state'),
  };
  const env = launch?.env as Record<string, string>;
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map(key => [key, env[key]])), expected, 'Every home, settings, cache and temporary folder variable points inside the job.');
  assert.deepEqual(Object.keys(env).filter(key => !(key in expected) && !['PWD', 'OLDPWD', 'SHLVL', '_', '__CF_USER_TEXT_ENCODING'].includes(key)), [], 'Nothing else is inherited; the shell stand-in may add its own.');
  const calls = messages.map(message => message.method === 'tools/call' ? (message.params as { name: string; arguments: unknown }) : message.method);
  assert.deepEqual(calls, [
    'initialize', 'notifications/initialized', { name: 'doc_open', arguments: { path: 'source.png' } },
    { name: 'command_run', arguments: { id: steps[0]!.command, params: steps[0]!.params } }, { name: 'command_run', arguments: { id: steps[1]!.command, params: steps[1]!.params } },
    { name: 'doc_export', arguments: { path: 'result.png', format: 'png', index: 0 } },
  ]);
  assert.deepEqual(progress, [1 / 3, 2 / 3]);
  assert.deepEqual(await readdir(staging), ['result.png'], 'Only the result is left; in/, out/ and home/ are removed.');
}

test('any command ID reaches the engine, and one it refuses is an invalid_input refusal with its message', posixOnly, () => withHeadless('ok', async ({ bin, staging, run }) => {
  const formerlyBlocked = [{ command: 'file.close', params: {} }, { command: 'prefs.set', params: { path: 'x', value: 1 } }];
  assert.deepEqual((await run({ steps: formerlyBlocked })).output, formerlyBlocked.map(step => answered(step.command)));
  await rm(join(staging, 'result.png'));
  await assert.rejects(run({ steps: [steps[0]!, { command: 'refuse.me', params: {} }] }), refusal('invalid_input', /^Step 2 \(refuse\.me\): automation command refuse\.me uses ambient filesystem paths/));
  const ran = (await records(bin)).filter(message => message.method === 'tools/call').map(message => (message.params as { arguments: { id?: string } }).arguments.id);
  assert.ok(ran.includes('file.close') && ran.includes('prefs.set') && ran.includes('refuse.me'));
  assert.deepEqual(await readdir(staging), []);
}));

const broken = { crash: 'exits early', garbage: 'prints a line that is not JSON', format: 'exports the wrong format' } as const;
for (const mode of ['crash', 'garbage', 'format'] as const) {
  test('headless mode that ' + broken[mode] + ' is an incident, and staging is cleared', posixOnly, () => withHeadless(mode, async ({ staging, run }) => {
    await assert.rejects(run(), incident);
    assert.deepEqual(await readdir(staging), []);
  }));
}

test('a program that lingers after its input closes is stopped, and the export still counts', posixOnly, () => withHeadless('linger', async ({ bin, staging, run }) => {
  assert.deepEqual(await size(run()), { width: 24, height: 32 });
  await gone(await waitForPid(join(bin, 'mcp.pid')));
  assert.deepEqual(await readdir(staging), ['result.png']);
}));

test('server notifications are ignored, a ping is answered and an unknown server request gets method not found', posixOnly, () => withHeadless('chatty', async ({ bin, run }) => {
  assert.deepEqual(await size(run()), { width: 24, height: 32 }, 'An initialize reply with error: null is a success.');
  const answers = (await records(bin)).filter(message => message.id === 'p1' || message.id === 'r1');
  assert.deepEqual(answers, [
    { jsonrpc: '2.0', id: 'p1', result: {} },
    { jsonrpc: '2.0', id: 'r1', error: { code: -32601, message: 'Method not found' } },
  ]);
}));

test('a JSON-RPC invalid-params error is an invalid_input refusal; any other JSON-RPC error is an incident with its code', posixOnly, () => withHeadless('rpcerror', async ({ staging, run }) => {
  await assert.rejects(run({ steps: [{ command: 'bad.params', params: {} }] }), refusal('invalid_input', /^Step 1 \(bad\.params\): unknown parameter bogus$/));
  await assert.rejects(run(), (error: unknown) => incident(error) && /-32000: engine fault/.test((error as Error).message));
  assert.deepEqual(await readdir(staging), []);
}));

test('a reply line over 2 MiB breaks the session as an incident before it is parsed', posixOnly, () => withHeadless('long', async ({ staging, run }) => {
  await assert.rejects(run(), (error: unknown) => incident(error) && /longer than/.test((error as Error).message));
  assert.deepEqual(await readdir(staging), []);
}));

test('a step whose reply is too long to read is refused with the step and what to do instead', posixOnly, () => withHeadless('longstep', async ({ staging, run }) => {
  await assert.rejects(run(), refusal('invalid_input', /^Step 1 \(filter\.blur\.gaussianBlur\): .*longer than 2097152 characters.*saved nothing.*export tool/));
  assert.deepEqual(await readdir(staging), []);
}));

test('a refused step names the job folder by its placeholder', posixOnly, () => withHeadless('ok', async ({ root, run }) => {
  await assert.rejects(run({ steps: [{ command: 'refuse.path', params: {} }] }), (error: unknown) =>
    refusal('invalid_input', /^Step 1 \(refuse\.path\): cannot read <job>\/in\/lut\.cube$/)(error) && !(error as Error).message.includes(root));
}));

test('headless mode must report a version that discovery also accepts', posixOnly, async () => {
  for (const version of ['0.24.5', '0.24.12', '0.24.6 (0000000 2026-01-01)']) await withHeadless(`version=${version}`, async ({ run }) => {
    assert.deepEqual(await size(run()), { width: 24, height: 32 }, version);
  });
  for (const version of ['0.24.4', '0.25.0', '0.24.6-beta', 'unknown']) await withHeadless(`version=${version}`, async ({ bin, staging, run }) => {
    await assert.rejects(run(), refusal('unavailable', /headless mode did not report a supported version/), version);
    assert.ok(!(await records(bin)).some(message => message.method === 'tools/call'), 'No command ran.');
    assert.deepEqual(await readdir(staging), []);
  });
});

test('aborting a hung headless job stops the program and clears staging', posixOnly, () => withHeadless('hang', async ({ bin, staging, run }) => {
  const controller = new AbortController();
  const job = run({ signal: controller.signal });
  const pid = await waitForPid(join(bin, 'mcp.pid'));
  controller.abort(new Error('cancelled'));
  await assert.rejects(job, /cancelled/);
  await gone(pid);
  assert.deepEqual(await readdir(staging), []);
}));

test('the memory watch is given the engine process, and a job over its memory budget is killed and refused', posixOnly, async () => {
  const watched: number[] = [];
  const stopped: number[] = [];
  let pidFile = '';
  // Report 5 GB once the stand-in has written its pid, so the test can find the process it killed.
  const memory: MemoryWatch = (pid, report, signal) => {
    watched.push(pid);
    const timer = setInterval(() => { void readFile(pidFile, 'utf8').then(() => report(5 * 1024 ** 3), () => report(1024)); }, 20);
    signal.addEventListener('abort', () => { stopped.push(pid); clearInterval(timer); }, { once: true });
  };
  await withHeadless('hang', async ({ bin, staging, run }) => {
    pidFile = join(bin, 'mcp.pid');
    await assert.rejects(run(), refusal('unavailable', /more memory than Sanaa allows for one job/));
    const pid = await waitForPid(join(bin, 'mcp.pid'));
    assert.deepEqual(watched.slice(1), [pid], 'The version check is watched first, then the job.');
    await gone(pid);
    assert.deepEqual(stopped, watched, 'Every watch stops with its launch.');
    assert.deepEqual(await readdir(staging), []);
  }, { memory, limits: { ...roomy, memoryBytes: 4 * 1024 ** 3 } });
});

test('memory under the budget lets the job finish', posixOnly, () => withHeadless('ok', async ({ run }) => {
  assert.deepEqual(await size(run()), { width: 24, height: 32 });
}, { memory: (_pid, report) => report(1024), limits: { ...roomy, memoryBytes: 4096 } }));

test('a job that writes more than its disk budget into its folders is killed and refused', posixOnly, () => withHeadless('disk', async ({ bin, staging, run }) => {
  await assert.rejects(run(), refusal('unavailable', /more disk space than Sanaa allows for one job/));
  await gone(await waitForPid(join(bin, 'mcp.pid')));
  assert.deepEqual(await readdir(staging), []);
}, { limits: { ...roomy, diskBytes: 1024 * 1024 } }));

test('a job runs through the sandbox launcher with a profile naming its own folders', posixOnly, async () => {
  await withHeadless('ok', async ({ root, bin, staging, run }) => {
    assert.deepEqual(await size(run()), { width: 24, height: 32 });
    const argv = (await readFile(join(root, 'launcher.log'), 'utf8')).split('\0');
    assert.equal(argv[0], '-p');
    const profile = argv[1]!;
    assert.equal(argv[2], join(bin, 'photocraft-cli'));
    assert.deepEqual(argv.slice(3, 5), ['mcp', '--headless']);
    assert.match(profile, /^\(version 1\)\n\(allow default\)\n\(deny network\*\)/);
    assert.ok(profile.includes('(allow file-write* (subpath "' + join(staging, 'out') + '") (subpath "' + join(staging, 'home') + '")'));
    assert.ok(profile.includes('(deny file-read* (subpath "' + await realpath(tmpdir()) + '") (subpath "/Users") (subpath "/private/var/folders") (subpath "/private/tmp") (subpath "/Volumes"))'), 'Reads under home, here the temporary folder holding the job, and shared roots are denied.');
    assert.ok(profile.includes('(allow file-read* (subpath "' + bin + '") (subpath "' + staging + '") (literal "'), 'The engine folder and the job stay readable.');
    assert.ok(profile.includes('(allow process-exec (literal "' + join(bin, 'photocraft-cli') + '"))'));
  }, { sandbox: macSandbox({ label: 'PhotoCraft', hidden: [], home: tmpdir(), launcher: await launcher('exec') }) });
});

test('a job is refused as unavailable, never run unconfined, when the sandbox is missing or refuses to start', posixOnly, async () => {
  for (const sandbox of [macSandbox({ label: 'PhotoCraft', hidden: [], launcher: join(tmpdir(), 'sanaa-no-such-sandbox-exec') }), macSandbox({ label: 'PhotoCraft', hidden: [], launcher: await launcher('refuse') })]) {
    // With `--version` unconfined, the engine is verified and the refusal comes from the job's own launch.
    await withHeadless('ok', async ({ bin, staging, run }) => {
      await assert.rejects(run(), refusal('unavailable', /runs only inside the macOS sandbox/));
      await assert.rejects(readFile(join(bin, 'mcp.log')), 'PhotoCraft never started.');
      assert.deepEqual(await readdir(staging), []);
    }, { sandbox: pastVersion(sandbox) });
  }
});

const real = process.env.SANAA_PHOTOCRAFT_PATH;
const realSkip = process.platform !== 'darwin' ? 'Requires macOS Seatbelt (sandbox-exec).' :
  !real && 'Requires SANAA_PHOTOCRAFT_PATH for the native macOS PhotoCraft CLI.';
test('the real photocraft-cli runs a blur in its sandbox and refuses an ambient profile path', { skip: realSkip }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-photocraft-real-'));
  try {
    const engine = createPhotocraftEngine({ root, release: photocraftRelease, platform: 'darwin', override: real, work: join(root, 'work') });
    const status = await engine.status(new AbortController().signal);
    assert.ok(status.ready, JSON.stringify(status));
    const library = join(root, 'library-blob');
    await writeFile(library, pngBytes(40, 30));
    const request = (folder: string, extra: Partial<Request>) => mkdir(join(root, folder), { recursive: true }).then(() => engine.runAny({
      source: { path: library, mime: 'image/png' }, output: join(root, folder, 'result.png'), steps, format: 'png',
      signal: new AbortController().signal, progress: () => undefined, ...extra,
    }));
    const done = await request('one', {});
    assert.deepEqual({ width: done.width, height: done.height }, { width: 40, height: 30 });
    assert.equal(done.output.length, 2);
    await assert.rejects(request('two', { steps: [{ command: 'image.mode.rgb', params: { profile: '/etc/hosts' } }] }), refusal('invalid_input', /ambient filesystem paths/));
    await assert.rejects(request('three', { steps: [{ command: 'filter.blur.gaussianBlur', params: { bogus: 1 } }] }), refusal('invalid_input', /unknown parameter/));
    await assert.rejects(request('four', { steps: [{ command: 'no.such.command', params: {} }] }), refusal('invalid_input', /unknown command/));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
