import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { runConsole } from '../src/console.js';

test('a local tool call outlasts the two minute approval card and still follows the run abort signal', async t => {
  let options: { timeout?: number; signal?: AbortSignal } | undefined;
  t.mock.method(Client.prototype, 'connect', async () => {});
  t.mock.method(Client.prototype, 'close', async () => {});
  t.mock.method(Client.prototype, 'callTool', async (...args: Parameters<Client['callTool']>) => {
    options = args[2];
    return { content: [{ type: 'text', text: '{}' }] };
  });
  const { signal } = new AbortController();
  await runConsole({ id: randomUUID(), provider: 'local', message: '/search canvas', history: '',
    token: 'a'.repeat(64), endpoint: 'http://127.0.0.1:1/mcp' }, signal);
  assert.ok((options?.timeout ?? 0) > 120_000, 'The call must outlast the approval card.');
  assert.equal(options?.signal, signal);
});
