import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fixture } from './fixtures/chat-host.js';

test('invalid chat input without a trace sink returns a refusal without minting unrelated incident IDs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'chat-refusal-'));
  const app = await fixture({ root, provider: { inventory: async () => [], async run() { throw new Error('Unexpected launch'); } } });
  t.after(async () => { await app.close(); await rm(root, { recursive: true }); });
  const report = t.mock.method(app.host.errors.reporter, 'record');
  const response = await app.post('/api/chat', { provider: 'codex', message: '' });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /invalid_input/);
  assert.equal(report.mock.callCount(), 0);
});
