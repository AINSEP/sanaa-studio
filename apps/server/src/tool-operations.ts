import { refuse, toolCall, type Invocation, type Outcome, type Tool } from '@sanaa/contracts';
import { createApprovals, type Approval } from './approvals.js';
import { operation, type createErrors } from './errors.js';
import { agentVisible } from './wiring.js';
import type { ZodError } from 'zod';

type DispatchOptions = { signal?: AbortSignal; requireWriteApproval?: boolean; onApproval?(entry: Approval): void };

export function createDispatcher(required: { registry: ReadonlyMap<string, Tool>; errors: ReturnType<typeof createErrors>; approvals: ReturnType<typeof createApprovals>;
  audit?(input: { tool: string; caller: Invocation['caller']; state: string }): Promise<void> }) {
  let lane: Promise<unknown> = Promise.resolve();
  const execute = async (call: ReturnType<typeof toolCall.parse>, tool: Tool, context: DispatchOptions & Invocation) => {
    const { caller } = context;
    if (context.signal?.aborted) return refuse('unavailable', 'This agent run is no longer active.');
    const parsed = tool.input.safeParse(call.input);
    if (!parsed.success) return refuse('invalid_input', invalidFields(parsed.error));
    return operation(required.errors, { name: tool.id, work: async () => {
      const always = tool.approval === 'always' || (context.requireWriteApproval && tool.risk !== 'read');
      required.approvals.decide({ caller, risk: tool.risk, always, tool: tool.id, input: parsed.data, approval: call.approval, onApproval: context.onApproval });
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
      if (tool.risk === 'read') return execute(parsed.data, tool, { caller, ...options });
      // Serialize domain writes so folder cycle checks and canvas revisions cannot race.
      const next = lane.then(() => execute(parsed.data, tool, { caller, ...options }));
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
