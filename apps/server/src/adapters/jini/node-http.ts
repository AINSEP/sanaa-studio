import type { IncomingMessage, ServerResponse } from 'node:http';
import { nodeRequestHeaders, sendWebResponse } from '@jini-ai/http-kit/node-bridge';
import { readJson } from '../../http/io.js';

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
