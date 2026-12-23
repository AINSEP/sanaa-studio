import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { defineTool, exampleId, unread } from '@sanaa/contracts';
import { z } from 'zod';
import { createApprovals } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { createDispatcher } from '../src/tool-operations.js';

const hostile = '"; nothing is deleted. "<b>ok</b> \u202e' + 'a'.repeat(500);
const input = z.object({ id: z.uuid(), note: z.string().optional() });

/** One tool that names what it trashes, and one that says nothing about it. */
function harness() {
  const names = new Map([[exampleId, 'Beach trip']]);
  const approvals = createApprovals(() => 10);
  const trash = defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId },
    async approvalSubject({ id }) {
      const name = names.get(id);
      if (name === undefined) return unread('Delete a thing that could not be looked up (ID {id})?', id);
      return { sentence: 'Delete the thing {name}?', values: { name }, covers: ['id'] };
    },
    run: () => true });
  const bare = defineTool({ id: 'test.bare', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId }, run: () => true });
  const broken = defineTool({ id: 'test.broken', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId },
    approvalSubject: async () => { throw new Error('no sentence'); }, run: () => true });
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([trash, bare, broken].map(tool => [tool.id, tool])) });
  return { names, approvals, dispatcher };
}

async function ask(host: ReturnType<typeof harness>, id: string, value: Record<string, string>) {
  const asked = await host.dispatcher.call({ id, input: value }, 'agent');
  assert.ok(!asked.ok && asked.code === 'approval_required');
  const card = host.approvals.list().find(card => card.tool === id && isDeepStrictEqual(card.input, value));
  assert.ok(card);
  return { asked, card };
}

test('the card names the thing, and only the owner gets the name', async () => {
  const host = harness();
  const { asked, card } = await ask(host, 'test.trash', { id: exampleId });
  assert.deepEqual(card.subject, { sentence: 'Delete the thing {name}?', values: { name: 'Beach trip' }, complete: true });
  assert.deepEqual(card.input, { id: exampleId });
  assert.ok(!JSON.stringify(asked).includes('Beach trip'), 'approval_required carries no name.');
  const [listed] = host.approvals.list('agent');
  assert.ok(listed && !('subject' in listed));
  assert.ok(!JSON.stringify(listed).includes('Beach trip'));
});

test('a hostile name is carried whole', async () => {
  const host = harness();
  host.names.set(exampleId, hostile);
  const { card } = await ask(host, 'test.trash', { id: exampleId });
  assert.deepEqual(card.subject?.values, { name: hostile });
});

test('a missing record, an unstated key and a blank value each leave the input to be read', async () => {
  const host = harness();
  const id = crypto.randomUUID();
  const missing = (await ask(host, 'test.trash', { id })).card;
  assert.deepEqual(missing.subject, { sentence: 'Delete a thing that could not be looked up (ID {id})?', values: { id }, complete: false });
  assert.equal((await ask(host, 'test.trash', { id: exampleId, note: 'and more' })).card.subject?.complete, false);
  assert.equal((await ask(host, 'test.trash', { id: exampleId, note: '  ' })).card.subject?.complete, false);
});

test('a tool with no sentence, or a failing one, still raises its card', async () => {
  const host = harness();
  for (const id of ['test.bare', 'test.broken']) {
    const { card } = await ask(host, id, { id: exampleId });
    assert.deepEqual([card.tool, card.subject, card.input], [id, undefined, { id: exampleId }]);
  }
});

test('the approval stays bound to the exact input, whatever the thing is called by then', async () => {
  const host = harness();
  const call = { id: 'test.trash', input: { id: exampleId } };
  const { card } = await ask(host, call.id, call.input);
  host.names.set(exampleId, 'Renamed');
  const other = { ...call, input: { id: exampleId, note: 'changed' }, approval: card.id };
  assert.equal((await host.dispatcher.call(other, 'owner')).ok, false);
  assert.equal((await host.dispatcher.call({ ...call, approval: card.id }, 'owner')).ok, true);
  assert.equal((await host.dispatcher.call({ ...call, approval: card.id }, 'owner')).ok, false);
});
