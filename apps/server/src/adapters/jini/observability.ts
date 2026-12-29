import type { RequestListener } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { ToolRegistration } from '@jini-ai/core';
import { createNodeDispatcher } from '@jini-ai/http-kit/node-bridge';
import { mountObservabilityRoutes } from '@jini-ai/observability/routes';
import { contributeObservabilityTools } from '@jini-ai/observability/tool-registrations';
import { defineTool, Refusal } from '@sanaa/contracts';
import type { LocalTrace } from '@sanaa/trace-sqlite';
import { z } from 'zod';

const prefix = '/api/observability';

export function observabilityRoutes({ reader, clear }: LocalTrace) {
  const dispatcher = createNodeDispatcher({});
  const paths = new Set<string>();
  mountObservabilityRoutes({ reader, host: { mount(route) {
    if (route.access === 'write' && route.path !== '/clear') return;
    const path = prefix + route.path;
    paths.add(path);
    dispatcher.server.route({ ...route, path });
  } } }, { clear });
  const handle: RequestListener = (incoming, out) => { void dispatcher.handle({ incoming, out }); };
  return { paths, handle };
}

const clearId = 'observability_clear_trace';

export function observabilityTools({ reader, clear }: LocalTrace) {
  const registration = contributeObservabilityTools({});
  // Studio provides a single local owner scope. The Studio dispatcher gates the call before Jini runs it.
  const workspaceId = 'studio';
  const tools = registration.build({ workspaceId, authorize: async () => ({ allowed: true, reason: 'Studio local workspace' }),
    traceTimings: reader, clearTrace: clear }, {});
  return { tools: tools.filter(({ descriptor }) => descriptor.readOnly || descriptor.id === clearId).map(studioTool) };
}

// The published schemas require these fields but do not publish examples for them.
const examples: Record<string, Record<string, string | number>> = {
  observability_compare_versions: { releaseKind: 'version', baseline: '0.1.0', candidate: '0.2.0' },
  observability_read_examples: { kind: 'http.request', name: 'GET /api/health' },
  observability_read_trace_spans: { traceId: '00000000000000000000000000000001' },
  observability_read_error_occurrences: { groupId: 'window.error' },
  observability_read_error: { errorId: 'ERR-0000-0000-0000-0001' },
  observability_read_resource_series: { bucketMs: 60_000 },
};

function studioTool({ descriptor, handler, policy }: ToolRegistration) {
  const deleting = descriptor.id === clearId;
  const input = z.fromJSONSchema(z.record(z.string(), z.unknown()).parse(descriptor.inputSchema));
  return defineTool({
    id: descriptor.id, description: descriptor.description ?? descriptor.purpose ?? descriptor.id,
    input, example: descriptor.inputExample ?? examples[descriptor.id] ?? {}, risk: deleting ? 'irreversible' : 'read',
    approval: deleting ? 'agent' : undefined, approvalLabel: deleting ? 'Clear observability records' : undefined,
    async run(args, { caller, signal }) {
      const context = { principal: { id: caller }, run: { id: randomUUID() }, input: args };
      if (await policy.authorize({ ...context, tool: descriptor }) !== 'allow') {
        throw new Refusal('unavailable', 'This diagnostics tool is unavailable.');
      }
      return handler({ ...context, executionId: context.run.id, signal: signal ?? new AbortController().signal });
    },
  });
}
