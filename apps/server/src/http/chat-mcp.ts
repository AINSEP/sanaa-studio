import { chatJobs } from '../adapters/jini/job-records.js';
import { randomUUID } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import type { ApprovalAnswer } from '@jini-ai/core';
import { redactValue, redactValueInTurns } from '@jini-ai/core/redaction';
import type { ChatService } from '@sanaa/chat';
import { json, refuse, type ChatEvent, type Outcome } from '@sanaa/contracts';
import type { Approval, createApprovals } from '../approvals.js';
import type { createDispatcher } from '../tool-operations.js';

export type McpRun = NonNullable<ReturnType<ChatService['authorized']>>;
export type McpOperations = { dispatcher: ReturnType<typeof createDispatcher>; approvals: ReturnType<typeof createApprovals> };
type Call = { id: string; input: unknown; signal?: AbortSignal };
const previewLimit = 4096;
const previewRedaction = { redactPii: false };

/** What the agent is told when a card ends without an approval. Only the first is the owner saying no. */
const unconfirmed: Record<Extract<ApprovalAnswer, { confirmed: false }>['reason'], string> = {
  declined: 'The owner declined the action.',
  expired: 'Nobody answered the approval card before it expired. The owner did not refuse.',
  abandoned: 'The approval card was withdrawn before anyone answered it. The owner did not refuse.',
};

export async function chatMcp(host: McpOperations, run: McpRun, call: Call) {
  const signal = call.signal ? AbortSignal.any([run.signal, call.signal]) : run.signal;
  if (signal.aborted) return refuse('unavailable', 'This agent run is no longer active.');
  run.mcpReady();
  const callId = randomUUID();
  // Even an invalid credential argument must stay out of the chat transcript.
  const input = call.id.startsWith('secrets.') || call.id === 'asset.save_generated' ? null : boundedPreview(call.input);
  run.emit({ kind: 'tool_use', name: call.id, id: callId, input });
  const result = await chatJobs.run(run.pendingJobs, () => invoke({ host, run, call: { id: call.id, input: call.input }, signal }));
  run.emit({ kind: 'tool_result', toolUseId: callId, content: await toolResultPreview(result), isError: !result.ok });
  return result;
}

async function invoke({ host, run, call, signal }: { host: McpOperations; run: McpRun; call: { id: string; input: unknown }; signal: AbortSignal }): Promise<Outcome> {
  let review: Approval | undefined;
  const result = await host.dispatcher.call(call, 'agent', { signal, chatSignal: run.signal, tab: run.tab, onApproval: entry => { review = entry; } });
  if (!review) return result;
  const entry: Approval = review;
  run.emit({ kind: 'tool_use', name: 'studio_approval', id: entry.id, input: entry });
  const answer = await host.approvals.wait(entry, signal);
  const outcome = answer.confirmed ? await host.dispatcher.call({ id: entry.tool, input: entry.input, approval: entry.id }, 'owner', { signal, tab: run.tab, agentResult: true })
    : refuse('approval_required', unconfirmed[answer.reason]);
  run.emit({ kind: 'tool_result', toolUseId: entry.id, content: outcome.ok ? 'Approved and completed.' : outcome.message, isError: !outcome.ok });
  return outcome;
}

export function boundedPreview(value: unknown): Extract<ChatEvent, { kind: 'tool_use' }>['input'] {
  const parsed = json.safeParse(value);
  if (!parsed.success || JSON.stringify(parsed.data).length >= previewLimit) return null;
  const masked = redactValue({ value: parsed.data }, previewRedaction);
  return JSON.stringify(masked).length < previewLimit ? masked : null;
}

/** The transcript keeps a bounded, masked preview while the caller receives the original result. */
export async function toolResultPreview(value: unknown) {
  const masked = await redactValueInTurns({ value }, { ...previewRedaction, turn: () => setImmediate() })
    .catch(() => null);
  return JSON.stringify(masked).slice(0, previewLimit);
}
