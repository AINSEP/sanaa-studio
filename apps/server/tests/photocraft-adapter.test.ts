import { photocraftRelease } from '@sanaa/photocraft';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { psdMime, Refusal } from '@sanaa/contracts';
import { pngBytes } from '@sanaa/photocraft/testing';
import type { Step } from '../src/adapters/photocraft/arguments.js';
import type { Confinement } from '../src/adapters/craft/confined.js';
import { createPhotocraftEngine } from '../src/adapters/photocraft/engine.js';
import type { GuardLimits, MemoryWatch } from '../src/adapters/craft/guards.js';
import { macSandbox, unconfined } from '../src/adapters/craft/sandbox.js';
import { gone, jpegBytes, launcher, pastVersion, psdBytes, waitForPid, webpBytes, writeStandIn, type StandIn } from './fixtures/photocraft.js';

const posixOnly = { skip: process.platform === 'win32' };
type Engine = ReturnType<typeof createPhotocraftEngine>;
type Context = { root: string; bin: string; program: string; staging: string; library: string; engine: Engine };

/** No memory watch and roomy budgets: tests that need either pass their own. */
const quiet: MemoryWatch = () => undefined;
const roomy: GuardLimits = { memoryBytes: 64 * 1024 ** 3, diskBytes: 64 * 1024 ** 3, tickMs: 20, diskEntries: 10_000 };
/** The stand-in logs beside itself, outside any job, so tests run it unconfined unless they pass their own sandbox. */
const open: Confinement = { sandbox: unconfined(), memory: quiet, limits: roomy };

/** A data root with a 40 × 30 Library PNG, a job staging folder and a stand-in program set as the override. */
async function withEngine(standIn: StandIn, work: (context: Context) => Promise<void>, confinement: Partial<Confinement> = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-photocraft-adapter-')));
  const bin = join(root, 'bin');
  const program = join(bin, 'photocraft-cli');
  const staging = join(root, 'work', 'modules', 'photocraft', 'job-1');
  const library = join(root, 'library-blob');
  await writeStandIn(program, standIn);
  await Promise.all([
    writeFile(join(bin, 'out.png'), pngBytes(24, 32)), writeFile(join(bin, 'out.jpg'), jpegBytes(24, 32)),
    writeFile(join(bin, 'out.webp'), webpBytes(24, 32)), writeFile(library, pngBytes(40, 30)), mkdir(staging, { recursive: true }),
  ]);
  const engine = createPhotocraftEngine({ root, release: photocraftRelease, platform: 'darwin', override: program, work: join(root, 'work'), confinement: { ...open, ...confinement } });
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
    const engine = createPhotocraftEngine({ root, release: photocraftRelease, platform: 'darwin', work: join(root, 'work'), confinement: open });
    const missing = engine.presence();
    assert.ok(!missing.ok && /engines\/photocraft\/0\.24\.6\//.test(missing.message) && /SANAA_PHOTOCRAFT_PATH/.test(missing.message));
    const status = await engine.status(signal());
    assert.ok(!status.ready && status.message === missing.message);
    const source = { path: join(root, 'none.png'), mime: 'image/png' };
    await assert.rejects(engine.inspect({ source, signal: signal() }), refusal('unavailable', /not installed/));
    await assert.rejects(engine.run({ source, output: join(root, 'result.png'), steps, format: 'png', signal: signal(), progress: () => undefined }), refusal('unavailable'));
    await writeStandIn(join(root, 'engines', 'photocraft', '0.24.6', 'photocraft-cli'));
    assert.deepEqual(engine.presence(), { ok: true });
    assert.deepEqual(await engine.status(signal()), { ready: true, engine: { id: 'photocraft-cli', version: '0.24.6' } });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('SANAA_PHOTOCRAFT_PATH wins over the data folder and fails closed when it is relative, missing or not a file', posixOnly, () => withEngine({ version: 'photocraft-cli 0.24.9' }, async ({ root, bin, engine }) => {
  await writeStandIn(join(root, 'engines', 'photocraft', '0.24.6', 'photocraft-cli'));
  assert.deepEqual(await engine.status(signal()), { ready: true, engine: { id: 'photocraft-cli', version: '0.24.9' } });
  const at = (override: string) => createPhotocraftEngine({ root, release: photocraftRelease, platform: 'darwin', override, work: join(root, 'work'), confinement: open });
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
    const status = await createPhotocraftEngine({ root, release: photocraftRelease, platform: 'darwin', override: program, work: join(root, 'work'), confinement: open }).status(signal());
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
  await writeFile(join(context.bin, 'wide.png'), pngBytes(16_385, 1));
  await writeFile(join(context.bin, 'large.png'), pngBytes(1, 1));
  await truncate(join(context.bin, 'large.png'), 1024 ** 3 + 1);
  const cases: [string, (error: unknown) => boolean][] = [
    [': > "$out"', incident],
    ['/bin/ln -s "$dir/out.png" "$out"', incident],
    ['/bin/cp "$dir/out.jpg" "$out"', incident],
    ['/bin/cp "$dir/wide.png" "$out"', refusal('invalid_input', /16384 pixels/)],
    ['/bin/ln "$dir/large.png" "$out"', refusal('invalid_input', /1 GiB/)],
  ];
  for (const [run, expected] of cases) {
    await writeStandIn(context.program, { run });
    await assert.rejects(runOf(context), expected, run);
    await rm(join(context.staging, 'result.png'), { force: true });
  }
}));

test('sources outside the allow-list, mislabelled or over 268 megapixels are refused before the program runs', posixOnly, () => withEngine({}, async context => {
  const huge = pngBytes(1, 1);
  huge.writeUInt32BE(20_000, 16);
  huge.writeUInt32BE(20_000, 20);
  await writeFile(join(context.root, 'huge-blob'), huge);
  const runs = async () => (await lines(join(context.bin, 'launches.log'))).filter(line => line === 'run').length;
  await assert.rejects(runOf(context, { source: { path: context.library, mime: 'image/gif' } }), refusal('invalid_input', /PNG, JPEG, WebP and PSD/));
  await assert.rejects(runOf(context, { source: { path: context.library, mime: 'image/jpeg' } }), refusal('invalid_input', /does not match/));
  await assert.rejects(runOf(context, { source: { path: join(context.root, 'huge-blob'), mime: 'image/png' } }), refusal('invalid_input', /268 megapixels/));
  assert.equal(await runs(), 0);
  assert.deepEqual(await readdir(context.staging), []);
}));

test('a source wider or taller than 16384 pixels is refused before any launch, whatever its type', posixOnly, () => withEngine({}, async context => {
  const cases: [string, Buffer][] = [
    ['image/png', pngBytes(16_385, 1)], ['image/jpeg', jpegBytes(1, 16_385)], ['image/webp', webpBytes(16_385, 1)], [psdMime, psdBytes(1, 16_385)],
  ];
  for (const [mime, bytes] of cases) {
    await writeFile(context.library, bytes);
    const source = { path: context.library, mime };
    const tooLarge = refusal('invalid_input', /16384 pixels a side/);
    await assert.rejects(runOf(context, { source }), tooLarge, mime);
    await assert.rejects(context.engine.inspect({ source, signal: signal() }), tooLarge, mime);
    await assert.rejects(context.engine.runAny({
      source, output: join(context.staging, 'result.png'), steps: [], format: 'png', signal: signal(), progress: () => undefined,
    }), tooLarge, mime);
  }
  const launched = await lines(join(context.bin, 'launches.log'));
  assert.ok(!launched.some(launch => ['run', 'info', 'mcp'].includes(launch)));
  assert.deepEqual(await readdir(context.staging), []);
}));

test('a PSD source is staged as source.psd and flattened to the requested format', posixOnly, () => withEngine({}, async context => {
  await writeFile(context.library, psdBytes(40, 30));
  const source = { path: context.library, mime: psdMime };
  assert.deepEqual(await context.engine.inspect({ source, signal: signal() }), { width: 30, height: 40 });
  await runOf(context, { source, steps: [] });
  assert.ok((await lines(join(context.bin, 'launches.log'))).includes('run'));
}));

test('a file named PSD without a matching header, or over 268 megapixels, is refused before the program runs', posixOnly, () => withEngine({}, async context => {
  const version = psdBytes(40, 30);
  version.writeUInt16BE(9, 4);
  const cases: [Buffer, RegExp][] = [
    [pngBytes(40, 30), /does not match/], [Buffer.from('8BPS'), /does not match/], [version, /does not match/],
    [psdBytes(0, 30), /does not match/], [psdBytes(20_000, 20_000), /268 megapixels/],
  ];
  for (const [bytes, message] of cases) {
    await writeFile(context.library, bytes);
    const source = { path: context.library, mime: psdMime };
    await assert.rejects(runOf(context, { source }), refusal('invalid_input', message));
    await assert.rejects(context.engine.inspect({ source, signal: signal() }), refusal('invalid_input', message));
  }
  const launched = await lines(join(context.bin, 'launches.log'));
  assert.ok(!launched.includes('run') && !launched.includes('info'));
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

/** The arguments the stand-in `sandbox-exec` received for the latest launch: `-p`, the profile, then the engine's own. */
const launched = async (root: string) => (await readFile(join(root, 'launcher.log'), 'utf8')).split('\0').slice(0, -1);
const devices = '(literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper"))';
const stub = async (kind: 'exec' | 'refuse') => macSandbox({ label: 'PhotoCraft', hidden: [], home: tmpdir(), launcher: await launcher(kind) });
const missing = () => macSandbox({ label: 'PhotoCraft', hidden: [], launcher: join(tmpdir(), 'sanaa-no-such-sandbox-exec') });

test('a typed edit, inspect and the version check each launch through the sandbox with a profile naming only their own folders', posixOnly, async () => {
  await withEngine({}, async context => {
    assert.equal((await context.engine.status(signal())).ready, true);
    const version = await launched(context.root);
    assert.deepEqual([version[0], ...version.slice(2)], ['-p', context.program, '--version']);
    assert.ok(version[1]!.includes('(allow file-write* ' + devices), 'The version check may write nowhere.');
    assert.match(version[1] ?? '', /\(deny file-read\*\)/);
    assert.ok(version[1]?.includes('(allow file-read* (subpath "' + context.bin + '") (literal "' + context.program + '"))'));

    assert.deepEqual(await runOf(context), { width: 24, height: 32 });
    const edit = await launched(context.root);
    assert.deepEqual(edit.slice(2, 4), [context.program, 'run']);
    assert.deepEqual(edit.slice(3), await lines(join(context.bin, 'argv.log')), 'The engine gets the same arguments as before.');
    assert.match(edit[1]!, /^\(version 1\)\n\(allow default\)\n\(deny network\*\)/);
    assert.ok(edit[1]!.includes('(allow file-write* (subpath "' + context.staging + '") ' + devices));
    assert.ok(edit[1]?.includes('(allow file-read* (subpath "' + context.bin + '") (subpath "' + context.staging + '") (literal "'));
    assert.ok(edit[1]!.includes('(allow process-exec (literal "' + context.program + '"))'));
    assert.deepEqual(await readdir(context.staging), ['result.png']);

    assert.deepEqual(await context.engine.inspect({ source: { path: context.library, mime: 'image/png' }, signal: signal() }), { width: 30, height: 40 });
    const inspect = await launched(context.root);
    assert.deepEqual(inspect.slice(2, 5), [context.program, 'info', '--compact']);
    const folder = dirname(inspect[5]!);
    assert.equal(dirname(folder), join(context.root, 'work', 'photocraft'));
    assert.ok(inspect[1]!.includes('(allow file-write* (subpath "' + folder + '") ' + devices));
    assert.ok(inspect[1]?.includes('(allow file-read* (subpath "' + context.bin + '") (subpath "' + folder + '") (literal "'));
  }, { sandbox: await stub('exec') });
});

test('with the sandbox missing or refusing, the engine is not ready and nothing runs unconfined', posixOnly, async () => {
  for (const sandbox of [missing(), await stub('refuse')]) {
    await withEngine({}, async context => {
      const status = await context.engine.status(signal());
      assert.equal(status.ready, false);
      assert.match(JSON.stringify(status), /runs only inside the macOS sandbox/);
      await assert.rejects(runOf(context), refusal('unavailable'));
      await assert.rejects(context.engine.inspect({ source: { path: context.library, mime: 'image/png' }, signal: signal() }), refusal('unavailable'));
      assert.deepEqual(await lines(join(context.bin, 'launches.log')), [], 'PhotoCraft never started.');
      assert.deepEqual(await readdir(context.staging), []);
    }, { sandbox });
  }
});

test('a typed edit and inspect are refused as unavailable, never run unconfined, when their own sandbox launch fails', posixOnly, async () => {
  for (const sandbox of [missing(), await stub('refuse')]) {
    // With `--version` unconfined, the engine is verified and each refusal comes from the launch under test.
    await withEngine({}, async context => {
      await assert.rejects(runOf(context), refusal('unavailable', /runs only inside the macOS sandbox/));
      await assert.rejects(context.engine.inspect({ source: { path: context.library, mime: 'image/png' }, signal: signal() }), refusal('unavailable', /runs only inside the macOS sandbox/));
      assert.deepEqual(await lines(join(context.bin, 'launches.log')), ['--version'], 'Only the version check ran.');
      assert.deepEqual(await readdir(context.staging), []);
      assert.deepEqual(await readdir(join(context.root, 'work', 'photocraft')), []);
    }, { sandbox: pastVersion(sandbox) });
  }
});

test('a typed edit over its memory budget is killed and refused', posixOnly, async () => {
  const watched: number[] = [];
  let pidFile = '';
  // Report 5 GB once the edit has written its pid, so the test can find the process it killed.
  const memory: MemoryWatch = (pid, report, stop) => {
    watched.push(pid);
    const timer = setInterval(() => { void readFile(pidFile, 'utf8').then(() => report(5 * 1024 ** 3), () => report(1024)); }, 20);
    stop.addEventListener('abort', () => clearInterval(timer), { once: true });
  };
  await withEngine({ run: 'printf "%s" "$$" > "$dir/run.pid"; exec /bin/sleep 30' }, async context => {
    pidFile = join(context.bin, 'run.pid');
    await assert.rejects(runOf(context), refusal('unavailable', /more memory than Sanaa allows for one job/));
    const pid = await waitForPid(pidFile);
    assert.ok(watched.includes(pid), 'The watch is given the edit\'s own process.');
    await gone(pid);
    assert.deepEqual(await readdir(context.staging), []);
  }, { memory, limits: { ...roomy, memoryBytes: 4 * 1024 ** 3 } });
});

test('a typed edit that writes more than its disk budget is killed and refused', posixOnly, () => withEngine({
  run: 'printf "%s" "$$" > "$dir/run.pid"; /bin/dd if=/dev/zero of="$TMPDIR/fill.bin" bs=1048576 count=3 2>/dev/null; exec /bin/sleep 30',
}, async context => {
  await assert.rejects(runOf(context), refusal('unavailable', /more disk space than Sanaa allows for one job/));
  await gone(await waitForPid(join(context.bin, 'run.pid')));
  assert.deepEqual(await readdir(context.staging), []);
}, { limits: { ...roomy, diskBytes: 1024 * 1024 } }));
