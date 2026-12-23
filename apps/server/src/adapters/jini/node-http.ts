import type { IncomingMessage, ServerResponse } from 'node:http';
import { nodeRequestHeaders, sendWebResponse } from '@jini-ai/http-kit/node-bridge';
import { studioLimits } from '@sanaa/contracts';
import { parseJson, readBytes } from '../../http/io.js';

// Jini 0.7.47's createNodeMcpHttpHandler delivers the oversized-body refusal with bodyLimit, but a disconnect
// after garbage collection can still leave the replayed request running. apps/server/tests/mcp-http.test.ts
// checks both behaviors for this bridge.
export async function bridgeNodeHttp({ req, res, address }: { req: IncomingMessage; res: ServerResponse; address: string },
  handle: (request: Request, body: unknown) => Promise<Response>) {
  const disconnected = new AbortController();
  const abort = () => disconnected.abort();
  res.once('close', abort);
  try {
    const bytes = await readBytes(req, studioLimits.jsonRequestBytes);
    const body = parseJson(bytes);
    const headers = nodeRequestHeaders({ incoming: req });
    headers.delete('content-length');
    const request = new Request(new URL(req.url ?? '/mcp', address), {
      // The bytes accepted above, not a re-serialisation: the handler behind holds them to the same limit.
      method: 'POST', headers, body: new Uint8Array(bytes), signal: disconnected.signal,
    });
    await sendWebResponse({ response: await handle(request, body), res });
  } finally { res.off('close', abort); }
}
