import type { IncomingMessage, ServerResponse } from 'node:http';
import { nodeRequestHeaders, sendWebResponse } from '@jini-ai/http-kit/node-bridge';
import { readJson } from '../../http/io.js';

// Jini 0.7.46 has createNodeMcpHttpHandler. It does not replace this yet: with `bodyLimit`, a client often loses the
// refusal of an oversized body to a closed connection, and after a garbage collection a disconnect no longer aborts
// the call. apps/server/tests/mcp-http.test.ts holds a replacement to both.
export async function bridgeNodeHttp({ req, res, address }: { req: IncomingMessage; res: ServerResponse; address: string },
  handle: (request: Request, body: unknown) => Promise<Response>) {
  const disconnected = new AbortController();
  const abort = () => disconnected.abort();
  res.once('close', abort);
  try {
    const body = await readJson(req);
    const headers = nodeRequestHeaders({ incoming: req });
    headers.delete('content-length');
    const request = new Request(new URL(req.url ?? '/mcp', address), {
      method: 'POST', headers, body: JSON.stringify(body), signal: disconnected.signal,
    });
    await sendWebResponse({ response: await handle(request, body), res });
  } finally { res.off('close', abort); }
}
