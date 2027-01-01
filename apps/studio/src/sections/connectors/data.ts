import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { checked, removed, section } from '../../shared/extension-data.js';

const row = z.object({ id: z.string(), title: z.string(), status: z.string(), transport: z.string(), auth: z.string(), url: z.string().nullable() });
const page = z.object({ nextCursor: z.string().nullable(), stale: z.boolean(), dropped: z.number(),
  listings: z.array(z.object({ id: z.string(), title: z.string(), description: z.string(), transport: z.string(),
    verifiedPublisher: z.boolean(), endpoint: z.string().nullable() })) });
const tools = z.array(z.object({ name: z.string(), description: z.string(), inputSchema: z.record(z.string(), z.unknown()) }));

type ConnectorInvocation = [serverId: string, name: string, args: Record<string, unknown>, approval?: string, secretId?: string];

export function connectorsData(api: StudioApi) {
  const list = section(() => api.invoke('connectors.list', {}), row);
  return { ...list, examples: [{ name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp' },
    { name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/' }],
    search: (search?: string, cursor?: string) => checked(api.invoke('connectors.search', { search, cursor }), page),
    keys: () => checked(api.invoke('secrets.list', {}), z.array(z.object({ id: z.string(), label: z.string() }))),
    check: (secretId: string) => checked(api.invoke('connectors.check', { secretId }), z.object({ availableTools: z.number() })),
    install: (url: string) => checked(api.invoke('connectors.install', { url }), z.object({ serverId: z.string(), status: z.string() })),
    setEnabled: (serverId: string, enabled: boolean) => checked(api.invoke('connectors.set_enabled', { serverId, enabled }), z.object({ serverId: z.string(), enabled: z.boolean() })),
    tools: (serverId: string, secretId?: string) => checked(api.invoke('connectors.tools', { serverId, secretId }), tools),
    invoke: (...[serverId, name, args, approval, secretId]: ConnectorInvocation) =>
      checked(api.invoke('connectors.call', { serverId, name, arguments: args, secretId }, approval), z.object({ content: z.unknown().optional(), structuredContent: z.unknown().optional(), isError: z.boolean().optional() })),
    remove: (serverId: string, approval?: string) => checked(api.invoke('connectors.remove', { serverId }, approval), removed),
  };
}
