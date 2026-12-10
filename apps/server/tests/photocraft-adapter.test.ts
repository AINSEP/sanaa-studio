import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { pngBytes } from '@sanaa/photocraft/testing';
import type { Step } from '../src/adapters/photocraft/arguments.js';
import { createPhotocraftEngine } from '../src/adapters/photocraft/engine.js';
import { gone, jpegBytes, waitForPid, webpBytes, writeStandIn, type StandIn } from './fixtures/photocraft.js';

const posixOnly = { skip: process.platform === 'win32' };
type Engine = ReturnType<typeof createPhotocraftEngine>;
type Context = { root: string; bin: string; program: string; staging: string; library: string; engine: Engine };

/** A data root with a 40 × 30 Library PNG, a job staging folder and a stand-in program set as the override. */
async function withEngine(standIn: StandIn, work: (context: Context) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-photocraft-adapter-'));
  const bin = join(root, 'bin');
  const program = join(bin, 'photocraft-cli');
  const staging = join(root, 'work', 'modules', 'photocraft', 'job-1');
  const library = join(root, 'library-blob');
  await writeStandIn(program, standIn);
  await Promise.all([
    writeFile(join(bin, 'out.png'), pngBytes(24, 32)), writeFile(join(bin, 'out.jpg'), jpegBytes(24, 32)),
    writeFile(join(bin, 'out.webp'), webpBytes(24, 32)), writeFile(library, pngBytes(40, 30)), mkdir(staging, { recursive: true }),
  ]);
  const engine = createPhotocraftEngine({ root, windows: false, override: program, work: join(root, 'work') });
  try { await work({ root, bin, program, staging, library, engine }); }
  finally { await rm(root, { recursive: true, force: true }); }
}
const signal = () => new AbortController().signal;
const steps: Step[] = [
  { command: 'image.adjustments.brightnessContrast', params: { brightness: 10, contrast: 0 } },
  { command: 'image.imageSize', params: { width: 24, height: 32 } },
];
const lines = async (path: string) => (await readFile(path, 'utf8').catch(() => '')).split('\n').filter(Boolean);
const refusal = (code: string, pattern?: RegExp) => (error: unknown) => error instanceof Refusal && error.code === code && (!pattern || pattern.test(error.message));
const incident = (error: unknown) => error instanceof Error && !(error instanceof Refusal);
const runOf = (context: Context, extra: Partial<Parameters<Engine['run']>[0]> = {}) => context.engine.run({
  source: { path: context.library, mime: 'image/png' }, output: join(context.staging, 'result.png'), steps, format: 'png', signal: signal(), progress: () => undefined, ...extra,
});

test('discovery uses the data-folder program, never PATH, and explains how to install when it is missing', posixOnly, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-photocraft-discovery-'));
  try {
    const engine = createPhotocraftEngine({ root, windows: false, work: join(root, 'work') });
    const missing = engine.presence();
    assert.ok(!missing.ok && /engines\/photocraft\/0\.24\.5\//.test(missing.message) && /SANAA_PHOTOCRAFT_PATH/.test(missing.message));
    const status = await engine.status(signal());
    assert.ok(!status.ready && status.message === missing.message);
    const source = { path: join(root, 'none.png'), mime: 'image/png' };
    await assert.rejects(engine.inspect({ source, signal: signal() }), refusal('unavailable', /not installed/));
    await assert.rejects(engine.run({ source, output: join(root, 'result.png'), steps, format: 'png', signal: signal(), progress: () => undefined }), refusal('unavailable'));
    await writeStandIn(join(root, 'engines', 'photocraft', '0.24.5', 'photocraft-cli'));
    assert.deepEqual(engine.presence(), { ok: true });
    assert.deepEqual(await engine.status(signal()), { ready: true, engine: { id: 'photocraft-cli', version: '0.24.5' } });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('SANAA_PHOTOCRAFT_PATH wins over the data folder and fails closed when it is relative, missing or not a file', posixOnly, () => withEngine({ version: 'photocraft-cli 0.24.9' }, async ({ root, bin, engine }) => {
  await writeStandIn(join(root, 'engines', 'photocraft', '0.24.5', 'photocraft-cli'));
  assert.deepEqual(await engine.status(signal()), { ready: true, engine: { id: 'photocraft-cli', version: '0.24.9' } });
  const at = (override: string) => createPhotocraftEngine({ root, windows: false, override, work: join(root, 'work') });
  for (const [override, message] of [['photocraft-cli', /absolute path/], [join(bin, 'missing'), /SANAA_PHOTOCRAFT_PATH/], [bin, /not a file/]] as const) {
    const engine = at(override);
    const present = engine.presence();
    assert.ok(!present.ok && message.test(present.message), override);
    const status = await engine.status(signal());
    assert.ok(!status.ready && message.test(status.message), override);
  }
}));

test('only photocraft-cli 0.24.5 up to, not including, 0.25 is accepted', posixOnly, () => withEngine({}, async ({ root, program }) => {
  const outputs = {
    'photocraft-cli 0.24.5 (abc 2026-01-01)': '0.24.5', 'photocraft-cli 0.24.12': '0.24.12',
    'photocraft-cli 0.24.4 (abc)': undefined, 'photocraft-cli 0.25.0': undefined, 'photocraft-cli 1.24.5': undefined,
    'photocraft-cli 0.24.5-beta': undefined, 'otherprogram 0.24.5': undefined, '': undefined,
  };
  for (const [version, accepted] of Object.entries(outputs)) {
    await writeStandIn(program, { version });
    const status = await createPhotocraftEngine({ root, windows: false, override: program, work: join(root, 'work') }).status(signal());
    if (accepted) assert.deepEqual(status, { ready: true, engine: { id: 'photocraft-cli', version: accepted } }, version);
    else assert.ok(!status.ready, version);
  }
}));

test('a verified program is cached until the file changes, and concurrent checks share one launch', posixOnly, () => withEngine({}, async ({ bin, program, engine }) => {
  const versions = async () => (await lines(join(bin, 'launches.log'))).filter(line => line === '--version').length;
  await Promise.all([engine.status(signal()), engine.status(signal()), engine.status(signal())]);
  await engine.status(signal());
  assert.equal(await versions(), 1);
  await writeStandIn(program, { version: 'photocraft-cli 0.24.10' });
  assert.deepEqual(await engine.status(signal()), { ready: true, engine: { id: 'photocraft-cli', version: '0.24.10' } });
  assert.equal(await versions(), 2);
  await chmod(program, 0o700);
  await engine.status(signal());
  assert.equal(await versions(), 3);
  await chmod(program, 0o644);
  const status = await engine.status(signal());
  assert.ok(!status.ready && /not executable/.test(status.message));
  assert.ok(!engine.presence().ok);
}));

test('a run passes exact arguments, writes only the requested output, reports progress and clears its staging', posixOnly, () => withEngine({}, async context => {
  const values: number[] = [];
  const output = join(context.staging, 'result.jpeg');
  const size = await runOf(context, { output, format: 'jpeg', quality: 80, progress: value => values.push(value) });
  assert.deepEqual(size, { width: 24, height: 32 });
  assert.deepEqual(await lines(join(context.bin, 'argv.log')), [
    'run', join(context.staging, 'source.png'),
    '--cmd', 'image.adjustments.brightnessContrast', '--params', '{"brightness":10,"contrast":0}',
    '--cmd', 'image.imageSize', '--params', '{"width":24,"height":32}',
    '--out', output, '--format', 'jpg', '--quality', '80', '--no-gpu',
  ]);
  assert.deepEqual(await lines(join(context.bin, 'env.log')), [join(context.staging, 'tmp')]);
  assert.deepEqual(values, [1 / 3, 2 / 3]);
  assert.deepEqual(await readdir(context.staging), ['result.jpeg']);
}));

test('a refused edit is a refusal; an unexplained exit or a crash is an incident; staging is cleared either way', posixOnly, async () => {
  const cases: [string, (error: unknown) => boolean][] = [
    ['printf "error: codec: unrecognized image format\\n" >&2; exit 1', refusal('invalid_input', /could not apply this edit/)],
    ['printf "thread main panicked\\n" >&2; exit 101', incident],
    ['kill -9 $$', incident],
  ];
  for (const [run, expected] of cases) {
    await withEngine({ run }, async context => {
      await assert.rejects(runOf(context), expected, run);
      assert.deepEqual(await readdir(context.staging), []);
    });
  }
});

test('aborting a run stops the program and its children before staging is cleared', posixOnly, () => withEngine({}, async context => {
  const pidFile = join(context.bin, 'child.pid');
  await writeStandIn(context.program, { run: "trap '' TERM; /bin/sleep 30 & printf \"%s\" $! > '" + pidFile + "'; wait" });
  const controller = new AbortController();
  const running = runOf(context, { signal: controller.signal });
  const pid = await waitForPid(pidFile);
  controller.abort(new Error('Cancelled by the owner.'));
  await assert.rejects(running, /Cancelled by the owner/);
  await gone(pid);
  assert.deepEqual(await readdir(context.staging), []);
}));

test('output must be a regular file in the requested format within the size limits', posixOnly, () => withEngine({}, async context => {
  await writeFile(join(context.bin, 'wide.png'), pngBytes(8193, 1));
  await writeFile(join(context.bin, 'large.png'), pngBytes(1, 1));
  await truncate(join(context.bin, 'large.png'), 256 * 1024 * 1024 + 1);
  const cases: [string, (error: unknown) => boolean][] = [
    [': > "$out"', incident],
    ['/bin/ln -s "$dir/out.png" "$out"', incident],
    ['/bin/cp "$dir/out.jpg" "$out"', incident],
    ['/bin/cp "$dir/wide.png" "$out"', refusal('invalid_input', /8192 pixels/)],
    ['/bin/ln "$dir/large.png" "$out"', refusal('invalid_input', /256 MB/)],
  ];
  for (const [run, expected] of cases) {
    await writeStandIn(context.program, { run });
    await assert.rejects(runOf(context), expected, run);
    await rm(join(context.staging, 'result.png'), { force: true });
  }
}));

test('sources outside the allow-list, mislabelled or over 32 megapixels are refused before the program runs', posixOnly, () => withEngine({}, async context => {
  const huge = pngBytes(1, 1);
  huge.writeUInt32BE(6000, 16);
  huge.writeUInt32BE(6000, 20);
  await writeFile(join(context.root, 'huge-blob'), huge);
  const runs = async () => (await lines(join(context.bin, 'launches.log'))).filter(line => line === 'run').length;
  await assert.rejects(runOf(context, { source: { path: context.library, mime: 'image/gif' } }), refusal('invalid_input', /PNG, JPEG and WebP/));
  await assert.rejects(runOf(context, { source: { path: context.library, mime: 'image/jpeg' } }), refusal('invalid_input', /does not match/));
  await assert.rejects(runOf(context, { source: { path: join(context.root, 'huge-blob'), mime: 'image/png' } }), refusal('invalid_input', /32 megapixels/));
  assert.equal(await runs(), 0);
  assert.deepEqual(await readdir(context.staging), []);
}));

test('an inspection aborted while it waits for a slot leaves the queue without launching', posixOnly, () => withEngine({}, async context => {
  const source = { path: context.library, mime: 'image/png' };
  const log = join(context.bin, 'inspect.log');
  await writeStandIn(context.program, { info: "printf 'start\\n' >> '" + log + "'; /bin/sleep 1; printf '{\"width\":30,\"height\":40}\\n'" });
  let finished = 0;
  const holding = [1, 2].map(() => context.engine.inspect({ source, signal: signal() }).then(size => { finished += 1; return size; }));
  for (let attempt = 0; attempt < 300 && (await lines(log)).length < 2; attempt += 1) await new Promise(resolve => setTimeout(resolve, 10));
  const controller = new AbortController();
  const queued = context.engine.inspect({ source, signal: controller.signal });
  controller.abort(new Error('The owner moved on.'));
  await assert.rejects(queued, /The owner moved on/);
  assert.equal(finished, 0, 'The queued call left before either slot was freed.');
  await assert.rejects(context.engine.inspect({ source, signal: AbortSignal.abort(new Error('Already gone.')) }), /Already gone/);
  assert.deepEqual(await Promise.all(holding), [{ width: 30, height: 40 }, { width: 30, height: 40 }]);
  assert.equal((await lines(join(context.bin, 'launches.log'))).filter(line => line === 'info').length, 2);
  assert.deepEqual(await readdir(join(context.root, 'work', 'photocraft')), []);
}));

test('inspect reads a private copy, reports the engine size, runs at most two at once and leaves nothing behind', posixOnly, () => withEngine({}, async context => {
  const source = { path: context.library, mime: 'image/png' };
  assert.deepEqual(await context.engine.inspect({ source, signal: signal() }), { width: 30, height: 40 });
  const argv = await lines(join(context.bin, 'argv.log'));
  assert.deepEqual(argv.slice(0, 2), ['info', '--compact']);
  assert.equal(basename(argv[2]!), 'source.png');
  assert.equal(dirname(dirname(argv[2]!)), join(context.root, 'work', 'photocraft'));
  const log = join(context.bin, 'inspect.log');
  await writeStandIn(context.program, { info: "printf 'start\\n' >> '" + log + "'; /bin/sleep 0.2; printf 'end\\n' >> '" + log + "'; printf '{\"width\":30,\"height\":40}\\n'" });
  await Promise.all(Array.from({ length: 4 }, () => context.engine.inspect({ source, signal: signal() })));
  let running = 0;
  let most = 0;
  for (const line of await lines(log)) most = Math.max(most, running += line === 'start' ? 1 : -1);
  assert.equal(most, 2);
  await writeStandIn(context.program, { info: "printf '{\"format\":\"png\"}\\n'" });
  await assert.rejects(context.engine.inspect({ source, signal: signal() }), incident);
  assert.deepEqual(await readdir(join(context.root, 'work', 'photocraft')), []);
}));
