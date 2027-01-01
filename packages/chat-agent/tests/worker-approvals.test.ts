import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerApprovals, ownerCards } from '../src/worker-approvals.js';
import { workerReply } from '../src/worker-messages.js';

const request = { title: 'Continue?', warning: '', details: [] };
const first = crypto.randomUUID(), second = crypto.randomUUID();
const yes = { confirmed: true } as const;
const no = { confirmed: false, reason: 'declined' } as const;

function pair() {
  const messages: { id: string; ask: string; type: string }[] = [];
  const approvals = createWorkerApprovals(raw => {
    const message = workerReply.parse(raw);
    if ('ask' in message) messages.push(message);
  });
  const stop = new AbortController();
  const start = (id: string) => approvals.forTurn(id, stop.signal)(request, new AbortController().signal);
  const a = start(first), b = start(second);
  assert.deepEqual(messages.map(m => m.id), [first, second]);
  return { messages, a, b, stop, answer: (ask: string, answer: typeof yes | typeof no, id: string) => approvals.answer({ type: 'approval', id, ask, answer }) };
}

test('concurrent questions accept only the first answer for their own turn', async () => {
  const { messages, a, b, answer } = pair();
  answer(messages[0]!.ask, yes, second);
  answer(messages[1]!.ask, yes, second);
  answer(messages[0]!.ask, no, first);
  answer(messages[1]!.ask, no, second);
  assert.deepEqual(await Promise.all([a, b]), [no, yes]);
});

test('stopping both turns withdraws pending questions and ignores late replies', async () => {
  const { messages, a, b, stop, answer } = pair();
  stop.abort();
  answer(messages[0]!.ask, yes, first);
  assert.deepEqual(messages.slice(2), messages.slice(0, 2).map(({ id, ask }) => ({ type: 'approval_withdrawn', id, ask })));
  for (const value of await Promise.all([a, b])) assert.deepEqual(value, { confirmed: false, reason: 'abandoned' });
});

test('disconnect and withdrawal close cards even when confirmation resolves later', async () => {
  const sent: unknown[] = [], signals: AbortSignal[] = [];
  const cards = ownerCards({
    id: first, child: { connected: true, send(message) { sent.push(message); return true; } },
    confirm: async (_, signal) => { signals.push(signal); return yes; },
  });
  const question = { type: 'approval', id: first, ask: crypto.randomUUID(), request } as const;
  cards.ask(question);
  cards.withdraw(question);
  assert.ok(signals[0]?.aborted);
  cards.ask({ ...question, ask: crypto.randomUUID() });
  cards.close();
  assert.ok(signals[1]?.aborted);
  await Promise.resolve();
  assert.deepEqual(sent, []);
});
