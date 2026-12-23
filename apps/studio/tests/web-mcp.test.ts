import assert from 'node:assert/strict';
import test from 'node:test';
import { getAgentModelContext } from '@jini-ai/agentic/dom';
import { createApi } from '../src/shared/api.js';
import { registerTools } from '../src/shared/web-mcp.js';

test('WebMCP registers discovery fields from the server tool catalog', async () => {
  const api = createApi(async () => Response.json({ revision: 1, tools: [{
    id: 'studio.navigate', description: 'Navigate Studio', inputSchema: { type: 'object' }, risk: 'read',
    purpose: 'Open a Studio page', usageNotes: 'Use a published route.', keywords: ['page', 'navigate'],
  }] }));
  const registered: unknown[] = [];
  const native = { registerTool: async (tool: unknown) => { registered.push(tool); } };
  const model = getAgentModelContext({ host: { candidates: () => [native] } });
  assert.ok(model);
  const signal = new AbortController().signal;
  const { tools } = await api.toolCatalog(signal);
  await registerTools({ api, tools, model, signal, refresh: () => undefined });

  assert.equal(registered.length, 1);
  assert.partialDeepStrictEqual(registered[0], {
    name: 'studio.navigate', purpose: 'Open a Studio page',
    usageNotes: 'Use a published route.', keywords: 'page navigate',
  });
});
