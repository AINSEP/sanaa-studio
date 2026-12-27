import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { chatCall, processExists, subprocessFixture, waitingPid, type HttpFixture } from './fixtures/chat-host.js';

const created = z.object({ id: z.uuid() });

test('two bundled CLI chats reply at once, and stopping one leaves the other running', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('claude', { personal: false });
  context.after(() => app.close());
  const [first, second] = await Promise.all([waitingReply(app), waitingReply(app)]);
  assert.notEqual(first.pid, second.pid);
  await chatCall(app, 'chat.stop', { id: first.runId });
  for (let attempt = 0; attempt < 30 && processExists(first.pid); attempt++) await delay(100);
  assert.equal(processExists(first.pid), false, 'The stopped CLI is gone.');
  // Longer than the time a cancelled turn has to answer before its worker is given up on.
  await delay(2000);
  assert.ok(processExists(second.pid), 'The other CLI still runs.');
  await chatCall(app, 'chat.stop', { id: second.runId });
  await Promise.all([first.ended, second.ended]);
});

async function waitingReply(app: HttpFixture) {
  const { id: conversationId } = created.parse(await chatCall(app, 'chat.conversation.create', {}));
  const runId = randomUUID();
  const reply = await app.post('/api/chat', { provider: 'claude', conversationId, message: 'wait for fixture stop', runId }, AbortSignal.timeout(30_000));
  const reader = reply.body!.getReader();
  const decoder = new TextDecoder();
  let wire = '';
  while (waitingPid(wire) === undefined) {
    const chunk = await reader.read();
    assert.ok(!chunk.done, wire);
    wire += decoder.decode(chunk.value, { stream: true });
  }
  const ended = (async () => {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) wire += decoder.decode(chunk.value, { stream: true });
    assert.match(wire, /event: end\ndata: {"status":"canceled"}/);
  })();
  return { runId, pid: waitingPid(wire)!, ended };
}
