import { useEffect } from 'react';
import { getAgentModelContext } from '@jini-ai/agentic/dom';
import type { CatalogTool, StudioApi } from './api.js';

/**
 * Publish the server tool catalog to the page's model context. A new registry revision aborts the previous
 * registrations and loads the catalog again, so attached or detached tool batches show up without a reload.
 */
export function useWebMcp(api: StudioApi, tools: readonly CatalogTool[], refresh: () => void) {
  useEffect(() => {
    if (!tools.length) return;
    const candidate = (value: object) => Reflect.get(value, 'modelContext');
    const model = getAgentModelContext({ host: { candidates: () => [candidate(document), candidate(navigator)] } });
    if (!model) return;
    const abort = new AbortController();
    void registerTools({ api, refresh, signal: abort.signal, model, tools }).catch(() => abort.abort());
    return () => { abort.abort(); };
  }, [api, refresh, tools]);
}
export async function registerTools(required: { api: StudioApi; refresh: () => void; tools: readonly CatalogTool[]; signal: AbortSignal; model: NonNullable<ReturnType<typeof getAgentModelContext>> }) {
  for (const tool of required.tools) {
    await required.model.registerTool({ tool: {
      name: tool.id, description: tool.description, inputSchema: tool.inputSchema,
      ...(tool.purpose !== undefined && { purpose: tool.purpose }),
      ...(tool.usageNotes !== undefined && { usageNotes: tool.usageNotes }),
      ...(tool.keywords.length > 0 && { keywords: tool.keywords.join(' ') }),
      execute: async args => {
        const result = await required.api.agent(tool.id, args);
        if (result.ok ? tool.risk !== 'read' : result.code === 'approval_required') required.refresh();
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      },
      annotations: { readOnlyHint: tool.risk === 'read' },
    } }, { signal: required.signal });
  }
}
