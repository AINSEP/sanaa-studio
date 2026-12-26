import assert from 'node:assert/strict';
import test from 'node:test';
import { defineTool, exampleId } from '@sanaa/contracts';
import { z } from 'zod';
import { createApprovals, type Approval } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { chatMcp } from '../src/http/chat-mcp.js';
import { createDispatcher } from '../src/tool-operations.js';
import { stoppableRun } from './fixtures/chat-run.js';

type Host = ReturnType<typeof harness>;
type Card = { host: Host; entry: Approval };

/** One agent call that waits on a chat card. `answer` acts on the card once the bridge waits for it. */
function harness() {
  const clock = { now: 10 };
  const ran: string[] = [];
  const trash = defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.',
    input: z.object({ id: z.uuid() }), example: { id: exampleId }, run: ({ id }) => { ran.push(id); return true; } });
  const approvals = createApprovals(() => clock.now);
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([[trash.id, trash]]) });
  return { clock, ran, approvals, dispatcher, chat: stoppableRun() };
}

async function outcomeAfter(answer: (card: Card) => unknown, when: 'waiting' | 'before the wait' = 'waiting') {
  const host = harness();
  const wait = async (entry: Approval, signal: AbortSignal) => {
    if (when === 'before the wait') await answer({ host, entry });
    const waiting = host.approvals.wait(entry, signal);
    if (when === 'waiting') await answer({ host, entry });
    return waiting;
  };
  const outcome = await chatMcp({ dispatcher: host.dispatcher, approvals: { ...host.approvals, wait } },
    host.chat.run, { id: 'test.trash', input: { id: exampleId } });
  assert.deepEqual(host.ran, [], 'Nothing runs without an approval.');
  assert.ok(!outcome.ok && outcome.code === 'approval_required');
  return outcome.message;
}

const decline = ({ host, entry }: Card) => host.approvals.respond({ id: entry.id, approve: false });
/** Any reading of the cards drops one whose time has run out. */
const expire = ({ host, entry }: Card) => { host.clock.now = entry.expiresAt + 1; host.approvals.list(); };
const stop = ({ host }: Card) => host.chat.stop();

test('the agent can tell a declined card from one that nobody answered', async () => {
  const declined = 'The owner declined the action.';
  assert.equal(await outcomeAfter(decline), declined);
  assert.equal(await outcomeAfter(decline, 'before the wait'), declined, 'A quick "no" is still a "no".');
  for (const when of ['waiting', 'before the wait'] as const) {
    assert.equal(await outcomeAfter(expire, when),
      'Nobody answered the approval card before it expired. The owner did not refuse.', when);
    assert.equal(await outcomeAfter(stop, when),
      'The approval card was withdrawn before anyone answered it. The owner did not refuse.', when);
  }
});
