import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createApprovals, type Approval } from '../src/approvals.js';

const many = 60;

/** `many` cards an owner's page lists and `many` that wait in a chat, made one millisecond apart. */
async function waitingCards() {
  const clock = { now: 1_000 };
  const approvals = createApprovals(() => clock.now);
  const made: Approval[] = [], inChat: Approval[] = [];
  const review = () => ({ caller: 'agent' as const, risk: 'irreversible' as const, tool: 'test.trash', input: { id: randomUUID() } });
  for (let index = 0; index < many; index++) {
    const chat = review();
    await assert.rejects(approvals.decide({ ...chat, onApproval: entry => { inChat.push(entry); } }), { code: 'approval_required' });
    const listed = review();
    await assert.rejects(approvals.decide(listed), { code: 'approval_required' });
    made.push({ ...approvals.list().at(-1)!, input: listed.input });
    clock.now += 1;
  }
  return { clock, approvals, made, inChat };
}
const redispatch = (entry: Approval, caller: 'agent' | 'owner') =>
  ({ caller, risk: 'irreversible' as const, tool: entry.tool, input: entry.input, approval: entry.id });

test('any number of cards may wait, and each still expires two minutes after it was made', async context => {
  const { clock, approvals, made, inChat } = await waitingCards();
  assert.equal(approvals.list().length, many);
  assert.equal(inChat.length, many);
  for (const entry of made) assert.equal(entry.expiresAt, 1_000 + made.indexOf(entry) + 120_000);

  const [first, second] = made as [Approval, Approval];
  clock.now = first.expiresAt;
  assert.equal(approvals.list().length, many, 'A card lasts through its deadline.');
  clock.now = first.expiresAt + 1;
  assert.deepEqual(approvals.list().map(entry => entry.id), made.slice(1).map(entry => entry.id), 'Each card has its own two minutes.');
  await assert.rejects(approvals.respond({ id: first.id, approve: true }), { code: 'not_found' });
  await assert.rejects(approvals.decide(redispatch(first, 'owner')), { code: 'approval_required' });
  await approvals.decide(redispatch(second, 'owner'));

  clock.now += 120_000;
  assert.deepEqual(approvals.list(), []);
  // The store copies every entry it lists, so a listing that copies nothing holds no card and no held copy.
  const copies = context.mock.method(globalThis, 'structuredClone');
  assert.deepEqual(approvals.list(), []);
  assert.equal(copies.mock.callCount(), 0, 'Every expired card\'s held copy is gone too.');
  for (const entry of inChat) await assert.rejects(approvals.respond({ id: entry.id, approve: true }), { code: 'not_found' });
});

test('with many cards waiting, only the owner\'s answer approves one, and only that one', async () => {
  const { approvals, made, inChat } = await waitingCards();
  for (const entry of [...made, ...inChat]) {
    await assert.rejects(approvals.respond({ id: entry.id, approve: true }, 'agent'), { code: 'approval_self_response' });
    await assert.rejects(approvals.decide(redispatch(entry, 'agent')), { code: 'approval_required' });
  }
  // A chat card needs the owner's answer: the owner sending the call again is not one.
  await assert.rejects(approvals.decide(redispatch(inChat[0]!, 'owner')), { code: 'approval_required' });
  await approvals.respond({ id: inChat[1]!.id, approve: true });
  await approvals.decide(redispatch(inChat[1]!, 'owner'));
  await assert.rejects(approvals.decide(redispatch(inChat[1]!, 'owner')), { code: 'approval_required' }, 'It is spent.');
  await assert.rejects(approvals.decide(redispatch(inChat[2]!, 'owner')), { code: 'approval_required' }, 'Its neighbour is not approved.');
  assert.equal(approvals.list().length, many);
});
