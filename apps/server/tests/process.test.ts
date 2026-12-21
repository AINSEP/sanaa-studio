import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { pngBytes } from '@sanaa/photocraft/testing';
import { runProcess } from '../src/adapters/media/process.js';
import { ProgramFailure, runProgram, type ProgramRequest } from '../src/adapters/process.js';
import { progressReader, runArgs } from '../src/adapters/photocraft/arguments.js';
import { readImageHeader } from '../src/adapters/craft/image-header.js';
import { gone, jpegBytes, waitForPid, webpBytes } from './fixtures/photocraft.js';

const posixOnly = { skip: process.platform === 'win32' };
const messages = { timeout: 'Too slow.', overflow: 'Too much output.', refused: 'Refused.' };

async function withScripts(work: (script: (body: string) => Promise<string>, directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-process-'));
  let count = 0;
  const script = async (body: string) => {
    const path = join(directory, 'program-' + (count += 1));
    await writeFile(path, '#!/bin/sh\n' + body + '\n');
    await chmod(path, 0o755);
    return path;
  };
  try { await work(script, directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}
const request = (command: string, extra: Partial<ProgramRequest> = {}): ProgramRequest => ({
  command, args: [], signal: new AbortController().signal, timeout: 10_000, label: 'Test', maxStdout: 4096, messages, ...extra,
});
const refusal = (code: string, message?: string) => (error: unknown) => error instanceof Refusal && error.code === code && (message === undefined || error.message === message);
const incident = (pattern: RegExp) => (error: unknown) => !(error instanceof Refusal) && error instanceof Error && pattern.test(error.message);

test('a program gets its arguments unparsed and a locale-only environment with an empty PATH', posixOnly, () => withScripts(async script => {
  const echo = await script('for a in "$@"; do printf "[%s]" "$a"; done; printf "|%s|%s|%s|%s" "$PATH" "$LANG" "$HOME" "$EXTRA"');
  const output = await runProgram(request(echo, { args: ['a b', '$HOME', ';', '*'], env: { EXTRA: 'yes' } }));
  assert.equal(output, '[a b][$HOME][;][*]||C||yes');
}));

test('exit classification: an error line is a refusal, other exits and signals are incidents, a missing program is an error', posixOnly, () => withScripts(async script => {
  const refuses = (stderr: string) => /^error:/m.test(stderr);
  const said = await script('printf "warning: x\\nerror: codec: unrecognized image format\\n" >&2; exit 1');
  await assert.rejects(runProgram(request(said, { refuses })), refusal('invalid_input', 'Refused.'));
  const silent = await script('printf "thread panicked\\n" >&2; exit 3');
  await assert.rejects(runProgram(request(silent, { refuses })), (error: unknown) =>
    error instanceof ProgramFailure && /code 3/.test(error.message) && error.stderr.includes('panicked'));
  await assert.rejects(runProgram(request(silent)), refusal('invalid_input'), 'Without a judge every exit is a refusal.');
  const crash = await script('kill -9 $$');
  await assert.rejects(runProgram(request(crash, { refuses })), incident(/SIGKILL/));
  await assert.rejects(runProgram(request('/nonexistent/sanaa-program')), (error: unknown) =>
    !(error instanceof Refusal) && (error as NodeJS.ErrnoException).code === 'ENOENT');
}));

test('stdout is capped in bytes whether it is buffered or streamed', posixOnly, () => withScripts(async script => {
  const flood = await script('while :; do printf "%s\\n" "0123456789abcdef0123456789abcdef"; done');
  await assert.rejects(runProgram(request(flood)), refusal('invalid_input', 'Too much output.'));
  let streamed = 0;
  await assert.rejects(runProgram(request(flood, { output: chunk => { streamed += Buffer.byteLength(chunk); } })), refusal('invalid_input', 'Too much output.'));
  assert.ok(streamed <= 4096, String(streamed));
}));

test('a timeout or an abort stops the whole process group, escalating to SIGKILL, and settles after exit', posixOnly, () => withScripts(async (script, directory) => {
  const pidFile = join(directory, 'grandchild.pid');
  const hang = await script('/bin/sleep 30 & printf "%s" $! > ' + pidFile + '; wait');
  await assert.rejects(runProgram(request(hang, { timeout: 500 })), refusal('unavailable', 'Too slow.'));
  await gone(Number(await readFile(pidFile, 'utf8')));
  const stubborn = await script("trap '' TERM; /bin/sleep 30 & printf \"%s\" $! > " + pidFile + '; wait');
  const controller = new AbortController();
  await rm(pidFile);
  const started = Date.now();
  const running = runProgram(request(stubborn, { signal: controller.signal }));
  const pid = await waitForPid(pidFile);
  controller.abort(new Error('Stopped by the test.'));
  await assert.rejects(running, /Stopped by the test/);
  assert.ok(Date.now() - started >= 1000, 'SIGTERM was ignored, so SIGKILL ended it.');
  await gone(pid);
}));

test('a group member that ignores SIGTERM is killed when a stopped program exits first', posixOnly, () => withScripts(async (script, directory) => {
  const pidFile = join(directory, 'member.pid');
  const program = await script('/bin/sh -c "trap \'\' TERM; exec /bin/sleep 30" & printf "%s" $! > ' + pidFile + '; wait');
  const controller = new AbortController();
  const running = runProgram(request(program, { signal: controller.signal }));
  const pid = await waitForPid(pidFile);
  controller.abort(new Error('Stopped by the test.'));
  await assert.rejects(running, /Stopped by the test/);
  await gone(pid);
}));

test('a child left holding the output does not turn a successful exit into a timeout', posixOnly, () => withScripts(async (script, directory) => {
  const pidFile = join(directory, 'leftover.pid');
  const program = await script('/bin/sleep 30 & printf "%s" $! > ' + pidFile + '; printf "done"; exit 0');
  const started = Date.now();
  assert.equal(await runProgram(request(program, { timeout: 10_000 })), 'done');
  assert.ok(Date.now() - started < 8000, 'It settled on the drain deadline, not the timeout.');
  await gone(Number(await readFile(pidFile, 'utf8')));
}));

test('a successful launch cleans up descendants that no longer hold its pipes', posixOnly, () => withScripts(async (script, directory) => {
  const pidFile = join(directory, 'detached-pipes.pid');
  const program = await script('/bin/sleep 30 >/dev/null 2>&1 & printf "%s" $! > "' + pidFile + '"; printf "done"');
  assert.equal(await runProgram(request(program)), 'done');
  await gone(Number(await readFile(pidFile, 'utf8')));
}));

test('an interactive launch gets a stdin pipe and a working directory, and writes after exit are dropped', posixOnly, () => withScripts(async (script, directory) => {
  const echo = await script('read line; printf "%s|%s" "$line" "$(/bin/pwd)"');
  const output = await runProgram(request(echo, { cwd: directory, input: stdin => { stdin.write('hello\n'); stdin.end(); } }));
  assert.equal(output, 'hello|' + await realpath(directory));
  const early = await script('exit 0');
  let writer: { write(text: string): void; end(): void } | undefined;
  assert.equal(await runProgram(request(early, { input: stdin => { writer = stdin; } })), '');
  assert.doesNotThrow(() => { writer?.write('late\n'); writer?.end(); });
  const closed = await script('printf "%s" "$(/bin/cat)"');
  assert.equal(await runProgram(request(closed)), '', 'Without an input hook stdin is closed.');
}));

test('FFmpeg keeps its owner-facing refusal on the shared runner', posixOnly, () => withScripts(async script => {
  const failing = await script('exit 1');
  await assert.rejects(runProcess({ command: failing, args: [], signal: new AbortController().signal, timeout: 10_000 }),
    refusal('invalid_input', 'FFmpeg could not process this clip. Check its format and encoder support.'));
}));

test('image headers give the format and stored size of PNG, JPEG, WebP and GIF files', () => withScripts(async (_script, directory) => {
  const header = async (bytes: Buffer) => {
    const path = join(directory, 'image');
    await writeFile(path, bytes);
    return readImageHeader(path);
  };
  assert.deepEqual(await header(pngBytes(7, 5)), { format: 'png', width: 7, height: 5 });
  assert.deepEqual(await header(jpegBytes(24, 32)), { format: 'jpeg', width: 24, height: 32 });
  assert.deepEqual(await header(webpBytes(9000, 3)), { format: 'webp', width: 9000, height: 3 });
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  assert.deepEqual(await header(gif), { format: 'gif', width: 1, height: 1 });
  assert.equal(await header(gif.subarray(0, 11)), undefined);
  assert.equal(await header(jpegBytes(24, 32).subarray(0, 48)), undefined);
}));

test('run arguments are absolute and explicit, and quality is passed only for lossy formats', () => {
  const base = { source: '/s/source.png', output: '/s/result.png', steps: [{ command: 'image.adjustments.invert' as const, params: {} }] };
  assert.deepEqual(runArgs({ ...base, format: 'png', quality: 90 }),
    ['run', '/s/source.png', '--cmd', 'image.adjustments.invert', '--params', '{}', '--out', '/s/result.png', '--format', 'png', '--no-gpu']);
  assert.deepEqual(runArgs({ ...base, format: 'webp', quality: 70 }).slice(-5), ['--format', 'webp', '--quality', '70', '--no-gpu']);
  assert.deepEqual(runArgs({ ...base, format: 'jpeg' }).slice(-3), ['--format', 'jpg', '--no-gpu']);
  assert.throws(() => runArgs({ ...base, source: 'source.png', format: 'png' }));
});

test('progress counts command lines split across chunks and stays below one', () => {
  const values: number[] = [];
  const read = progressReader(2, value => values.push(value));
  for (const chunk of ['{"comm', 'and":"image.a","result":null}\n{"command":"im', 'age.b"}\nnoise\n', '{"command":"image.c"}\n']) read(chunk);
  assert.deepEqual(values, [1 / 3, 2 / 3]);
});
