import assert from 'node:assert/strict';
import test from 'node:test';
import { defineTool, empty, exampleId } from '@sanaa/contracts';
import { z } from 'zod';
import { createDispatcher } from '../src/tool-operations.js';
import { createErrors } from '../src/errors.js';
import { createApprovals } from '../src/approvals.js';

test('caller identity and one-time approvals are enforced at dispatch', async () => {
  const approvals = createApprovals(() => 10);
  const declared = [
    defineTool({ id: 'test.read', risk: 'read', description: 'Read test data.', input: empty, example: {}, run: () => true }),
    defineTool({ id: 'test.write', risk: 'write', description: 'Write test data.', input: empty, example: {}, run: () => true }),
    defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.', input: z.object({ id: z.uuid() }), example: { id: exampleId }, run: () => true }),
    defineTool({ id: 'test.spend', risk: 'spend', description: 'Spend test funds.', input: empty, example: {}, run: () => true }),
  ];
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map(declared.map(tool => [tool.id, tool])) });
  for (const caller of ['owner', 'agent'] as const) {
    for (const id of ['test.read', 'test.write']) assert.equal((await dispatcher.call({ id, input: {} }, caller)).ok, true, caller + ' can read and write.');
    assert.equal((await dispatcher.call({ id: 'test.spend', input: {} }, caller)).ok, false, caller + ' cannot spend without fresh authority.');
  }
  const call = { id: 'test.trash', input: { id: exampleId } };
  assert.equal((await dispatcher.call(call, 'owner')).ok, true, 'A trusted owner action is authority to trash.');
  assert.equal((await dispatcher.call(call, 'agent')).ok, false, 'An agent cannot trash on its own.');
  const ticket = approvals.list().find(ticket => ticket.tool === 'test.trash')!.id;
  assert.equal((await dispatcher.call({ ...call, approval: ticket }, 'agent')).ok, false, 'The approval cannot be used by an agent.');
  assert.equal((await dispatcher.call({ ...call, input: { id: crypto.randomUUID() }, approval: ticket }, 'owner')).ok, false, 'Changed inputs invalidate the match.');
  assert.equal((await dispatcher.call({ ...call, approval: ticket }, 'owner')).ok, true, 'The reviewed action runs once as the owner.');
  assert.equal((await dispatcher.call({ ...call, approval: ticket }, 'owner')).ok, false, 'The same approval cannot be replayed.');
});

test('a returned tool failure stays a failure for the agent and write audit', async () => {
  const failure = { ok: false, code: 'conflict', message: 'Revision changed.' };
  const tool = defineTool({ id: 'test.write', risk: 'write', description: 'Write test data.', input: empty, example: {}, run: () => failure });
  const states: string[] = [];
  const dispatcher = createDispatcher({
    approvals: createApprovals(() => 10), errors: createErrors(), registry: new Map([[tool.id, tool]]),
    async audit({ state }) { states.push(state); },
  });
  assert.deepEqual(await dispatcher.call({ id: tool.id, input: {} }, 'agent'), failure);
  assert.deepEqual(states, ['failed']);
});
