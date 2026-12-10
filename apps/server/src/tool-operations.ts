import { refuse, toolCall, type Invocation, type Outcome, type Tool } from '@sanaa/contracts';
import { createApprovals, type Approval } from './approvals.js';
import { operation, type createErrors } from './errors.js';
import { agentVisible } from './wiring.js';
import type { ZodError } from 'zod';

type DispatchOptions = { signal?: AbortSignal; requireWriteApproval?: boolean; onApproval?(entry: Approval): void };
/** Which module activation owns a tool, and whether that activation still accepts calls. Built-in tools have none. */
export type Activations = { tokenOf(toolId: string): string | undefined; open(token: string): boolean };

export function createDispatcher(required: { registry: ReadonlyMap<string, Tool>; errors: ReturnType<typeof createErrors>; approvals: ReturnType<typeof createApprovals>;
  activations?: Activations; audit?(input: { tool: string; caller: Invocation['caller']; state: string }): Promise<void> }) {
  let lane: Promise<unknown> = Promise.resolve();
  const activation = (tool: Tool) => required.activations?.tokenOf(tool.id);
  // A call queued behind a module uninstall, or behind a reinstall that built new tools, must not run the old tool.
  const current = (tool: Tool, token: string | undefined) => required.registry.get(tool.id) === tool && (token === undefined || required.activations?.open(token) === true);
  const execute = async (call: ReturnType<typeof toolCall.parse>, tool: Tool, context: DispatchOptions & Invocation & { activation?: string }) => {
    const { caller } = context;
    if (context.signal?.aborted) return refuse('unavailable', 'This agent run is no longer active.');
    if (!current(tool, context.activation)) return refuse('unavailable', 'This module was removed. Add it again from Modules.');
    const parsed = tool.input.safeParse(call.input);
    if (!parsed.success) return refuse('invalid_input', invalidFields(parsed.error));
    return operation(required.errors, { name: tool.id, work: async () => {
      const always = tool.approval === 'always' || (context.requireWriteApproval && tool.risk !== 'read');
      required.approvals.decide({ caller, risk: tool.risk, always, tool: tool.id, input: parsed.data, approval: call.approval,
        activation: context.activation, onApproval: context.onApproval });
      try {
        const value = await tool.execute(parsed.data, { caller });
        if (tool.risk !== 'read') await audit(required, { tool: tool.id, caller, state: 'completed' });
        return value;
      } catch (error) {
        if (tool.risk !== 'read') await audit(required, { tool: tool.id, caller, state: 'failed' });
        throw error;
      }
    } });
  };
  return {
    async call(input: unknown, caller: Invocation['caller'], options: DispatchOptions = {}): Promise<Outcome> {
      const parsed = toolCall.safeParse(input);
      if (!parsed.success) return refuse('invalid_input', 'Send a tool ID and its input object.');
      const tool = required.registry.get(parsed.data.id);
      if (!tool) return refuse('not_found', 'Tool not found. Use search_tools to find an available action.');
      if (caller === 'agent' && !agentVisible(tool)) return refuse('unavailable', 'This command is unavailable for this caller.');
      const context = { caller, ...options, activation: activation(tool) };
      if (tool.risk === 'read') return execute(parsed.data, tool, context);
      // Serialize domain writes so folder cycle checks, canvas revisions and module lifecycle changes cannot race.
      const next = lane.then(() => execute(parsed.data, tool, context));
      lane = next.catch(() => undefined);
      return next;
    },
    idle: () => lane,
  };
}

function invalidFields(error: ZodError) {
  const paths = error.issues.map(issue => issue.path.length ? '/' + issue.path.map(part =>
    String(part).replaceAll('~', '~0').replaceAll('/', '~1')).join('/') : '(input object)');
  return 'Check these input fields: ' + [...new Set(paths)].slice(0, 8).join(', ') + '.';
}
async function audit(deps: Parameters<typeof createDispatcher>[0], input: { tool: string; caller: Invocation['caller']; state: string }) {
  try { await deps.audit?.(input); }
  catch (error) { deps.errors.reporter.record({ error, step: 'Record activity', operation: 'activity.append' }); }
}
