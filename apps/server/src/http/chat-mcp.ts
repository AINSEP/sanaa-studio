import { randomUUID } from 'node:crypto';
import { json, refuse, toolCall, type Outcome } from '@sanaa/contracts';
import type { Approval } from '../approvals.js';
import type { compose } from '../composition/index.js';
import { metaTool } from './meta.js';

type Host = Awaited<ReturnType<typeof compose>>;
type Run = NonNullable<ReturnType<Host['chat']['authorized']>>;
type Request = { host: Host; run: Run; name: string; input: unknown };
const invocation = toolCall.omit({ approval: true });
export async function chatMcp(required: Request) {
  const { host, run, name, input } = required;
  if (run.signal.aborted) return refuse('unavailable', 'This agent run is no longer active.');
  run.mcpReady();
  const parsed = name === 'invoke' ? invocation.safeParse(input) : undefined;
  const callId = randomUUID();
  const tool = parsed?.success ? parsed.data.id : name;
  run.emit({ kind: 'tool_use', name: tool, id: callId, input: preview(parsed?.success ? parsed.data.input : input) });
  const result = await execute({ host, run, name, input }, parsed);
  run.emit({ kind: 'tool_result', toolUseId: callId, content: JSON.stringify(result).slice(0, 4096), isError: !result.ok });
  return result;
}

async function execute({ host, run, name, input }: Request, call?: ReturnType<typeof invocation.safeParse>) {
  if (!call) return metaTool(host, name, input);
  if (!call.success) return refuse('invalid_input', 'Send a tool ID and input object. Only the owner can attach approval.');
  return invoke({ host, run, call: call.data });
}

async function invoke({ host, run, call }: { host: Host; run: Run; call: { id: string; input: unknown } }): Promise<Outcome> {
  let review: Approval | undefined;
  const result = await host.dispatcher.call(call, 'agent', { signal: run.signal, onApproval: entry => { review = entry; } });
  if (!review) return result;
  const entry: Approval = review;
  run.emit({ kind: 'tool_use', name: 'studio_approval', id: entry.id, input: entry });
  const accepted = await host.approvals.wait(entry, run.signal);
  const outcome = accepted ? await host.dispatcher.call({ id: entry.tool, input: entry.input, approval: entry.id }, 'owner', { signal: run.signal })
    : refuse('approval_required', 'The owner declined the action or the approval expired.');
  run.emit({ kind: 'tool_result', toolUseId: entry.id, content: outcome.ok ? 'Approved and completed.' : outcome.message, isError: !outcome.ok });
  return outcome;
}

function preview(value: unknown) {
  const parsed = json.safeParse(value);
  return parsed.success && JSON.stringify(parsed.data).length < 4096 ? parsed.data : null;
}
