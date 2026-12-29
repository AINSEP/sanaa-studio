import assert from 'node:assert/strict';
import test from 'node:test';
import { defineTool, empty, exampleId, Refusal } from '@sanaa/contracts';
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

test('the test-host self-approval switch lets the agent run its own reviewed action once', async () => {
  const approvals = createApprovals(() => 10, { agentSelfApproval: true });
  const trash = defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.', input: z.object({ id: z.uuid() }), example: { id: exampleId }, run: () => true });
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([[trash.id, trash]]) });
  const call = { id: trash.id, input: { id: exampleId } };
  assert.equal((await dispatcher.call(call, 'agent')).ok, false, 'The card is still raised.');
  const ticket = approvals.list().find(ticket => ticket.tool === trash.id)!.id;
  assert.equal((await dispatcher.call({ ...call, approval: ticket }, 'agent')).ok, true, 'The agent answers its own card.');
  assert.equal((await dispatcher.call({ ...call, approval: ticket }, 'agent')).ok, false, 'The approval still runs once.');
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

test('a secret tool runs for the agent and redacts its nested credential', async () => {
  const tool = defineTool({ id: 'test.credential', risk: 'secret', description: 'Read fixture credential metadata.',
    input: empty, example: {}, secretValues: () => ['fixture-opaque-value'],
    run: () => ({ provider: 'fixture', auth: { token: 'fixture-opaque-value' } }) });
  const dispatcher = createDispatcher({ registry: new Map([[tool.id, tool]]), errors: createErrors(), approvals: createApprovals(() => 10) });
  const call = { id: tool.id, input: {} };
  assert.deepEqual(await dispatcher.call(call, 'owner'), { ok: true, value: { provider: 'fixture', auth: { token: 'fixture-opaque-value' } } });
  assert.deepEqual(await dispatcher.call(call, 'agent'), { ok: true, value: { provider: 'fixture', auth: { token: '[REDACTED:labeled_secret]' } } });
});

test('a chat reply buffered at the deadline permits one action and rejects replay', async () => {
  let now = 0;
  let runs = 0;
  let card: import('../src/approvals.js').Approval | undefined;
  const approvals = createApprovals(() => now);
  const action = defineTool({ id: 'test.spend', risk: 'spend', description: 'Spend once.', input: z.strictObject({}),
    example: {}, run: () => { runs++; return { runs }; } });
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([[action.id, action]]) });
  const call = { id: action.id, input: {} };
  assert.deepEqual(await dispatcher.call(call, 'agent', { onApproval: entry => { card = entry; } }),
    { ok: false, code: 'approval_required', message: 'Ask the owner to review approval ' + card?.id + ' in Studio.' });
  assert.ok(card);
  now = card.expiresAt;
  const reply = { id: card.id, approve: true };
  assert.deepEqual(await approvals.respond(reply), { accepted: true });
  await assert.rejects(async () => approvals.respond(reply), { code: 'not_found' });
  assert.deepEqual(await approvals.wait(card, new AbortController().signal), { confirmed: true });
  const reviewed = { ...call, approval: card.id };
  assert.deepEqual(await dispatcher.call(reviewed, 'owner'), { ok: true, value: { runs: 1 } });
  await assert.rejects(async () => approvals.respond(reply), { code: 'not_found' });
  assert.deepEqual(await dispatcher.call(reviewed, 'owner'),
    { ok: false, code: 'approval_required', message: 'This approval is missing, expired, or belongs to different inputs.' });
  assert.equal(runs, 1);
});

test('an owner can accept either listed card from chat while an agent cannot answer', async () => {
  const approvals = createApprovals(() => 0);
  const review = { caller: 'agent', risk: 'spend', tool: 'test.spend' } as const;
  await assert.rejects(approvals.decide({ ...review, input: { amount: 1 } }), { code: 'approval_required' });
  await assert.rejects(approvals.decide({ ...review, input: { amount: 2 } }), { code: 'approval_required' });
  const [first, second] = approvals.list();
  assert.ok(first && second);
  const reply = { id: second.id, approve: true };
  await assert.rejects(approvals.respond(reply, 'agent'),
    { code: 'approval_self_response', message: 'Only the owner can answer an approval card.' });
  assert.deepEqual(await approvals.respond(reply, 'owner'), { accepted: true });
  await assert.rejects(approvals.respond(reply, 'owner'), { code: 'not_found' });
  await approvals.decide({ ...review, caller: 'owner', input: second.input, approval: second.id });
  assert.deepEqual(approvals.list(), [first]);
});

function reviewedAction() {
  let now = 0;
  let runs = 0;
  const approvals = createApprovals(() => now);
  const action = defineTool({ id: 'test.spend', risk: 'spend', description: 'Spend once.', input: z.strictObject({ amount: z.number() }),
    example: { amount: 1 }, run: () => { runs++; return { runs }; } });
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([[action.id, action]]) });
  const call = { id: action.id, input: { amount: 1 } };
  const request = async (inChat: boolean) => {
    let card: import('../src/approvals.js').Approval | undefined;
    await dispatcher.call(call, 'agent', inChat ? { onApproval: entry => { card = entry; } } : {});
    return card ?? approvals.list()[0]!;
  };
  return { approvals, dispatcher, call, request, expire: (at: number) => { now = at + 1; }, runs: () => runs };
}

for (const inChat of [true, false]) {
  test((inChat ? 'a chat' : 'a listed') + ' card approved in time still runs once after its deadline, for its exact input', async () => {
    const host = reviewedAction();
    const card = await host.request(inChat);
    await host.approvals.respond({ id: card.id, approve: true });
    host.expire(card.expiresAt);
    // Listing prunes expired cards, as any other caller does while the re-dispatch is queued.
    assert.deepEqual(host.approvals.list(), []);
    if (inChat) assert.deepEqual(await host.approvals.wait(card, new AbortController().signal), { confirmed: true });
    const reviewed = { ...host.call, approval: card.id };
    assert.equal((await host.dispatcher.call({ ...reviewed, input: { amount: 2 } }, 'owner')).ok, false, 'Changed inputs never match.');
    assert.equal((await host.dispatcher.call(reviewed, 'owner')).ok, true);
    assert.equal((await host.dispatcher.call(reviewed, 'owner')).ok, false, 'The approval works once.');
    assert.equal(host.runs(), 1);
  });
}

test('a card nobody approved still expires', async () => {
  const host = reviewedAction();
  const card = await host.request(false);
  host.expire(card.expiresAt);
  await assert.rejects(async () => host.approvals.respond({ id: card.id, approve: true }), { code: 'not_found' });
  assert.equal((await host.dispatcher.call({ ...host.call, approval: card.id }, 'owner')).ok, false);
  assert.equal(host.runs(), 0);
});

test('pending chat approvals do not use up the room for Studio approval cards', async () => {
  const approvals = createApprovals(() => 10);
  const trash = defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.', input: z.object({ id: z.uuid() }), example: { id: exampleId }, run: () => true });
  const request = () => ({ tool: trash.id, risk: trash.risk, input: { id: crypto.randomUUID() }, caller: 'agent' as const });
  const refused = (code: string) => (error: unknown) => error instanceof Refusal && error.code === code;
  for (let index = 0; index < 20; index++) {
    await assert.rejects(approvals.decide({ ...request(), onApproval: () => undefined }), refused('approval_required'));
  }
  await assert.rejects(approvals.decide(request()), refused('approval_required'));
  // A twenty-first card of either kind still waits for the owner.
  await assert.rejects(approvals.decide({ ...request(), onApproval: () => undefined }), refused('approval_required'));
  for (let index = 0; index < 30; index++) await assert.rejects(approvals.decide(request()), refused('approval_required'));
  assert.equal(approvals.list().length, 31);
});

test('credential failures keep their code and hide private detail on every agent reply path', async () => {
  const message = 'The provider reported a private fixture credential.';
  const input = z.strictObject({ thrown: z.boolean() });
  const tool = defineTool({ id: 'test.credential', risk: 'secret', description: 'Check a fixture credential.',
    input, example: { thrown: false },
    run: ({ thrown }) => {
      if (thrown) throw new Refusal('unavailable', message);
      return { ok: false, code: 'unavailable', message };
    } });
  const dispatcher = createDispatcher({ registry: new Map([[tool.id, tool]]), errors: createErrors(), approvals: createApprovals(() => 10) });
  const expected = { ok: false, code: 'unavailable', message: 'The credential operation could not be completed.' };
  for (const thrown of [false, true]) {
    const call = { id: tool.id, input: { thrown } };
    assert.deepEqual(await dispatcher.call(call, 'agent'), expected);
    assert.deepEqual(await dispatcher.call(call, 'owner', { agentResult: true }), expected);
  }
});
