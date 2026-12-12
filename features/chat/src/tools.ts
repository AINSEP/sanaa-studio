import { approvalDecision, chatInput, chatTitle, defineTool, empty, exampleId, id, providerId, providerQuery, Refusal, type Invocation, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import type { createChat } from './service.js';

const risk = {
  'chat.providers': 'read', 'chat.provider.select': 'write', 'chat.history': 'read',
  'chat.conversation.list': 'read', 'chat.conversation.create': 'write', 'chat.conversation.rename': 'write', 'chat.conversation.delete': 'irreversible',
  'chat.send': 'write', 'chat.stop': 'write', 'chat.approval.respond': 'write',
} satisfies Record<string, Risk>;

function owner(context: Invocation) {
  if (context.caller !== 'owner') throw new Refusal('unavailable', 'Only the owner can manage the Studio chat.');
}

export function chatTools(required: {
  chat: ReturnType<typeof createChat>; approve(input: z.output<typeof approvalDecision>): unknown;
}) {
  const { chat, approve } = required;
  return { derived: risk, tools: [
    defineTool({ id: 'chat.providers', risk: 'read', description: 'Check installed chat CLIs and their subscription sign-in status.', keywords: ['CLI', 'login', 'provider', 'setup'],
      input: providerQuery, example: {}, run: chat.inventory }),
    defineTool({ id: 'chat.provider.select', ownerOnly: true, risk: 'write', description: 'Choose a subscription CLI or the local tool console for future Studio replies.',
      input: z.strictObject({ provider: providerId }), example: { provider: 'local' }, run: ({ provider }, ctx) => { owner(ctx); return chat.select(provider); } }),
    defineTool({ id: 'chat.history', ownerOnly: true, risk: 'read', description: 'Read the messages of a local owner’s Studio conversation.',
      input: z.strictObject({ conversationId: id.optional() }), example: {}, run: ({ conversationId }, ctx) => { owner(ctx); return chat.read(conversationId); } }),
    defineTool({ id: 'chat.conversation.list', ownerOnly: true, risk: 'read', description: 'List the local owner’s Studio conversations.',
      input: empty, example: {}, run: (_, ctx) => { owner(ctx); return chat.list(); } }),
    defineTool({ id: 'chat.conversation.create', ownerOnly: true, risk: 'write', description: 'Create an empty Studio conversation.',
      input: empty, example: {}, run: (_, ctx) => { owner(ctx); return chat.create(); } }),
    defineTool({ id: 'chat.conversation.rename', ownerOnly: true, risk: 'write', description: 'Rename a Studio conversation.',
      input: z.strictObject({ id, title: chatTitle }), example: { id: exampleId, title: 'Project notes' },
      run: (input, ctx) => { owner(ctx); return chat.rename(input); } }),
    defineTool({ id: 'chat.conversation.delete', ownerOnly: true, risk: 'irreversible', description: 'Delete a Studio conversation and its transcript.',
      input: z.strictObject({ id }), example: { id: exampleId },
      run: async ({ id }, ctx) => { owner(ctx); await chat.delete(id); return { deleted: true }; } }),
    defineTool({ id: 'chat.send', ownerOnly: true, risk: 'write', description: 'Start a Studio dialogue turn as the owner and return its streaming run ID.',
      input: chatInput, example: { message: 'Find a tool', provider: 'local' }, run: (input, ctx) => { owner(ctx); return chat.start(input); } }),
    defineTool({ id: 'chat.stop', ownerOnly: true, risk: 'write', serialize: false, description: 'Stop an active Studio chat reply.',
      input: z.strictObject({ id }), example: { id: exampleId }, run: ({ id }, ctx) => { owner(ctx); const run = chat.run(id); run?.stop(); return { stopped: Boolean(run) }; } }),
    defineTool({ id: 'chat.approval.respond', ownerOnly: true, risk: 'write', serialize: false, description: 'Approve once or decline the exact action held for human review.',
      input: approvalDecision, example: { id: exampleId, approve: false }, run: (input, ctx) => { owner(ctx); return approve(input); } }),
  ] };
}
