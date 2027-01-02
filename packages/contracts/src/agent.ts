import { z } from 'zod';
import { id, Refusal, toolId } from './tools.js';
import { approvalSentence } from './approval-subject.js';
import { cliCapabilities } from './settings.js';

export const providerId = z.enum(['claude', 'codex', 'gemini', 'opencode', 'local', 'external-driver']);
/** What a person or the AI may choose and Studio may save. The external driver is for tests only. */
export const chosenProvider = providerId.exclude(['external-driver']);
export const cliId = providerId.exclude(['local']);
export const providerStatus = z.strictObject({
  id: cliId, installed: z.boolean(), auth: z.enum(['signed-in', 'signed-out', 'unknown', 'unsupported']),
  /** The one model Studio would launch for this provider, when it has a pin. */
  model: z.string().min(1).max(160).optional(),
  /** Set while this CLI's sign-in is still being checked, so `installed` and `auth` are not known yet. */
  checking: z.literal(true).optional(),
});
export const providerStatuses = z.array(providerStatus).max(cliId.options.length);
export const providerQuery = z.strictObject({ refresh: z.boolean().default(false),
  /** Answer once the selected CLI is checked, while the others are still `checking`. */
  early: z.boolean().optional() });
export const threadId = '7ac47316-04b8-434c-80b4-100aacae9f08';

/** The longest one chat reply may run. A tool call inside it, approval wait included, may take that long. */
export const chatRunMs = 15 * 60_000;
// Backstop even when a worker or a job keeps reporting activity indefinitely.
export const chatRunCeilingMs = 24 * 60 * 60_000;
export const chatMessageLimit = 20_000;
export const chatTitle = z.string().trim().min(1).max(500);
/** A CLI's own effort level name. Jini checks it against the model at launch, so Studio does not keep its own list. */
export const chatEffort = z.string().regex(/^[a-z_-]{1,24}$/);
/** A CLI model id. It reaches the launch arguments, so it can never start with a dash or hold spaces. */
export const chatModel = z.string().regex(/^[^-\s][^\s]{0,159}$/);
/** An absolute folder on this computer: POSIX, drive letter or UNC. */
export const chatFolder = z.string().max(4096).regex(/^(?:\/|[A-Za-z]:[\\/]|\\\\)[^\0\n\r]*$/);
/** Far more files than a person attaches to one message. Each is a file on disk, and only its name reaches the model. */
export const chatAttachmentLimit = 1000;
const attachmentKind = z.enum(['image', 'file']);
/** An uploaded file as `POST /api/attachments` answers it. `path` is an opaque one-run reference, not a file path. */
export const chatAttachment = z.object({
  path: z.string().regex(/^attachment:[a-f0-9-]{36}$/), name: z.string().min(1).max(255), kind: attachmentKind,
  size: z.number().int().nonnegative().optional(),
});
/** An attachment claimed for the running turn: `id` is the upload reference, `path` the file the run may read. */
export const claimedAttachment = z.strictObject({
  id: chatAttachment.shape.path, name: chatAttachment.shape.name, kind: attachmentKind, size: z.number().optional(), path: chatFolder,
});
/** What a conversation runs with. An absent field means Studio's own default. */
export const chatSettings = z.strictObject({
  provider: chosenProvider.optional(), model: chatModel.optional(), reasoning: chatEffort.optional(), folder: chatFolder.optional(),
});
/** A change to them: absent keeps the value, `null` clears it. A new provider drops the old model and effort. */
export const chatSettingsChange = z.strictObject({
  conversationId: id.optional(), provider: chosenProvider.optional(), model: chatModel.nullable().optional(),
  reasoning: chatEffort.nullable().optional(), folder: chatFolder.nullable().optional(),
});
const option = z.object({ id: z.string().max(160), label: z.string().max(200) });
export const chatModelOption = option.extend({
  identityKind: z.enum(['concrete', 'alias', 'routing-mode']).optional(), resolvedId: z.string().max(160).optional(),
  reasoning: z.array(option).optional(), defaultReasoning: z.string().max(160).optional(),
});
/**
 * One runtime as `GET /api/agents` lists it (Jini's AgentSummary shape). Parsing drops every other field, so paths,
 * environment and credentials from discovery never leave the worker.
 */
export const chatAgent = z.object({
  id: z.string().max(40), name: z.string().max(80), available: z.boolean(), authStatus: z.enum(['ok', 'missing', 'unknown']),
  retiredReason: z.string().max(160).optional(), version: z.string().max(80).optional(), models: z.array(chatModelOption).optional(), reasoningOptions: z.array(option).optional(),
  defaultReasoning: z.string().max(160).optional(), supportsCustomModel: z.boolean().optional(),
  supportsConcreteModelSelection: z.boolean().optional(),
  /** Where the model list came from, so the picker can tell a live list from a fallback. */
  modelCatalog: z.object({ source: z.enum(['cli', 'rpc', 'provider-api', 'cli-cache', 'config-file', 'history', 'offline-fallback']), freshness: z.enum(['fresh', 'stale', 'offline-fallback']), fetchedAt: z.string(), expiresAt: z.string(),
    coverage: z.enum(['account', 'provider', 'configured', 'observed']), launchFingerprint: z.string().max(200),
    /** Always empty: the rows are in `models`, and diagnostics stay in the worker. */
    models: z.tuple([]), diagnostics: z.tuple([]) }).optional(),
  /** The model a turn without a pick launches. */
  defaultModelResolution: z.object({ status: z.literal('resolved'), id: z.string().max(160), selectionId: z.string().max(160),
    source: z.literal('config-file'), resolvedAt: z.string(), launchFingerprint: z.string() }).optional(),
});
export const conversation = z.object({ id, title: z.string().nullable(), messageCount: z.number(), updatedAt: z.number() });
export type Conversation = z.output<typeof conversation>;

/** Where the owner was when they sent a message: the page path and IDs only, never titles or other user text. */
export const pageSnapshot = z.strictObject({
  route: z.string().max(200).regex(/^(?:\/[a-z0-9-]+)+$/),
  selectedIds: z.array(id),
  folderId: id.nullable().optional(), documentId: id.optional(), artboardId: id.optional(), layerId: id.optional(),
  jobId: id.optional(), brandId: id.optional(), fontId: id.optional(),
});

export const chatInput = z.strictObject({
  message: z.string().trim().max(chatMessageLimit), provider: providerId.default('local'),
  conversationId: id.optional(), runId: id.optional(), reasoning: chatEffort.optional(),
  userMessageId: id.optional(), assistantMessageId: id.optional(), page: pageSnapshot.optional(),
  /** Absent fields use the conversation's saved settings. */
  model: chatModel.optional(), workingDirectory: chatFolder.optional(),
  attachments: z.array(chatAttachment).max(chatAttachmentLimit).optional(),
  /** The Studio tab the chat is in. The reply's editor tools reach only the editors open there. */
  tab: id.optional(),
}).refine(input => input.message || input.attachments?.length, { path: ['message'], message: 'Send a message or a file.' });
export const approvalDecision = z.strictObject({ id, approve: z.boolean() });
export const approvalCard = z.strictObject({ id, tool: toolId, label: z.string().max(160).optional(), subject: approvalSentence.optional(), input: z.json(), expiresAt: z.number() });
/** The model the CLI reported for a turn. It rides Jini's `ext` envelope, so stored and streamed turns both keep it. */
export const modelEvent = z.strictObject({ kind: z.literal('ext'), name: z.literal('model'), data: z.strictObject({ model: z.string().min(1).max(160) }) });
/** Cost and time as the CLI reported them. Jini works out each turn's charge and the running total from these. */
const usageEvent = z.strictObject({ kind: z.literal('usage'), inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(), stopReason: z.literal('max_tool_turns').optional(),
  costUsd: z.number().nonnegative().optional(), cumulativeCostUsd: z.number().nonnegative().optional(),
  costSessionId: z.string().min(1).max(256).optional(), durationMs: z.number().nonnegative().optional(),
  lastCallInputTokens: z.number().int().nonnegative().optional(), includesEarlierTurns: z.literal(true).optional() });
const chatTextLimit = 24_000;
// A large delta or redaction can pass the outgoing cap. Split only between surrogate pairs.
export function chatTextChunks(value: string) {
  const chunks: string[] = [];
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + chatTextLimit, value.length);
    if (end < value.length && splitsPair(value, end)) end -= 1;
    chunks.push(value.slice(start, end));
    start = end;
  }
  return chunks.length > 0 ? chunks : [value];
}

function splitsPair(value: string, index: number) {
  const before = value.charCodeAt(index - 1);
  const after = value.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

export const chatEvent = z.discriminatedUnion('kind', [
  usageEvent,
  z.strictObject({ kind: z.literal('status'), code: z.literal('output_limit'), label: z.string().max(160) }),
  z.strictObject({ kind: z.literal('text'), text: z.string().max(chatTextLimit) }),
  z.strictObject({ kind: z.literal('tool_use'), id: z.string().min(1).max(256), name: z.string().min(1).max(160), input: z.json() }),
  z.strictObject({ kind: z.literal('tool_result'), toolUseId: z.string().min(1).max(256), content: z.string().max(4096), isError: z.boolean(),
    media: z.array(z.strictObject({ type: z.literal('image'), mimeType: z.string(), url: z.string().regex(/^\/api\/assets\/[a-f0-9-]{36}$/) })).optional() }),
  modelEvent,
]);
export const chatMessage = z.object({
  id: z.string(), role: z.enum(['user', 'assistant']), content: z.string(), agentId: z.string().optional(),
  createdAt: z.number().optional(), events: z.array(chatEvent).optional(), runId: id.optional(),
  attachments: z.array(chatAttachment).optional(),
  runStatus: z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled']).optional(),
});

/** The action the CLI asks the owner to review on a chat card. */
export const cliApprovalRequest = z.strictObject({
  title: z.string(), warning: z.string(), personalTool: z.literal(true).optional(), details: z.array(z.strictObject({ label: z.string(), value: z.string() })),
});
/** The owner's answer, in Jini's shape, so a "no" never reads like a card that nobody answered. */
export const cliApprovalAnswer = z.discriminatedUnion('confirmed', [
  z.strictObject({ confirmed: z.literal(true) }),
  z.strictObject({ confirmed: z.literal(false), reason: z.enum(['declined', 'expired', 'abandoned']) }),
]);
export const workerTurn = z.strictObject({
  /** Session receipts for Jini's turn charge projection. Never part of the CLI prompt. */
  priorUsage: z.array(usageEvent).optional(),
  id, message: chatInput.shape.message, provider: providerId, reasoning: chatEffort.optional(), history: z.string().max(120_000),
  page: pageSnapshot.optional(), model: chatModel.optional(), workingDirectory: chatFolder.optional(),
  attachments: z.array(claimedAttachment).max(chatAttachmentLimit).optional(),
  /** The Studio conversation; Jini keeps one live CLI per conversation. Absent runs one-shot. */
  conversationId: id.optional(),
  endpoint: z.url().refine(url => /^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(url)),
  token: z.string().regex(/^[0-9a-f]{64}$/), session: z.string().min(1).max(256).optional(),
  /** Launch the CLI with the owner's personal setup (Studio's personalCliTools setting). Absent launches app-only. */
  personal: z.boolean().optional(),
  /** Launch the CLI with full native access, limited to these abilities. Absent locks it to Studio's MCP tools. */
  fullAccess: cliCapabilities.optional(),
  /** Allow Jini to keep this conversation live between replies. Absent keeps the existing default. */
  alwaysOn: z.boolean().optional(),
  incidentId: z.string().max(32).optional(),
  trace: z.strictObject({ traceId: z.string().regex(/^[\w-]{1,64}$/), spanId: z.string().regex(/^[\w-]{1,64}$/) }).optional(),
});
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
export type ChosenProvider = z.output<typeof chosenProvider>;
export type ProviderStatus = z.output<typeof providerStatus>;
export type WorkerTurn = z.output<typeof workerTurn>;
export type CliApprovalRequest = z.output<typeof cliApprovalRequest>;
export type CliApprovalAnswer = z.output<typeof cliApprovalAnswer>;
/** Puts a card in the chat and waits for the owner. The card is withdrawn when `signal` aborts. */
export type ConfirmCliAction = (request: CliApprovalRequest, signal: AbortSignal) => Promise<CliApprovalAnswer>;
export type ChatAttachmentRef = z.output<typeof chatAttachment>;
export type ClaimedAttachment = z.output<typeof claimedAttachment>;
export type ChatSettings = z.output<typeof chatSettings>;
export type ChatSettingsChange = z.output<typeof chatSettingsChange>;
export type ChatAgent = z.output<typeof chatAgent>;
