import { ensureToolCatalogTables, reseedToolCatalog, searchToolCatalog } from '@jini-ai/registry/tool-catalog/sqlite';
import { openNodeSqlite } from './node-driver.js';
import { z } from 'zod';
import type { Risk, Tool } from '@sanaa/contracts';

type ToolDescription = { id: string; description: string; inputSchema: Record<string, unknown>; example: unknown; risk: Risk };

export function createCatalog(tools: Iterable<Tool>) {
  const db = openNodeSqlite(':memory:');
  ensureToolCatalogTables({ db });
  const registry = new Map([...tools].map(tool => [tool.id, tool]));
  reseedToolCatalog({ db, entries: [...registry.values()].map(tool => ({
    id: tool.id, description: [tool.description, ...tool.keywords].join(' '), source: 'first-party',
  })) });
  return {
    search(input: { query: string; limit: number }) {
      return searchToolCatalog({ db, query: input.query }, { limit: input.limit }).map(hit => ({
        ...hit, description: registry.get(hit.id)?.description ?? hit.description,
      }));
    },
    describe(id: string): ToolDescription | undefined {
      const tool = registry.get(id);
      if (!tool) return undefined;
      return { id, description: tool.description, inputSchema: z.toJSONSchema(tool.input, { io: 'input' }),
        example: tool.example, risk: tool.risk };
    },
    close: () => db.close(),
  };
}
