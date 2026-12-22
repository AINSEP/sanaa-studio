import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { editorConnection, editorConnectionPath, editorTransferPath, maxDocumentBytes, ok, Refusal } from '@sanaa/contracts';
import type { EditorLive } from '../adapters/editor-live/index.js';
import { json, readBytes, readJson } from './io.js';

type Incoming = { req: IncomingMessage; res: ServerResponse; path: string; address: string; matched?(pattern: string): void };
type SessionRoute = EditorLive['routes'][number];

const sessionPrefix = '/api/frontend-sessions/';
export const isEditorLivePath = (path: string) => path.startsWith(sessionPrefix) || path.startsWith(editorTransferPath) || path === editorConnectionPath;

/** The routes an editor page uses. The caller has already checked the site, owner access and, for JSON, the media type. */
export async function serveEditorLive(live: EditorLive, request: Incoming) {
  if (request.path.startsWith(sessionPrefix)) return serveSession(live, request);
  if (request.path === editorConnectionPath) return connect(live, request);
  return transfer(live, request);
}

async function connect(live: EditorLive, { req, res, matched }: Incoming) {
  matched?.(editorConnectionPath);
  if (req.method !== 'POST') throw new Refusal('not_found', 'Route not found.');
  live.register(editorConnection.parse(await readJson(req)));
  return json(res, ok(null));
}

async function transfer(live: EditorLive, { req, res, path, matched }: Incoming) {
  matched?.(editorTransferPath + ':id');
  const id = path.slice(editorTransferPath.length);
  if (req.method === 'GET') {
    const bytes = live.transfers.read(id);
    if (!bytes) throw new Refusal('not_found', 'This transfer has ended.');
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length, 'cache-control': 'no-store' });
    return void res.end(bytes);
  }
  if (req.method !== 'POST' || !live.transfers.write(id, await readBytes(req, maxDocumentBytes))) throw new Refusal('not_found', 'This transfer has ended.');
  return json(res, ok(null));
}

/** `/api/frontend-sessions/stream` and `/api/frontend-sessions/:sessionId/responses`, served by Jini's handlers. */
async function serveSession(live: EditorLive, request: Incoming) {
  const { req, res, path } = request;
  const match = sessionRoute(live.routes, req.method, path);
  if (!match) throw new Refusal('not_found', 'Route not found.');
  request.matched?.(match.route.path);
  const closed = new AbortController();
  res.once('close', () => closed.abort());
  const body = req.method === 'POST' ? await readBytes(req, 1024 * 1024) : undefined;
  const response = await match.route.handler({ request: webRequest(request, body, closed.signal), params: match.params, locals: {} });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) return void res.end();
  Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]).on('error', () => res.destroy()).pipe(res);
}

function sessionRoute(routes: readonly SessionRoute[], method: string | undefined, path: string) {
  const session = path.slice(sessionPrefix.length).split('/');
  const sessionId = session.length === 2 ? session[0]! : undefined;
  const pattern = sessionId ? sessionPrefix + ':sessionId/' + session[1] : path;
  const route = routes.find(candidate => candidate.path === pattern && candidate.method.toUpperCase() === method);
  const params: Record<string, string> = sessionId ? { sessionId } : {};
  return route && { route, params };
}

function webRequest({ req, address }: Incoming, body: Buffer | undefined, signal: AbortSignal) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
  return new Request(new URL(req.url ?? '/', address), { method: req.method ?? 'GET', headers, body: body && new Uint8Array(body), signal });
}
