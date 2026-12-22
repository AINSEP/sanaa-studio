import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createConfinement, runConfined } from '../../src/adapters/craft/confined.js';
import type { ProgramRequest } from '../../src/adapters/process.js';

const command = resolve('apps/server/dist/craft-adversary');
const request = {
  command, timeout: 10_000, label: 'Craft adversary', maxStdout: 1024, refuses: () => false,
  messages: { timeout: 'fixture timed out', overflow: 'fixture overflow', refused: 'fixture refused' },
  signal: new AbortController().signal,
};

async function fixture(context: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-lockdown-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const staging = join(root, 'work', 'job');
  const out = join(staging, 'out');
  const home = join(staging, 'home');
  await Promise.all([mkdir(out, { recursive: true }), mkdir(home, { recursive: true })]);
  const scope = { staging, readable: [staging], writable: [out, home] };
  const confinement = createConfinement({ root, label: 'Craft adversary', sandbox: 'staging-only', override: command });
  const run = (args: string[], options?: Pick<ProgramRequest, 'signal' | 'output'>) =>
    runConfined({ ...request, args, ...options }, scope, confinement);
  return { root, out, home, staging, run, confinement };
}

test('the real launcher permits one version exec with no writable filesystem', async context => {
  const { confinement } = await fixture(context);
  const version = await runConfined({ ...request, args: ['--version'] }, { readable: [], writable: [] }, confinement);
  assert.equal(version, 'fixture 1.0.0\n');
});

test('only staging output survives attempts to access private files, network, executable memory and other programs', async context => {
  const { run, root, staging, out, home } = await fixture(context);
  const sentinel = join(staging, 'read-only');
  const secret = join(root, 'private');
  await Promise.all([writeFile(sentinel, 'unchanged'), writeFile(secret, 'private')]);
  let connections = 0;
  const server = createServer(socket => { connections++; socket.destroy(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  assert.equal(await run(['attack', out, home, sentinel, secret, String(address.port)]), 'confined\n');
  assert.equal(connections, 0);
  assert.equal(await readFile(sentinel, 'utf8'), 'unchanged');
  assert.equal(await readFile(secret, 'utf8'), 'private');
  assert.equal(await readFile(join(out, 'result'), 'utf8'), 'permitted');
  assert.deepEqual(await readFile(join(out, 'copy')), await readFile(command));
});

test('cancellation kills a TERM-resistant engine and releases its exclusive staging lock', async context => {
  const { run, out } = await fixture(context);
  const controller = new AbortController();
  const reason = new Error('cancel the job');
  let log = '';
  const held = run(['hold', out], {
    signal: controller.signal,
    output(chunk) {
      log += chunk;
      if (log === 'locked\n') controller.abort(reason);
    },
  });
  await assert.rejects(held, error => error === reason);
  assert.equal(log, 'locked\n');
  assert.equal(await run(['reclaim', out]), 'released\n');
});

test('an invalid engine fails at the single exec and is reported as unavailable', async context => {
  const { root, confinement } = await fixture(context);
  const broken = join(root, 'invalid-engine');
  await writeFile(broken, 'not an executable', { mode: 0o700 });
  await assert.rejects(runConfined({ ...request, command: broken, args: [] }, { readable: [], writable: [] }, confinement), {
    code: 'unavailable', message: /sanaa-lockdown: engine execve: Exec format error/,
  });
});
