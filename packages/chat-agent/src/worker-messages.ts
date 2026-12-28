import { chatAgent, chatEvent, cliApprovalAnswer, cliApprovalRequest, id, providerId, providerStatuses, refusalCode, workerTurn } from '@sanaa/contracts';
import { z } from 'zod';

export const workerRequest = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('run'), turn: workerTurn }),
  z.strictObject({ type: z.literal('inventory'), id, refresh: z.boolean(), first: providerId.optional(), early: z.boolean().optional() }),
  z.strictObject({ type: z.literal('agents'), id, refresh: z.boolean(), personal: z.boolean(), first: providerId.optional() }),
  z.strictObject({ type: z.literal('cancel'), id }),
  z.strictObject({ type: z.literal('approval'), id, ask: id, answer: cliApprovalAnswer }),
]);
export const workerReply = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('event'), id, event: chatEvent }),
  z.strictObject({ type: z.literal('spawned'), id }),
  /** A running turn asks the owner, and later may withdraw that question. `ask` names it. */
  z.strictObject({ type: z.literal('approval'), id, ask: id, request: cliApprovalRequest }),
  z.strictObject({ type: z.literal('approval_withdrawn'), id, ask: id }),
  z.strictObject({ type: z.literal('done'), id, session: workerTurn.shape.session }),
  z.strictObject({ type: z.literal('inventory'), id, providers: providerStatuses }),
  z.strictObject({ type: z.literal('agents'), id, agents: z.array(chatAgent).max(8) }),
  z.strictObject({ type: z.literal('failed'), id, message: z.string().max(250),
    code: refusalCode.optional(), detail: z.string().max(500).optional(),
    /** Set only for a `SessionLost`, so the host can tell it from a failure the saved session survives. */
    sessionLost: z.literal(true).optional() }),
]);
