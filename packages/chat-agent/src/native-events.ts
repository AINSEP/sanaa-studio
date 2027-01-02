import { randomUUID } from 'node:crypto';
import { classifyAgentServiceFailure } from '@jini-ai/agent-runtime';
import { createStreamingRedactor, redactSecrets } from '@jini-ai/core/redaction';
import { chatTextChunks, chatEvent, Refusal, SessionLost, type ChatEvent } from '@sanaa/contracts';
import { z } from 'zod';
import type { externalDriver } from './external-driver.js';
import type { NativeId } from './profile.js';

// A CLI that reports no figure sends null or nothing; one that cannot be shown is dropped, not the whole event.
const figure = z.number().nonnegative().optional().catch(undefined);
const count = z.number().int().nonnegative().optional().catch(undefined);

const payload = z.discriminatedUnion('type', [
  z.object({ type: z.literal('usage'), stopReason: z.string().nullish(),
    usage: z.object({ input_tokens: z.number().optional(), output_tokens: z.number().optional() }).nullish(),
    costUsd: figure, cumulativeCostUsd: figure, durationMs: figure, costSessionId: z.string().min(1).max(256).optional().catch(undefined),
    // Codex: the last model call's input, and a resumed run whose totals also count earlier replies.
    lastCallInputTokens: count, includesEarlierTurns: z.literal(true).optional().catch(undefined) }),
  // No length cap here: a CLI may send a whole reply at once. `send` splits it to fit the event limit.
  z.object({ type: z.literal('text_delta'), delta: z.string() }),
  z.object({ type: z.literal('tool_use'), id: z.string().nullish(), name: z.string() }),
  z.object({ type: z.literal('tool_result'), toolUseId: z.string(), isError: z.boolean().optional() }),
  // The daemon labels its model receipts; any later CLI-reported model arrives as an observation or a switch.
  z.object({ type: z.literal('status'), label: z.enum(['starting_model', 'observed_model', 'model_switch']), model: z.string().min(1).max(160) }),
]);

type NativeExit = { state: string; reason?: string | null; code?: number | null; signal?: string | null; authFailed?: boolean; sessionLost?: boolean; noDeleteCard?: boolean };

export function createNativeEvents({ emit, token, provider }: { emit(event: ChatEvent): void; token: string; provider: NativeId | typeof externalDriver }) {
  // One redactor per stream, so a credential split across deltas is still caught.
  const policy = { policy: 'exact-only', exactSecrets: [token], marker: '[redacted]' } as const;
  const redactor = createStreamingRedactor(policy);
  const clean = (value: string, max: number) => redactSecrets({ input: value }, policy).slice(0, max);
  const tools = nativeTools({ clean, provider, publish: value => publishEvent(emit, value) });
  let hasText = false;
  let hasToolActivity = false;
  let stopReason: string | undefined;
  let noDeleteCard = false;
  const failed = (code: unknown) => { noDeleteCard ||= code === noDeleteCardCode; };
  function observe(value: unknown) {
    const parsed = payload.safeParse(value);
    if (!parsed.success) return;
    const event = parsed.data;
    switch (event.type) {
      case 'usage':
        stopReason = event.stopReason == null ? stopReason : clean(event.stopReason, 160);
        return publish(usageEvent({ ...event, stopReason: event.stopReason == null ? undefined : stopReason,
          costSessionId: event.costSessionId && clean(event.costSessionId, 256) }));
      case 'status':
        return publish({ kind: 'ext', name: 'model', data: { model: clean(event.model, 160) } });
      case 'text_delta':
        return text(event.delta);
      case 'tool_use':
        hasToolActivity = true;
        return tools.use(event);
      case 'tool_result':
        hasToolActivity = true;
        return tools.result(event);
    }
  }
  function text(delta: string) {
    hasText ||= delta.trim().length > 0;
    send(redactor.push(delta));
  }
  function send(redacted: string) {
    if (!redacted) return;
    for (const chunk of chatTextChunks(redacted)) publish({ kind: 'text', text: chunk });
  }
  const publish = (value: unknown) => publishEvent(emit, value);
  function finish(exit: NativeExit) {
    send(redactor.flush());
    if (exit.state === 'succeeded' && (exit.reason ?? stopReason) === 'output_limit') {
      return publish({ kind: 'status', code: 'output_limit', label: 'The CLI reached its output limit.' });
    }
    const closing = closingText({ ...exit, noDeleteCard }, { reason: stopMessage(stopReason), hasText, hasToolActivity });
    if (closing) publish({ kind: 'text', text: closing });
  }
  return { observe, failed, finish, hasText: () => hasText };
}

/** An empty answer would read as a call that gave none. This says why there is nothing to show, and nothing about the call. */
const notKept = (isError: boolean) => isError ? 'This call failed. Studio does not keep its error text.' : 'Studio does not keep what this call answered.';

function nativeTools({ provider, clean, publish }: {
  provider: NativeId | typeof externalDriver;
  clean(value: string, max: number): string; publish(value: unknown): void;
}) {
  const ids = new Map<string, string>();
  return {
    use(event: Extract<z.infer<typeof payload>, { type: 'tool_use' }>) {
      if (studioTool(event.name, provider)) return;
      // Keep a separate ID for each call when its original identifier cannot be sent.
      const id = event.id && event.id.length <= 256 && clean(event.id, 256) === event.id ? event.id : randomUUID();
      if (event.id) ids.set(event.id, id);
      publish({ kind: 'tool_use', id, name: clean(event.name, 160) || 'native tool', input: null });
    },
    result(event: Extract<z.infer<typeof payload>, { type: 'tool_result' }>) {
      const id = ids.get(event.toolUseId);
      if (!id) return;
      ids.delete(event.toolUseId);
      publish({ kind: 'tool_result', toolUseId: id, content: notKept(event.isError === true), isError: event.isError === true });
    },
  };
}

function publishEvent(emit: (event: ChatEvent) => void, value: unknown) {
  const result = chatEvent.safeParse(value);
  if (result.success) emit(result.data);
}

// A normally finished turn with tool activity but no text is a success; anything else without text is a failure.
function closingText(exit: NativeExit, turn: { reason?: string; hasText: boolean; hasToolActivity: boolean }) {
  const { reason, hasText, hasToolActivity } = turn;
  if (exit.state !== 'succeeded') {
    const hasOutput = hasText || hasToolActivity;
    const message = failureMessage(exit, { reason, hasOutput });
    throw exit.sessionLost && !hasOutput ? new SessionLost(message) : new Refusal('unavailable', message);
  }
  if (hasText) return undefined;
  if (reason || !hasToolActivity) throw new Refusal('unavailable', reason ?? 'The CLI finished without a reply.');
  return 'Done — no summary was written.';
}

export const cliSignInMessage = 'The CLI reported an authentication problem. Sign in and try again.';

export const noDeleteCardCode = 'DELETE_APPROVAL_UNAVAILABLE';
export const noDeleteCardMessage = 'This CLI cannot show the delete approval card. Update the CLI and try again.';

export function cliAuthFailure(message: string, code?: unknown) {
  return code === 'AUTH_REQUIRED' || code === 'AGENT_AUTH_REQUIRED' || classifyAgentServiceFailure({ text: message }) === 'AGENT_AUTH_REQUIRED';
}

export function cliUsageLimit(message: string, code?: unknown) {
  // These CLI wording adjustments can go once Jini knows them.
  const text = message.replace(/\b(?:disk quota exceeded|context limit reached)\b/gi, '');
  return code === 'RATE_LIMITED' || code === 'usage_limit_reached'
    || classifyAgentServiceFailure({ text }) === 'RATE_LIMITED'
    || /\b(?:out of credits|usage_limit_reached|exhausted your weekly allowance)\b/i.test(text);
}

// Jini classifies sign-in, rate-limit and upstream failures, but not a resume id the CLI no longer knows.
// In order: Claude Code, `codex exec`, Codex app-server through Jini, OpenCode.
const lostSession = /no conversation found with session id|no rollout found for (?:thread|conversation) id|refused thread\/resume|session not found/i;

export function cliSessionLost(message: string) {
  return lostSession.test(message);
}

function failureMessage({ state, code, signal, authFailed, noDeleteCard }: NativeExit, { reason, hasOutput }: { reason?: string; hasOutput: boolean }) {
  if (state === 'cancelled') return 'The CLI reply was cancelled.';
  // Jini’s own reason comes before the process’s signal or exit code.
  if (noDeleteCard) return noDeleteCardMessage;
  if (authFailed) return cliSignInMessage;
  if (signal) return `The CLI was stopped by ${signal}.`;
  if (code != null && code !== 0) return `The CLI exited with code ${code}.`;
  return reason ?? (hasOutput ? 'The CLI did not complete the reply.' : 'The CLI finished without a reply.');
}

function stopMessage(reason?: string) {
  switch (reason) {
    case 'max_tool_turns': return 'The CLI reached its tool step limit.';
    case 'max_tokens':
    case 'length': return 'The CLI reached its output limit.';
    case 'refusal': return 'The CLI reported that the model refused the reply.';
    case 'error': return 'The CLI reported an error.';
    default: return undefined;
  }
}

// Studio calls get authoritative rows at the MCP server. Avoid storing native arguments or terminal output.
// OpenCode names MCP tools server_tool, so Studio's tools arrive as jini_*.
function studioTool(name: string, provider: NativeId | typeof externalDriver) {
  return name.startsWith('mcp__jini__') || (provider === 'opencode' && name.startsWith('jini_'));
}

// Keep counts, cost, time and the one actionable stop reason. Vendor metadata stays in the worker.
function usageEvent(event: Extract<z.infer<typeof payload>, { type: 'usage' }>) {
  const { costUsd, cumulativeCostUsd, costSessionId, durationMs, lastCallInputTokens, includesEarlierTurns } = event;
  return { kind: 'usage', inputTokens: event.usage?.input_tokens, outputTokens: event.usage?.output_tokens,
    costUsd, cumulativeCostUsd, costSessionId, durationMs, lastCallInputTokens, includesEarlierTurns,
    stopReason: event.stopReason === 'max_tool_turns' ? event.stopReason : undefined };
}
