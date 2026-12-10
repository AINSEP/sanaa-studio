import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { pngBytes } from '@sanaa/photocraft/testing';
import { createPhotocraftEngine } from '../src/adapters/photocraft/engine.js';
import { gone, jpegBytes, waitForPid, webpBytes, writeStandIn, type McpMode } from './fixtures/photocraft.js';

const posixOnly = { skip: process.platform === 'win32' };
type Engine = ReturnType<typeof createPhotocraftEngine>;
type Request = Parameters<Engine['runAny']>[0];
type Context = { bin: string; staging: string; library: string; engine: Engine; run(extra?: Partial<Request>): ReturnType<Engine['runAny']> };

/** A data root with a 40 × 30 Library PNG, a job staging folder and a stand-in whose headless mode behaves as `mode`. */
async function withHeadless(mode: McpMode, work: (context: Context) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-photocraft-headless-')));
  const bin = join(root, 'bin');
  const staging = join(root, 'work', 'modules', 'photocraft', 'job-1');
  const library = join(root, 'library-blob');
  await writeStandIn(join(bin, 'photocraft-cli'), { mcp: mode });
  await Promise.all([
    writeFile(join(bin, 'out.png'), pngBytes(24, 32)), writeFile(join(bin, 'out.jpg'), jpegBytes(24, 32)),
    writeFile(join(bin, 'out.webp'), webpBytes(24, 32)), writeFile(library, pngBytes(40, 30)), mkdir(staging, { recursive: true }),
  ]);
  const engine = createPhotocraftEngine({ root, windows: false, override: join(bin, 'photocraft-cli'), work: join(root, 'work') });
  const run = (extra: Partial<Request> = {}) => engine.runAny({
    source: { path: library, mime: 'image/png' }, output: join(staging, 'result.png'), steps, format: 'png', version: '0.24.5',
    signal: new AbortController().signal, progress: () => undefined, ...extra,
  });
  try { await work({ bin, staging, library, engine, run }); }
  finally { await rm(root, { recursive: true, force: true }); }
}
const steps = [{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }, { command: 'image.adjustments.invert', params: {} }];
const records = async (bin: string) => (await readFile(join(bin, 'mcp.log'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>);
const refusal = (code: string, pattern?: RegExp) => (error: unknown) => error instanceof Refusal && error.code === code && (!pattern || pattern.test(error.message));
const incident = (error: unknown) => error instanceof Error && !(error instanceof Refusal);

test('a headless job confines PhotoCraft to its staging, runs each step in order and exports document 0', posixOnly, () => withHeadless('ok', async ({ bin, staging, run }) => {
  const progress: number[] = [];
  assert.deepEqual(await run({ progress: value => progress.push(value) }), { width: 24, height: 32 });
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
}));

test('a command PhotoCraft refuses is an invalid_input refusal with its message, and staging is cleared', posixOnly, () => withHeadless('ok', async ({ staging, run }) => {
  await assert.rejects(run({ steps: [steps[0]!, { command: 'refuse.me', params: {} }] }), refusal('invalid_input', /^Step 2 \(refuse\.me\): automation command refuse\.me uses ambient filesystem paths/));
  assert.deepEqual(await readdir(staging), []);
}));

const broken = { crash: 'exits early', garbage: 'prints a line that is not JSON', format: 'exports the wrong format' } as const;
for (const mode of ['crash', 'garbage', 'format'] as const) {
  test('headless mode that ' + broken[mode] + ' is an incident, and staging is cleared', posixOnly, () => withHeadless(mode, async ({ staging, run }) => {
    await assert.rejects(run(), incident);
    assert.deepEqual(await readdir(staging), []);
  }));
}

test('a different running engine version refuses as unavailable before any command runs', posixOnly, () => withHeadless('version', async ({ bin, run }) => {
  await assert.rejects(run(), refusal('unavailable', /0\.24\.9/));
  assert.ok(!(await records(bin)).some(message => message.method === 'tools/call'));
}));

test('a program that lingers after its input closes is stopped, and the export still counts', posixOnly, () => withHeadless('linger', async ({ bin, staging, run }) => {
  assert.deepEqual(await run(), { width: 24, height: 32 });
  await gone(await waitForPid(join(bin, 'mcp.pid')));
  assert.deepEqual(await readdir(staging), ['result.png']);
}));

test('server notifications are ignored, a ping is answered and an unknown server request gets method not found', posixOnly, () => withHeadless('chatty', async ({ bin, run }) => {
  assert.deepEqual(await run(), { width: 24, height: 32 }, 'An initialize reply with error: null is a success.');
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

test('aborting a hung headless job stops the program and clears staging', posixOnly, () => withHeadless('hang', async ({ bin, staging, run }) => {
  const controller = new AbortController();
  const job = run({ signal: controller.signal });
  const pid = await waitForPid(join(bin, 'mcp.pid'));
  controller.abort(new Error('cancelled'));
  await assert.rejects(job, /cancelled/);
  await gone(pid);
  assert.deepEqual(await readdir(staging), []);
}));

const real = process.env.SANAA_PHOTOCRAFT_PATH;
test('the real photocraft-cli runs a catalog blur and refuses an ambient profile path', { skip: !real || process.platform === 'win32' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-photocraft-real-'));
  try {
    const engine = createPhotocraftEngine({ root, windows: false, override: real, work: join(root, 'work') });
    const status = await engine.status(new AbortController().signal);
    assert.ok(status.ready, JSON.stringify(status));
    const library = join(root, 'library-blob');
    await writeFile(library, pngBytes(40, 30));
    const request = (folder: string, extra: Partial<Request>) => mkdir(join(root, folder), { recursive: true }).then(() => engine.runAny({
      source: { path: library, mime: 'image/png' }, output: join(root, folder, 'result.png'), steps, format: 'png', version: status.engine.version,
      signal: new AbortController().signal, progress: () => undefined, ...extra,
    }));
    assert.deepEqual(await request('one', {}), { width: 40, height: 30 });
    await assert.rejects(request('two', { steps: [{ command: 'image.mode.rgb', params: { profile: '/etc/hosts' } }] }), refusal('invalid_input', /ambient filesystem paths/));
    await assert.rejects(request('three', { steps: [{ command: 'filter.blur.gaussianBlur', params: { bogus: 1 } }] }), refusal('invalid_input', /unknown parameter/));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
