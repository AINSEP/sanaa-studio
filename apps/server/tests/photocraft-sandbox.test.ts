import assert from 'node:assert/strict';
import { ChildProcess, execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { Refusal } from '@sanaa/contracts';
import { folderBytes, footprintBytes, memoryBudget, platformMemoryWatch, processTreeBytes } from '../src/adapters/craft/guards.js';
import { ProgramFailure } from '../src/adapters/process.js';
import { literal, macProfile, macSandbox, platformSandbox } from '../src/adapters/craft/sandbox.js';

const gib = 1024 ** 3;

test('the macOS profile allows only scoped file reads, including when the install folder is broad', () => {
  const home = '/Users/ana';
  const job = home + '/.sanaa/work/job-1';
  const profile = macProfile({
    program: home + '/photocraft-cli', home, hidden: [home + '/.sanaa'],
    readable: ['/', '/Users', home, '/System/Volumes/Data' + home, '/Apps/PhotoCraft', job],
    writable: [job + '/out', job + '/home'],
  });
  assert.match(profile, /^\(allow default\)\n\(deny network\*\)\n\(deny file-write\*\)/m);
  assert.match(profile, /^\(deny file-read\*\)\n\(allow file-read\* \(subpath "\/System\/Library"\)/m);
  assert.match(profile, /^\(deny file-read\* \(subpath "\/Users\/ana"\)/m);
  const reads = profile.split('\n').filter(line => line.startsWith('(allow file-read*')).join('\n');
  assert.doesNotMatch(reads, /\(allow file-read\*\)|\(subpath "(?:\/|\/Users|\/Users\/ana|\/System\/Volumes\/Data\/Users\/ana)"\)/);
  assert.match(reads, /\(subpath "\/Apps\/PhotoCraft"\) \(subpath "\/Users\/ana\/\.sanaa\/work\/job-1"\) \(literal "\/Users\/ana\/photocraft-cli"\)/);
  assert.match(profile, /^\(allow file-read-metadata \(literal "\/Users\/ana"\)/m);
  assert.match(profile, /^\(deny process-exec\*\)\n\(allow process-exec \(literal "\/Users\/ana\/photocraft-cli"\)\)$/m);
});

test('an extra program adds only its own read and start rules; a job without one keeps the same profile', () => {
  const paths = { program: '/e/engine', home: '/h', hidden: [], readable: ['/e'], writable: ['/j/out'] };
  const plain = macProfile(paths);
  assert.equal(macProfile({ ...paths, programs: undefined }), plain);
  assert.equal(macProfile({ ...paths, programs: [] }), plain);
  assert.match(plain, /^\(allow process-exec \(literal "\/e\/engine"\)\)$/m);
  const helped = macProfile({ ...paths, programs: ['/e/ffmpeg'] });
  assert.equal(helped.split(' (literal "/e/ffmpeg")').length, 3);
  assert.equal(helped.replaceAll(' (literal "/e/ffmpeg")', ''), plain);
  assert.match(helped, /^\(allow process-exec \(literal "\/e\/engine"\) \(literal "\/e\/ffmpeg"\)\)$/m);
});

test('a profile path is an escaped literal: quotes and backslashes cannot end the string, and relative or control-character paths are refused', () => {
  assert.equal(literal('/a "b"/c\\d'), '"/a \\"b\\"/c\\\\d"');
  assert.equal(literal('/x") (allow default) ("'), '"/x\\") (allow default) (\\""');
  const profile = macProfile({ program: '/e/p"x', home: '/h', hidden: [], readable: ['/e'], writable: ['/j/o\\ut'] });
  assert.ok(profile.includes('(allow process-exec (literal "/e/p\\"x"))'));
  assert.ok(profile.includes('(subpath "/j/o\\\\ut")'));
  for (const bad of ['relative/path', '', '/a\nb', '/a\u0000b', '/a\u007fb']) {
    assert.throws(() => literal(bad), /absolute and have no control characters/, JSON.stringify(bad));
  }
});

test('Seatbelt starts a native program, lets it read staging and refuses a sibling file', { skip: process.platform !== 'darwin' && 'Requires macOS Seatbelt (sandbox-exec).' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-seatbelt-'));
  try {
    const staging = join(root, 'job');
    const source = join(staging, 'source.txt');
    const sibling = join(root, 'private.txt');
    await mkdir(staging);
    await Promise.all([writeFile(source, 'staged'), writeFile(sibling, 'private')]);
    const sandbox = macSandbox({ home: root, hidden: [] });
    const read = async (path: string) => {
      const launch = await sandbox.wrap({ command: '/bin/cat', args: [path] }, { readable: [staging], writable: [] });
      return promisify(execFile)(launch.command, [...launch.args], { timeout: 5000 });
    };
    assert.equal((await read(source)).stdout, 'staged');
    await assert.rejects(read(sibling), /Operation not permitted/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('macOS resolves the engine path and Linux refuses a failed probe even without a policy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-sandbox-'));
  try {
    const [engine, launcher, link] = [join(root, 'engine'), join(root, 'sandbox-exec'), join(root, 'link')];
    await Promise.all([writeFile(engine, ''), writeFile(launcher, '#!/bin/sh\n', { mode: 0o755 }), mkdir(join(root, 'job'))]);
    await symlink(engine, link);
    const wrapped = await macSandbox({ label: 'PhotoCraft', hidden: [], home: root, launcher }).wrap({ command: link, args: ['mcp', '--headless'] }, { readable: [join(root, 'job')], writable: [join(root, 'job')] });
    assert.equal(wrapped.command, launcher);
    assert.equal(wrapped.args[0], '-p');
    assert.match(wrapped.args[1]!, /^\(version 1\)/);
    assert.deepEqual(wrapped.args.slice(2), [await realpath(engine), 'mcp', '--headless']);
    const plain = { command: link, args: ['mcp'] };
    const linux = platformSandbox({ label: 'PhotoCraft', platform: 'linux', probeProcess: async () => '' });
    await assert.rejects(linux.wrap(plain, { readable: [], writable: [] }), {
      code: 'unavailable', message: 'PhotoCraft requires a Linux sandbox. Bubblewrap probe: the probe did not confirm filesystem isolation.',
    });
    assert.deepEqual(await platformSandbox({ platform: 'win32' }).wrap(plain, { readable: [], writable: [] }), plain);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a missing sandbox-exec, or one that fails to apply its profile, is an unavailable refusal; other failures pass through', async () => {
  const missing = macSandbox({ label: 'PhotoCraft', hidden: [], launcher: join(tmpdir(), 'sanaa-no-such-sandbox-exec') });
  await assert.rejects(missing.wrap({ command: process.execPath, args: [] }, { readable: [], writable: [] }), (error: unknown) => error instanceof Refusal && error.code === 'unavailable');
  const sandbox = macSandbox({ label: 'PhotoCraft', hidden: [] });
  const refused = sandbox.refusal(new ProgramFailure('PhotoCraft exited with code 65.', 'sandbox-exec: <input string>:1:19: unbound variable: bogus\n'));
  assert.ok(refused instanceof Refusal && refused.code === 'unavailable' && /macOS sandbox/.test(refused.message));
  assert.ok(sandbox.refusal(new ProgramFailure('PhotoCraft exited with code 71.', 'sandbox-exec: execvp() of \'/bin/ls\' failed: Operation not permitted')) instanceof Refusal);
  assert.equal(sandbox.refusal(new ProgramFailure('PhotoCraft exited with code 3.', 'panic: out of range')), undefined);
  assert.equal(sandbox.refusal(new Error('sandbox-exec: not a program failure')), undefined);
  assert.equal(platformSandbox({ label: 'PhotoCraft', platform: 'linux' }).refusal(new ProgramFailure('x', 'sandbox-exec: y')), undefined);
});

test('the memory budget is a quarter of memory, clamped to 1.5 GB and 4 GB', () => {
  assert.equal(memoryBudget(4 * gib), 1.5 * gib);
  assert.equal(memoryBudget(8 * gib), 2 * gib);
  assert.equal(memoryBudget(12 * gib), 3 * gib);
  assert.equal(memoryBudget(64 * gib), 4 * gib);
});

test('the process tree total counts the root and every descendant, not unrelated processes', () => {
  const rows = ['100 1 10', '101 100 20', '102 101 30', '200 1 999'].join('\n');
  assert.equal(processTreeBytes(rows, 100), (10 + 20 + 30) * 1024);
  assert.equal(processTreeBytes('', 100), undefined);
});

function censusFixture(context: TestContext) {
  context.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const samples: ReturnType<typeof censusChild>[] = [];
  const startCensus = () => {
    const sample = censusChild(context);
    samples.push(sample);
    return sample.child;
  };
  const controller = new AbortController();
  const reports: number[] = [];
  platformMemoryWatch({ platform: 'linux', tickMs: 250, startCensus })(100, bytes => reports.push(bytes), controller.signal);
  context.after(() => controller.abort());
  return { samples, controller, reports, tick: (ms: number) => context.mock.timers.tick(ms) };
}

function censusChild(context: TestContext) {
  const child = Object.assign(new ChildProcess(), { stdout: new PassThrough() });
  const kill = context.mock.method(child, 'kill', () => true);
  return { child, kill };
}

test('cancelling the memory watch reaps a stalled census once and stops polling', context => {
  const { samples, controller, reports, tick } = censusFixture(context);
  tick(250);
  const { child, kill } = samples[0]!;
  child.stdout.write('100 1 10\n');
  controller.abort();
  assert.deepEqual(kill.mock.calls.map(call => call.arguments), [['SIGKILL']]);
  assert.equal(child.stdout.destroyed, true);
  child.emit('close', null, 'SIGKILL');
  tick(2000);
  assert.equal(samples.length, 1);
  assert.equal(kill.mock.callCount(), 1);
  assert.deepEqual(reports, []);
});

test('a census deadline stops a stalled helper once and polling resumes after close', context => {
  const { samples, reports, tick } = censusFixture(context);
  tick(250);
  const { child, kill } = samples[0]!;
  child.stdout.write('100 1 10\n');
  tick(1000);
  assert.deepEqual(kill.mock.calls.map(call => call.arguments), [['SIGKILL']]);
  assert.equal(child.stdout.destroyed, true);
  tick(250);
  assert.equal(samples.length, 1);
  child.emit('close', 0);
  assert.deepEqual(reports, []);
  tick(250);
  const next = samples[1]!.child;
  next.stdout.write('102 101 30\n100 1 10\n101 100 20\n');
  next.emit('close', 0);
  assert.deepEqual(reports, [60 * 1024]);
});

test('a failed census and its late close cannot publish data or release the next census', context => {
  const { samples, reports, tick } = censusFixture(context);
  tick(250);
  const first = samples[0]!.child;
  first.stdout.write('100 1 10\n');
  first.emit('error', new Error('census failed'));
  tick(250);
  const next = samples[1]!.child;
  first.emit('close', 0);
  tick(250);
  assert.equal(samples.length, 2);
  assert.deepEqual(reports, []);
  next.stdout.write('100 1 20\n');
  next.emit('close', 0);
  assert.deepEqual(reports, [20 * 1024]);
});

test('an oversized census is discarded even when the retained rows would include the root', context => {
  const { samples, reports, tick } = censusFixture(context);
  tick(250);
  const { child } = samples[0]!;
  child.stdout.write('200 1 1\n'.repeat(130_000));
  child.stdout.write('100 1 10\n');
  child.emit('close', 0);
  assert.deepEqual(reports, []);
});

test('footprint lines give bytes; summaries and other lines give nothing', () => {
  assert.equal(footprintBytes('photocraft-cli [4321]: 64-bit    Footprint: 62611456 B (16384 bytes per page)'), 62_611_456);
  assert.equal(footprintBytes('Summary Footprint: 99 B'), undefined);
  assert.equal(footprintBytes('======================================'), undefined);
  assert.equal(footprintBytes('Footprint: 12 KB'), undefined);
});

test('the disk walk counts file bytes without following links and gives up past its entry cap', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-disk-'));
  try {
    const [a, b, outside] = [join(root, 'a'), join(root, 'b'), join(root, 'outside')];
    await Promise.all([mkdir(join(a, 'deep'), { recursive: true }), mkdir(b), mkdir(outside)]);
    await Promise.all([writeFile(join(a, 'one'), Buffer.alloc(100)), writeFile(join(a, 'deep', 'two'), Buffer.alloc(250)), writeFile(join(b, 'three'), Buffer.alloc(50)), writeFile(join(outside, 'big'), Buffer.alloc(100_000))]);
    await symlink(outside, join(b, 'link'));
    const linkBytes = (await lstat(join(b, 'link'))).size;
    assert.equal(await folderBytes([a, b, join(root, 'missing')], 100), 400 + linkBytes);
    assert.equal(await folderBytes([a, b], 3), Number.POSITIVE_INFINITY);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
