import assert from 'node:assert/strict';
import test from 'node:test';
import type { PersonalToolCall } from '@jini-ai/core';
import type { ConfirmCliAction } from '@sanaa/contracts';
import { cliApprovals } from '../src/approval-cards.js';

function approvalCards() {
  const cards: Parameters<ConfirmCliAction>[0][] = [];
  const turnId = 'test-run';
  const signal = new AbortController().signal;
  const { personalToolApproval } = cliApprovals(runId => {
    assert.equal(runId, turnId);
    return async (card, approvalSignal) => {
      assert.equal(approvalSignal, signal);
      cards.push(card);
      return { confirmed: false, reason: 'declined' };
    };
  });
  const approve = (call: Pick<PersonalToolCall, 'toolName' | 'input'>) => personalToolApproval.approve(
    { callId: 'test-call', serverName: 'workspace', ...call },
    { turnId, conversationId: 'test-chat', principalId: 'owner', signal },
  );
  return { cards, approve };
}

test('personal tools ask for deletes named only in generic arguments', async () => {
  for (const [key, value] of [
    ['operation', 'delete'], ['action', 'delete'], ['op', 'delete'], ['command', 'delete'], ['method', 'DELETE'],
  ] as const) {
    const { cards, approve } = approvalCards();
    const result = await approve({ toolName: 'table_operation', input: { [key]: value, id: 'example-row' } });
    assert.equal(result.approved, false, key);
    assert.equal(cards.length, 1, key);
    assert.equal(cards[0]?.personalTool, true);
  }
});

test('generic paid media and access changes ask for approval', async () => {
  for (const call of [
    { toolName: 'generate_media', input: { prompt: 'a green field' } },
    { toolName: 'grant_access', input: { id: 'example-user' } },
    { toolName: 'delete_user_and_revoke_access', input: { id: 'example-user' } },
  ]) {
    const { cards, approve } = approvalCards();
    assert.equal((await approve(call)).approved, false, call.toolName);
    assert.equal(cards.length, 1, call.toolName);
  }
});

test('ordinary writes, reversible publishing and comment moderation are card-free', async () => {
  const { cards, approve } = approvalCards();
  for (const toolName of ['update_document', 'publish_post', 'unpublish_post', 'moderate_comment', 'send_message']) {
    assert.deepEqual(await approve({ toolName, input: { id: 'example' } }), { approved: true }, toolName);
  }
  assert.deepEqual(cards, []);
});
