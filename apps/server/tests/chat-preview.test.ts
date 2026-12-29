import assert from 'node:assert/strict';
import test from 'node:test';
import { defineTool } from '@sanaa/contracts';
import { z } from 'zod';
import { createApprovals } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { chatMcp } from '../src/http/chat-mcp.js';
import { createDispatcher } from '../src/tool-operations.js';
import { stoppableRun } from './fixtures/chat-run.js';

test('chat tool previews leave credential values out and preserve the original result for the caller', async () => {
  const password = 'fixture-only-value';
  const request = { title: 'Example document', password };
  const tool = defineTool({ id: 'test.read', risk: 'read', description: 'Read test data.',
    input: z.object({ title: z.string(), password: z.string() }), example: request,
    run: input => ({ ...input, content: 'Example content. '.repeat(1000) }) });
  const approvals = createApprovals(() => 10);
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([[tool.id, tool]]) });
  const { run, events } = stoppableRun();

  const result = await chatMcp({ approvals, dispatcher }, run, { id: tool.id, input: request });
  assert.ok(result.ok);
  assert.deepEqual(result.value, { ...request, content: 'Example content. '.repeat(1000) });
  const [called, finished] = events;
  assert.equal(called?.kind, 'tool_use');
  assert.equal(finished?.kind, 'tool_result');
  assert.match(JSON.stringify(called.input), /Example document/);
  assert.match(finished.content, /Example document/);
  assert.ok(finished.content.length <= 4096);
  assert.ok(!JSON.stringify(events).includes(password));
});
