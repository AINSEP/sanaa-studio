import { approvalDecision, chatInput, chatTitle, defineTool, empty, exampleId, id, providerId, providerQuery, Refusal, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import type { createChat } from './service.js';

const risk = {
  'chat.providers': 'read', 'chat.provider.select': 'write', 'chat.history': 'read',
  'chat.conversation.list': 'read', 'chat.conversation.create': 'write', 'chat.conversation.rename': 'write', 'chat.conversation.delete': 'irreversible',
  'chat.send': 'write', 'chat.stop': 'write', 'chat.approval.respond': 'write',
} satisfies Record<string, Risk>;

export function chatTools(required: {
  chat: ReturnType<typeof createChat>; approve(input: z.output<typeof approvalDecision>): unknown;
  /** Test hosts only: the agent may answer its own approval cards. */
  agentSelfApproval?: boolean;
}) {
  const { chat, approve, agentSelfApproval } = required;
  return { derived: risk, tools: [
    defineTool({ id: 'chat.providers', risk: 'read', description: 'Check installed chat CLIs and their subscription sign-in status.', keywords: ['CLI', 'login', 'provider', 'setup'],
      input: providerQuery, example: {}, run: chat.inventory }),
    defineTool({ id: 'chat.provider.select', risk: 'write', description: 'Choose a chat CLI or the local tool console for future Studio replies.',
      input: z.strictObject({ provider: providerId }), example: { provider: 'local' }, run: ({ provider }) => chat.select(provider) }),
    defineTool({ id: 'chat.history', risk: 'read', description: 'Read the messages of a local owner’s Studio conversation.',
      input: z.strictObject({ conversationId: id.optional() }), example: {}, run: ({ conversationId }) => chat.read(conversationId) }),
    defineTool({ id: 'chat.conversation.list', risk: 'read', description: 'List the local owner’s Studio conversations.',
      input: empty, example: {}, run: () => chat.list() }),
    defineTool({ id: 'chat.conversation.create', risk: 'write', description: 'Create an empty Studio conversation.',
      input: empty, example: {}, run: () => chat.create() }),
    defineTool({ id: 'chat.conversation.rename', risk: 'write', description: 'Rename a Studio conversation.',
      input: z.strictObject({ id, title: chatTitle }), example: { id: exampleId, title: 'Project notes' },
      run: input => chat.rename(input) }),
    defineTool({ id: 'chat.conversation.delete', risk: 'irreversible', description: 'Delete a Studio conversation and its transcript.',
      input: z.strictObject({ id }), example: { id: exampleId },
      run: async ({ id }) => { await chat.delete(id); return { deleted: true }; } }),
    defineTool({ id: 'chat.send', risk: 'write', approval: 'agent', description: 'Send a message in a Studio dialogue and return its streaming run ID.',
      input: chatInput, example: { message: 'Find a tool', provider: 'local' }, run: chat.start }),
    defineTool({ id: 'chat.stop', risk: 'write', serialize: false, description: 'Stop an active Studio chat reply.',
      input: z.strictObject({ id }), example: { id: exampleId }, run: ({ id }) => { const run = chat.run(id); run?.stop(); return { stopped: Boolean(run) }; } }),
    defineTool({ id: 'chat.approval.respond', risk: 'write', serialize: false, description: 'Approve once or decline the exact action held for human review.',
      input: approvalDecision, example: { id: exampleId, approve: false }, run: (input, { caller }) => {
        if (caller === 'agent' && !agentSelfApproval) throw new Refusal('approval_self_response', 'Only the owner can answer an approval card.');
        return approve(input);
      } }),
  ] };
}
