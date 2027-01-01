import assert from 'node:assert/strict';
import test from 'node:test';
import { ok } from '@sanaa/contracts';
import { createRun } from '../../../features/chat/src/run.js';
import { bindJobRuns } from '../src/adapters/jini/job-records.js';
import { chatMcp, type McpOperations } from '../src/http/chat-mcp.js';

function reply(id: string) {
  return createRun({ id, token: id, assistant: { id, role: 'assistant', content: '', createdAt: 1 },
    redactor: { push: text => text, flush: () => '' }, now: Date.now, timing() {} });
}

test('expiry counts only unfinished jobs enqueued by this turn even without tracing', async () => {
  const record = bindJobRuns(undefined)('craft', 'photocraft');
  const first = reply('first');
  const other = reply('other');
  const host = { dispatcher: { async call({ input }: { input: string[] }) {
    await Promise.resolve();
    for (const id of input) record?.({ id, enqueuedAt: 1, state: 'queued' });
    return ok({});
  } } } as unknown as McpOperations;
  await chatMcp(host, first, { id: 'photo.run_command', input: ['a', 'b', 'c'] });
  await chatMcp(host, other, { id: 'photo.run_command', input: ['d'] });
  record?.({ id: 'a', enqueuedAt: 1, state: 'running' });
  record?.({ id: 'b', enqueuedAt: 1, state: 'succeeded' });
  record?.({ id: 'e', enqueuedAt: 1, state: 'queued' });
  assert.equal(first.pendingJobs.running, 1);
  assert.equal(other.pendingJobs.running, 0);
  first.expire();
  other.expire();
  assert.match(String(first.signal.reason), /2 jobs.*queued or running/);
  assert.match(String(other.signal.reason), /1 job.*queued or running/);
});
