import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CliFailure, Refusal, SessionLost } from '@sanaa/contracts';
import { build } from 'esbuild';
import { createErrors, operation } from '../src/errors.js';
import { command } from '../../../packages/chat-agent/src/console.js';
import { createAgentClient } from '@sanaa/chat-agent';

let root: string;
const envValue = 'fixture env value';
const fixture = (name: string) => fileURLToPath(new URL('../../../packages/chat-agent/tests/fixtures/' + name, import.meta.url));

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'sanaa-worker-failure-'));
  await build({ entryPoints: ['apps/agent/src/main.ts'], outfile: join(root, 'agent.mjs'), bundle: true,
    format: 'esm', platform: 'node', conditions: ['@sanaa/source'],
    banner: { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" },
    plugins: [{ name: 'failing-console', setup(builder) {
      builder.onResolve({ filter: /^\.\/console\.js$/ }, () => ({ path: fixture('failing-console.ts') }));
    } }],
  });
});
after(async () => { if (root) await rm(root, { recursive: true, force: true }); });

function run(message: string, entry = join(root, 'agent.mjs')) {
  const client = createAgentClient({ entry, execPath: process.execPath, cwd: root, state: root, electron: false,
    endpoint: () => 'http://127.0.0.1:1/mcp', commandGuidance: envValue });
  return client.run({ turn: { id: randomUUID(), provider: 'local', message, history: '', token: 'a'.repeat(64) },
    signal: AbortSignal.timeout(5000), emit: () => assert.fail('A failed turn emitted an event') }).finally(client.stop);
}

test('worker refusals preserve their code and message across IPC', async () => {
  await assert.rejects(run('refusal'), error => {
    assert.ok(error instanceof Refusal);
    assert.equal(error.code, 'invalid_input');
    assert.equal(error.message, 'This command needs an input.');
    return true;
  });
});

test('a lost CLI session stays distinct from other refusals across IPC', async () => {
  await assert.rejects(run('session'), error => error instanceof SessionLost && error.message === 'The CLI exited with code 1.');
  await assert.rejects(run('refusal'), error => !(error instanceof SessionLost));
});

test('a failed CLI run keeps its recorded detail across IPC', async () => {
  await assert.rejects(run('cli'), error => error instanceof CliFailure && error.message === 'The CLI exited with code 1.'
    && error.detail === 'exit 1 | socket hang up');
});

test('a mistyped command is refused with the command format', () => {
  for (const message of ['/invoke {', '/invoke {"id":1}', '/describe ']) {
    assert.throws(() => command(message), error => error instanceof Refusal && error.code === 'invalid_input' &&
      error.message.startsWith('Check the command format.'), message);
  }
});

test('a parse error inside the worker is an incident, not a command format refusal', async () => {
  for (const message of ['syntax', 'schema']) {
    await assert.rejects(run(message), error => error instanceof Error && !(error instanceof Refusal) &&
      !error.message.startsWith('Check the command format.'));
  }
});

test('a worker TypeError becomes a host incident with an error reference', async () => {
  const error: unknown = await run('incident').catch((failure: unknown) => failure);
  assert.ok(error instanceof Error && !(error instanceof Refusal));
  assert.equal(error.message, 'TypeError: worker setup failed');
  const result = await operation(createErrors(), { name: 'chat.worker.test', work: async () => { throw error; } });
  assert.ok(!result.ok);
  assert.equal(result.code, 'incident');
  assert.match(result.errorId ?? '', /^ERR-/);
  assert.equal(result.message, 'The requested action could not be completed. Try again or copy the error reference.');
});

test('incident details exclude filesystem paths, keys, tokens and worker environment values', async () => {
  await assert.rejects(run('redaction'), error => {
    assert.ok(error instanceof Error && !(error instanceof Refusal));
    assert.match(error.message, /^TypeError: worker setup failed/);
    for (const secret of ['/home/sample/private file.txt', 'C:\\Program Files\\Studio\\private.txt', 'sk-testkey',
      'fake-token', 'ab12'.repeat(8), 'aB+/'.repeat(8), envValue, 'Ignored line']) {
      assert.equal(error.message.includes(secret), false);
    }
    return true;
  });
});

test('worker replies without a failure code still map to unavailable', async () => {
  await assert.rejects(run('legacy', fixture('legacy-worker.mjs')), error => error instanceof Refusal &&
    error.code === 'unavailable' && error.message === 'Legacy worker failed.');
});

test('a worker that exits before replying reports unavailable', async () => {
  await assert.rejects(run('missing', join(root, 'missing-agent.mjs')), error => error instanceof Refusal &&
    error.code === 'unavailable' && error.message === 'The local assistant stopped. Try again.');
});

test('stop waits until the worker has finished closing and exited', async () => {
  await assert.rejects(run('slow', fixture('slow-worker.mjs')), /Slow worker replied\./);
  await access(join(root, 'worker-finished'));
});

test('a cancelled turn on a wedged worker ends soon, and stop waits for the worker to die', { timeout: 20_000 }, async () => {
  const client = createAgentClient({ entry: fixture('wedged-worker.mjs'), execPath: process.execPath, cwd: root, state: root,
    electron: false, endpoint: () => 'http://127.0.0.1:1/mcp', commandGuidance: envValue });
  const abort = new AbortController();
  const stopped = new Error('Stopped by the owner.');
  const reply = client.run({ turn: { id: randomUUID(), provider: 'local', message: 'hang', history: '', token: 'a'.repeat(64) },
    signal: abort.signal, emit: () => undefined });
  const rejected = assert.rejects(reply, error => error === stopped);
  let pid = 0;
  while (!pid) pid = Number(await readFile(join(root, 'wedged-pid'), 'utf8').catch(() => '0'));
  abort.abort(stopped);
  await rejected;
  await client.stop();
  assert.throws(() => process.kill(pid, 0), 'The worker is gone, so nothing still writes its state.');
});
