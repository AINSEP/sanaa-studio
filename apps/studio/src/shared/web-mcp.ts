import { useEffect } from 'react';
import { getAgentModelContext } from '@jini-ai/agentic/dom';
import { securedCatalog, type StudioApi } from './api.js';

export function useWebMcp(api: StudioApi) {
  useEffect(() => {
    const candidate = (value: object) => Reflect.get(value, 'modelContext');
    const model = getAgentModelContext({ host: { candidates: () => [candidate(document), candidate(navigator)] } });
    if (!model) return;
    const abort = new AbortController();
    void registerTools({ api, signal: abort.signal, model }).catch(() => abort.abort());
    return () => { abort.abort(); };
  }, [api]);
}
async function registerTools(required: { api: StudioApi; signal: AbortSignal; model: NonNullable<ReturnType<typeof getAgentModelContext>> }) {
  const response = await required.api.request('/api/tools/catalog', { signal: required.signal });
  const tools = securedCatalog.parse(await response.json());
  for (const tool of tools) {
    await required.model.registerTool({ tool: {
      name: tool.id, description: tool.description, inputSchema: tool.inputSchema,
      execute: async args => ({ content: [{ type: 'text', text: JSON.stringify(await required.api.agent(tool.id, args)) }] }),
      annotations: { readOnlyHint: tool.risk === 'read' },
    } }, { signal: required.signal });
  }
}
