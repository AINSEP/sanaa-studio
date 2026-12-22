import { z } from 'zod';
import { id, Refusal, refusalCode, toolId } from './tools.js';

export const providerId = z.enum(['claude', 'codex', 'gemini', 'opencode', 'local', 'external-driver']);
export const cliId = providerId.exclude(['local']);
export const providerStatus = z.strictObject({
  id: cliId, installed: z.boolean(), auth: z.enum(['signed-in', 'signed-out', 'unknown', 'unsupported']),
  /** The one model Studio would launch for this provider, when it has a pin. */
  model: z.string().min(1).max(160).optional(),
});
export const providerStatuses = z.array(providerStatus).max(cliId.options.length);
export const providerQuery = z.strictObject({ refresh: z.boolean().default(false) });
export const threadId = '7ac47316-04b8-434c-80b4-100aacae9f08';

/** The longest one chat reply may run. A tool call inside it, approval wait included, may take that long. */
export const chatRunMs = 5 * 60_000;
export const chatTitle = z.string().trim().min(1).max(50);
export const chatEffort = z.enum(['low', 'medium', 'high']);
export const conversation = z.object({ id, title: z.string().nullable(), messageCount: z.number(), updatedAt: z.number() });
export type Conversation = z.output<typeof conversation>;

export const pageSnapshotSelectionLimit = 100;
/** Where the owner was when they sent a message: the page path and IDs only, never titles or other user text. */
export const pageSnapshot = z.strictObject({
  route: z.string().max(200).regex(/^(?:\/[a-z0-9-]+)+$/),
  selectedIds: z.array(id).max(pageSnapshotSelectionLimit),
  folderId: id.nullable().optional(), documentId: id.optional(), artboardId: id.optional(), layerId: id.optional(),
  jobId: id.optional(), brandId: id.optional(), fontId: id.optional(),
});

export const chatInput = z.strictObject({
  message: z.string().trim().min(1).max(8000), provider: providerId.default('local'),
  conversationId: id.optional(), runId: id.optional(), reasoning: chatEffort.optional(),
  userMessageId: id.optional(), assistantMessageId: id.optional(), page: pageSnapshot.optional(),
});
export const approvalDecision = z.strictObject({ id, approve: z.boolean() });
export const approvalCard = z.strictObject({ id, tool: toolId, label: z.string().max(160).optional(), input: z.json(), expiresAt: z.number() });
/** The model the CLI reported for a turn. It rides Jini's `ext` envelope, so stored and streamed turns both keep it. */
export const modelEvent = z.strictObject({ kind: z.literal('ext'), name: z.literal('model'), data: z.strictObject({ model: z.string().min(1).max(160) }) });
/** Cost and time as the CLI reported them. Jini works out each turn's charge and the running total from these. */
const usageEvent = z.strictObject({ kind: z.literal('usage'), inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(), stopReason: z.literal('max_tool_turns').optional(),
  costUsd: z.number().nonnegative().optional(), cumulativeCostUsd: z.number().nonnegative().optional(),
  costSessionId: z.string().min(1).max(256).optional(), durationMs: z.number().nonnegative().optional() });
export const chatEvent = z.discriminatedUnion('kind', [
  usageEvent,
  z.strictObject({ kind: z.literal('text'), text: z.string().max(24_000) }),
  z.strictObject({ kind: z.literal('tool_use'), id: z.string().min(1).max(256), name: z.string().min(1).max(160), input: z.json() }),
  z.strictObject({ kind: z.literal('tool_result'), toolUseId: z.string().min(1).max(256), content: z.string().max(4096), isError: z.boolean() }),
  modelEvent,
]);
export const chatMessage = z.object({
  id: z.string(), role: z.enum(['user', 'assistant']), content: z.string(), agentId: z.string().optional(),
  createdAt: z.number().optional(), events: z.array(chatEvent).optional(), runId: id.optional(),
  runStatus: z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled']).optional(),
});

export const workerTurn = z.strictObject({
  id, message: chatInput.shape.message, provider: providerId, reasoning: chatEffort.optional(), history: z.string().max(12000),
  page: pageSnapshot.optional(),
  /** The Studio conversation; Jini keeps one live CLI per conversation. Absent runs one-shot. */
  conversationId: id.optional(),
  endpoint: z.url().refine(url => /^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(url)),
  token: z.string().regex(/^[0-9a-f]{64}$/), session: z.string().min(1).max(256).optional(),
  /** Launch the CLI with the owner's personal setup (Studio's personalCliTools setting). Absent launches app-only. */
  personal: z.boolean().optional(),
  trace: z.strictObject({ traceId: z.string().regex(/^[\w-]{1,64}$/), spanId: z.string().regex(/^[\w-]{1,64}$/) }).optional(),
});
export const workerRequest = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('run'), turn: workerTurn }),
  z.strictObject({ type: z.literal('inventory'), id, refresh: z.boolean() }),
  z.strictObject({ type: z.literal('cancel'), id }),
]);
export const workerReply = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('event'), id, event: chatEvent }),
  z.strictObject({ type: z.literal('spawned'), id }),
  z.strictObject({ type: z.literal('done'), id, session: workerTurn.shape.session }),
  z.strictObject({ type: z.literal('inventory'), id, providers: providerStatuses }),
  z.strictObject({ type: z.literal('failed'), id, message: z.string().max(250),
    code: refusalCode.optional(), detail: z.string().max(500).optional(),
    /** Set only for a `SessionLost`, so the host can tell it from a failure the saved session survives. */
    sessionLost: z.literal(true).optional() }),
]);

/** The CLI no longer has the session this turn tried to resume, and nothing ran. Every other failure leaves that session usable. */
export class SessionLost extends Refusal {
  constructor(message: string) { super('unavailable', message); }
}
/** A CLI run that failed. The person reads the plain message; `detail` is the CLI's redacted text, for the host's record only. */
export class CliFailure extends Refusal {
  constructor(message: string, readonly detail: string) { super('unavailable', message); }
}
export type ChatInput = z.output<typeof chatInput>;
export type PageSnapshot = z.output<typeof pageSnapshot>;
export type ChatEvent = z.output<typeof chatEvent>;
export type ChatMessage = z.output<typeof chatMessage>;
export type ProviderId = z.output<typeof providerId>;
export type ProviderStatus = z.output<typeof providerStatus>;
export type WorkerTurn = z.output<typeof workerTurn>;
