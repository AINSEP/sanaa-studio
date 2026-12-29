import { defineTool, exampleId, id } from '@sanaa/contracts';
import { z } from 'zod';

type ConnectorSearch = { search?: string; cursor?: string };
type Listing = { id: string; title: string; description: string; transport: 'remote' | 'local'; endpoint: string | null; verifiedPublisher: boolean };
type ConnectorPage = { listings: readonly Listing[]; nextCursor: string | null; dropped: number; stale: boolean };

export type Connectors = {
  search(input: ConnectorSearch, signal?: AbortSignal): Promise<ConnectorPage>;
  check(secretId: string, signal?: AbortSignal): Promise<{ availableTools: number }>;
};

export type ConnectorCredential = (id: string) => Promise<{ endpoint: string; token: string }>;

export function connectorTools(connectors: Connectors) {
  return { tools: [
    defineTool({ id: 'connectors.search', description: 'Search the public connector registry and return its current metadata page.',
      input: z.strictObject({ search: z.string().optional(), cursor: z.string().optional() }), example: { search: 'documents' },
      risk: 'read', run: (input, { signal }) => connectors.search(input, signal) }),
    defineTool({ id: 'connectors.check', description: 'Check the MCP endpoint the owner paired with a vault key. Returns only the number of tools advertised. Use a secret ID from secrets.list.',
      input: z.strictObject({ secretId: id }), example: { secretId: exampleId },
      risk: 'read', run: ({ secretId }, { signal }) => connectors.check(secretId, signal) }),
  ] };
}
