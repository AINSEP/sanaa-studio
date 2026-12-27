import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { jsonResponse, type ServerRoute } from '@jini-ai/core/contracts/server';
import { formatByteLimit } from '@jini-ai/core/text';
import {
  agentRoutes, attachmentCleanupRoutes, attachmentUploadRoutes, type AgentsHttpDeps, type AttachmentsHttpDeps,
} from '@jini-ai/daemon/http';
import { nodeRequestHeaders, sendWebResponse } from '@jini-ai/http-kit/node-bridge';
import { chatAttachmentLimit, maxMediaBytes, mediaLimitMessage, Refusal } from '@sanaa/contracts';

export type ChatRequest = { req: IncomingMessage; res: ServerResponse; path: string; address: string };
type Required = { agents: AgentsHttpDeps; store: AttachmentsHttpDeps['store']; report(error: unknown, step: string): string };

/**
 * Jini's agent inventory and attachment routes on Studio's router. The router has already refused untrusted sites and
 * callers without owner access before these run, so the routes' own origin check has nothing left to decide.
 */
export function chatRoutes({ agents, store, report }: Required) {
  const host = {
    context: { originPolicy: { isSameOrigin: () => true } },
    reportInternalError: ({ report: incident, message }: { report: { error: unknown }; message: string }) =>
      ({ code: 'INTERNAL_ERROR' as const, message, requestId: report(incident.error, 'Chat request') }),
    scheduler: {
      every: ({ callback, intervalMs }: { callback(): void; intervalMs: number }) => setInterval(callback, intervalMs),
      cancel: ({ handle }: { handle: unknown }) => clearInterval(handle as NodeJS.Timeout),
    },
    timingSafeEqual: ({ left, right }: { left: Uint8Array; right: Uint8Array }) => timingSafeEqual(left, right),
    jsonBodyMaxBytes: 1024 * 1024,
  };
  const routes: readonly ServerRoute[] = [...agentRoutes({ deps: agents, host }),
    ...attachmentUploadRoutes({ deps: { store, maxAttachmentBytes: maxMediaBytes, maxConcurrentUploads: chatAttachmentLimit, maxCleanupPaths: chatAttachmentLimit }, host }),
    ...attachmentCleanupRoutes({ deps: { store, maxCleanupPaths: chatAttachmentLimit }, host })];
  return (request: ChatRequest) => serve(routes, request);
}

async function serve(routes: readonly ServerRoute[], { req, res, path, address }: ChatRequest) {
  const route = routes.find(entry => entry.path === path && entry.method.toUpperCase() === req.method);
  if (!route) throw new Refusal('not_found', 'Route not found.');
  const upload = path === '/api/attachments' && req.method === 'POST';
  if (upload && Number(req.headers['content-length']) > maxMediaBytes) {
    req.resume();
    return sendWebResponse({ response: attachmentSizeRefusal(), res });
  }
  const closed = new AbortController();
  const abort = () => closed.abort();
  res.once('close', abort);
  const headers = nodeRequestHeaders({ incoming: req });
  // Jini writes the body to disk as it arrives, with Node backpressure.
  const body = req.method === 'GET' ? undefined : Readable.toWeb(req) as ReadableStream<Uint8Array>;
  try {
    // Node needs `duplex` for a streamed body; the DOM's RequestInit type leaves it out.
    const init: RequestInit & { duplex: 'half' } = { method: req.method!, headers, body, duplex: 'half', signal: closed.signal };
    const request = new Request(new URL(req.url ?? '/', address), init);
    const response = await route.handler({ request, params: {}, locals: {} });
    await sendWebResponse({ response: upload ? await readableUploadRefusal(response) : response, res });
  } finally { res.off('close', abort); req.resume(); }
}

function attachmentSizeRefusal() {
  return jsonResponse({ status: 413, body: { error: { code: 'PAYLOAD_TOO_LARGE', message: mediaLimitMessage(maxMediaBytes) } } });
}

async function readableUploadRefusal(response: Response) {
  if (response.status !== 413) return response;
  // For a chunked request Jini discovers the same limit while writing, and removes the partial file.
  const body = await response.clone().json() as { error?: { code?: string; message?: string } };
  const original = 'Each attachment must be ' + formatByteLimit({ bytes: maxMediaBytes }) + ' or smaller';
  return body.error?.code === 'PAYLOAD_TOO_LARGE' && body.error.message === original ? attachmentSizeRefusal() : response;
}
