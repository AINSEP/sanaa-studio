import { failure, ok, refuse, Refusal, toolCall, type Failure, type Invocation, type Outcome, type Tool } from '@sanaa/contracts';
import { createApprovals, type Approval } from './approvals.js';
import { droppedBy, operation, sqliteStorageCode, type createErrors } from './errors.js';
import { redactValue } from '@jini-ai/core/redaction';
import type { ZodError } from 'zod';

type DispatchOptions = { chatSignal?: AbortSignal; agentResult?: boolean; signal?: AbortSignal; onApproval?(entry: Approval): void };
/**
 * Which module activation owns a tool, whether that activation still accepts calls, and the signal that aborts when it
 * is uninstalled. Built-in tools have none.
 */
export type Activations = { tokenOf(toolId: string): string | undefined; open(token: string): boolean; signalOf(token: string): AbortSignal | undefined };

export function createDispatcher(required: { registry: ReadonlyMap<string, Tool>; errors: ReturnType<typeof createErrors>; approvals: ReturnType<typeof createApprovals>;
  activations?: Activations; audit?(input: { tool: string; caller: Invocation['caller']; state: string }): Promise<void> }, queue = createCallQueue()) {
  // A malformed or unknown id is caller text. Use a fixed name until registry lookup succeeds.
  const rejected = (result: Outcome<never>, name = 'tool.call') =>
    operation(required.errors, { name, work: async () => result });
  const activation = (tool: Tool) => required.activations?.tokenOf(tool.id);
  // A call queued behind a module uninstall, or behind a reinstall that built new tools, must not run the old tool.
  const signalOf = (token: string | undefined) => token === undefined ? undefined : required.activations?.signalOf(token);
  const current = (tool: Tool, token: string | undefined) => required.registry.get(tool.id) === tool && (token === undefined || required.activations?.open(token) === true);
  const execute = async (call: ReturnType<typeof toolCall.parse>, tool: Tool, context: DispatchOptions & Invocation & { activation?: string }) => {
    const { caller } = context;
    // The module check comes first, so a call to a removed module says so rather than blaming the agent run.
    if (!current(tool, context.activation)) return rejected(refuse('unavailable', 'This module was removed. Add it again from Modules.'), tool.id);
    if (context.signal?.aborted) return refuse('unavailable', 'This agent run is no longer active.');
    const parsed = tool.input.safeParse(call.input);
    if (!parsed.success) return rejected(refuse('invalid_input', invalidFields(parsed.error)), tool.id);
    const signal = callSignal(context.signal, signalOf(context.activation));
    return operation(required.errors, { name: tool.id, signal, work: async () => {
      await required.approvals.decide({ caller, risk: tool.risk, always: await reviewed(tool, context, parsed.data), tool: tool.id, label: tool.approvalLabel,
        subject: async () => tool.approvalSubject?.(parsed.data),
        version: tool.approvalVersion && (() => tool.approvalVersion!(parsed.data)),
        input: parsed.data, approval: call.approval, activation: context.activation, onApproval: context.onApproval });
      try {
        const raw = await tool.execute(parsed.data, { caller, signal, chatSignal: context.chatSignal });
        const result = failure.safeParse(raw);
        await audit(required, tool, { input: parsed.data, caller, state: result.success ? 'failed' : 'completed' });
        return result.success ? publicFailure(tool, context, result.data) : ok(secretResult(tool, context, raw));
      } catch (error) {
        await audit(required, tool, { input: parsed.data, caller, state: droppedBy(error, signal) ? 'cancelled' : 'failed', cause: error });
        return toolError(tool, context, error);
      }
    } });
  };
  return {
    async call(input: unknown, caller: Invocation['caller'], options: DispatchOptions = {}): Promise<Outcome> {
      const parsed = toolCall.safeParse(input);
      if (!parsed.success) return rejected(refuse('invalid_input', 'Send a tool ID and its input object.'));
      const tool = required.registry.get(parsed.data.id);
      if (!tool) return rejected(refuse('not_found', 'Tool not found. Use search_tools to find an available action.'));
      const context = { caller, ...options, activation: activation(tool) };
      const work = () => execute(parsed.data, tool, context);
      // Closing waits for writes and their activity records. A read changes nothing, and a slow one must not hold up quitting.
      if (tool.risk === 'read') return work();
      return tool.serialize !== false ? queue.serialize(work) : queue.run(work);
    },
    idle: queue.idle, accepted: queue.accepted,
  };
}

export function createCallQueue() {
  let lane: Promise<unknown> = Promise.resolve();
  const unlaned = new Set<Promise<Outcome>>();
  return {
    /** Serialize domain writes so folder cycle checks, canvas revisions and module lifecycle changes cannot race. */
    serialize<T>(work: () => Promise<T>): Promise<T> {
      const next = lane.then(work);
      lane = next.catch(() => undefined);
      return next;
    },
    async run(work: () => Promise<Outcome>) {
      const next = work();
      unlaned.add(next);
      try { return await next; }
      finally { unlaned.delete(next); }
    },
    /** Settles once every serialized write that was asked for has finished. */
    async accepted() {
      let tail: Promise<unknown>;
      do {
        tail = lane;
        await tail;
      } while (tail !== lane);
    },
    async idle() {
      let tail: Promise<unknown>;
      do {
        tail = lane;
        await Promise.allSettled([tail, ...unlaned]);
      } while (tail !== lane || unlaned.size > 0);
    },
  };
}

const secretRefusal = 'The credential operation could not be completed.';

function protectsSecret(tool: Tool, context: DispatchOptions & Invocation) {
  return tool.risk === 'secret' && (context.caller === 'agent' || context.agentResult);
}

function publicFailure(tool: Tool, context: DispatchOptions & Invocation, result: Failure) {
  return protectsSecret(tool, context) ? refuse(result.code, secretRefusal) : result;
}

function toolError(tool: Tool, context: DispatchOptions & Invocation, error: unknown) {
  if (protectsSecret(tool, context) && error instanceof Refusal) return refuse(error.code, secretRefusal);
  throw error;
}

function secretResult(tool: Tool, context: DispatchOptions & Invocation, value: unknown) {
  if (!protectsSecret(tool, context)) return value;
  if (tool.secretValues) return redactValue({ value }, { exactSecrets: tool.secretValues(value) });
  // Legacy secret tools without a credential declaration treat the entire payload as sensitive.
  const masked = redactValue({ value: { token: 'undisclosed credential' } }) as { token?: unknown } | string;
  return typeof masked === 'string' ? masked : masked.token;
}

/** Use the tool’s declared or input-specific review policy. */
function reviewed(tool: Tool, context: DispatchOptions & Invocation, input: unknown) {
  if (tool.approval === 'always' || (tool.approval === 'agent' && context.caller === 'agent')) return true;
  return tool.review?.(input, context) ?? false;
}
/** The caller's signal and the owning module's signal as one: either aborting stops the tool's work. */
function callSignal(...signals: (AbortSignal | undefined)[]) {
  const present = signals.filter(signal => signal !== undefined);
  return present.length > 1 ? AbortSignal.any(present) : present[0];
}
function invalidFields(error: ZodError) {
  const paths = error.issues.map(issue => issue.path.length ? '/' + issue.path.map(part =>
    String(part).replaceAll('~', '~0').replaceAll('/', '~1')).join('/') : '(input object)');
  // A tool's own refinements explain themselves; schema errors only name their fields.
  const reasons = [...new Set(error.issues.filter(issue => issue.code === 'custom').map(issue => issue.message))].slice(0, 3);
  return ['Check these input fields: ' + [...new Set(paths)].slice(0, 8).join(', ') + '.', ...reasons].join(' ');
}
async function audit(deps: Parameters<typeof createDispatcher>[0], tool: Tool, { input, cause, ...entry }: { input: unknown; caller: Invocation['caller']; state: string; cause?: unknown }) {
  if (tool.risk === 'read' || tool.audit === false) return;
  try {
    if (tool.audit?.(input) === false) return;
    await deps.audit?.({ ...entry, tool: tool.id });
  }
  catch (error) {
    // Activity uses the same database. The failed tool already owns this incident.
    const code = sqliteStorageCode(cause);
    if (code !== undefined && sqliteStorageCode(error) === code) return;
    deps.errors.reporter.record({ error, step: 'Record activity', operation: 'activity.append' });
  }
}
