import { FETCH_TIMEOUT_MS } from '@jini-ai/core/net';
import { admitRemoteTools, connectMcpHttpSession, defaultFederationMessages, type McpHttpExchange } from '@jini-ai/mcp/federation';
import { Refusal } from '@sanaa/contracts';
import { appVersion } from '../../version.js';
import { boundToken, remoteExchange } from './jini.js';

const timeout = FETCH_TIMEOUT_MS.QUICK;
type Options = {
  signal?: AbortSignal;
  call?: { name: string; arguments: Record<string, unknown> };
  exchange?: McpHttpExchange;
  read?: Parameters<typeof boundToken>[0];
};

export async function remoteTools(connectionId: string, url: string, { signal, call, exchange = remoteExchange(), read }: Options = {}) {
  try {
    signal?.throwIfAborted();
    const session = await connectMcpHttpSession({ spec: { url, headers: {} }, exchange, bearerToken: boundToken(read, signal),
      messages: defaultFederationMessages, requestTimeoutMs: timeout, clientInfo: { name: 'Studio', version: appVersion } });
    try {
      const tools = await session.listTools({ signal });
      const names = tools.map(tool => tool.name);
      const { admitted } = admitRemoteTools({ tools, config: { connectionId, label: new URL(url).hostname,
        allowedToolNames: names, writeAllowedToolNames: names, connectTimeoutMs: timeout, callTimeoutMs: timeout, maxResultBytes: 4194304 } });
      if (!call) return admitted.map(({ remoteName, description, inputSchema }) => ({ name: remoteName, description, inputSchema }));
      if (!admitted.some(tool => tool.remoteName === call.name)) throw new Error();
      return await session.callTool({ name: call.name, arguments: call.arguments }, { signal });
    } finally { await session.close({}); }
  } catch { throw new Refusal('unavailable', 'The connector could not complete this request. Check the endpoint and tool name.'); }
}
