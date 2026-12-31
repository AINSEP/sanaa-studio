import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { removed, section } from '../../shared/extension-data.js';

const row = z.object({ id: z.string(), title: z.string(), status: z.string(), transport: z.string(), auth: z.string(), url: z.string().nullable() });
const page = z.object({ nextCursor: z.string().nullable(), stale: z.boolean(), dropped: z.number(),
  listings: z.array(z.object({ id: z.string(), title: z.string(), description: z.string(), transport: z.string(),
    verifiedPublisher: z.boolean(), endpoint: z.string().nullable() })) });
const tools = z.array(z.object({ name: z.string(), description: z.string(), inputSchema: z.record(z.string(), z.unknown()) }));

export function connectorsData(api: StudioApi) {
  const { list, call } = section(api, 'connectors', row);
  return { ...list, examples: [{ name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp' },
    { name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/' }],
    search: (search?: string, cursor?: string) => call('search', { search, cursor }, page),
    check: (secretId: string) => call('check', { secretId }, z.object({ availableTools: z.number() })),
    install: (url: string) => call('install', { url }, z.object({ serverId: z.string(), status: z.string() })),
    setEnabled: (serverId: string, enabled: boolean) => call('set_enabled', { serverId, enabled }, z.object({ serverId: z.string(), enabled: z.boolean() })),
    tools: (serverId: string, secretId?: string) => call('tools', { serverId, secretId }, tools),
    invoke: (serverId: string, name: string, args: Record<string, unknown>, approval?: string, secretId?: string) =>
      call('call', { serverId, name, arguments: args, secretId }, z.object({ content: z.unknown().optional(), structuredContent: z.unknown().optional(), isError: z.boolean().optional() }), approval),
    remove: (serverId: string, approval?: string) => call('remove', { serverId }, removed, approval),
  };
}
