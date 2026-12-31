import { createRegistryClient, listingFromUrl } from '@jini-ai/connectors/catalog';
import { FETCH_TIMEOUT_MS } from '@jini-ai/core/net';
import {
  connectMcpHttpSession, createFetchMcpHttpExchange, type McpHttpExchange, defaultFederationMessages,
} from '@jini-ai/mcp/federation';
import { createHttpClient, createNodeGuardedHttpPorts, guardedFetch } from '@jini-ai/platform/http/guarded';
import { Refusal } from '@sanaa/contracts';
import { appVersion } from '../../version.js';
import type { ConnectorCredential, Connectors } from './tools.js';

const timeout = FETCH_TIMEOUT_MS.QUICK;

export function connectorEndpoint(input: string | undefined) {
  if (input === undefined) return undefined;
  try {
    const { remoteUrl } = listingFromUrl({ url: input });
    if (remoteUrl === undefined) throw new Error();
    return remoteUrl;
  } catch { throw new Refusal('invalid_input', 'Enter an HTTPS connector endpoint without embedded credentials.'); }
}

function connectorNetwork() {
  const responseBytes = 4 * 1024 * 1024;
  const client = createHttpClient({ ...createNodeGuardedHttpPorts({}), userAgent: 'Studio',
    policy: { allowedSchemes: ['https'], denyPrivateAddresses: true, devHostAllowlist: [], maxRedirects: 0,
      connectTimeoutMs: timeout, maxResponseBytes: responseBytes, maxDecompressedBytes: responseBytes },
  });
  return (url: string, options?: Parameters<typeof guardedFetch>[1]) =>
    guardedFetch({ client, url, timeoutMs: timeout }, { ...options, totalDeadlineMs: timeout, redirect: 'error' });
}

export function remoteExchange(fetch = connectorNetwork()) {
  return createFetchMcpHttpExchange({
    fetch: async (uri, init) => fetch(String(uri), { method: init?.method === 'DELETE' ? 'DELETE' : 'POST',
      body: typeof init?.body === 'string' ? init.body : undefined, signal: init?.signal ?? undefined, headers: init?.headers }),
  });
}

export function boundToken(read?: () => ReturnType<ConnectorCredential>, signal?: AbortSignal) {
  return async ({ url }: { url: string }) => {
    if (!read) return;
    signal?.throwIfAborted();
    const current = await read();
    // Recheck both the approved destination and the current key on every request.
    if (url !== current.endpoint) throw new Error('Connector endpoint changed.');
    return current.token;
  };
}

type ConnectorNetwork = { registryFetch: Parameters<typeof createRegistryClient>[0]['fetch']; exchange: McpHttpExchange };

export function openConnectors(credential: ConnectorCredential, network?: ConnectorNetwork): Connectors {
  const fetch = connectorNetwork();
  const exchange = network?.exchange ?? remoteExchange(fetch);
  const registryFetch = network?.registryFetch ?? (({ url, signal }) => fetch(url, { signal }));
  return {
    async search(input, signal) {
      try {
        const client = createRegistryClient({ fetch: request => registryFetch({ ...request,
          signal: signal && request.signal ? AbortSignal.any([signal, request.signal]) : signal ?? request.signal }) });
        const page = await client.list(input);
        return { ...page, listings: page.listings.map(({ id, title, description, transport, remoteUrl, verifiedPublisher }) =>
          ({ id, title, description, transport, endpoint: remoteUrl ?? null, verifiedPublisher })) };
      } catch { throw new Refusal('unavailable', 'The public connector registry is unavailable.'); }
    },
    async check(secretId, signal) {
      const { endpoint } = await credential(secretId);
      try {
        signal?.throwIfAborted();
        const session = await connectMcpHttpSession({ spec: { url: endpoint, headers: {} }, exchange,
          messages: defaultFederationMessages, requestTimeoutMs: timeout, clientInfo: { name: 'Studio', version: appVersion },
          bearerToken: boundToken(() => credential(secretId), signal),
        });
        try { return { availableTools: (await session.listTools({ signal })).length }; }
        finally { await session.close({}); }
      } catch { throw new Refusal('unavailable', 'The connector did not complete its MCP check.'); }
    },
  };
}
