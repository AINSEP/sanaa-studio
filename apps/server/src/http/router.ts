import type { IncomingMessage, ServerResponse } from 'node:http';
import { fontBytesLimit, Refusal, refuse } from '@sanaa/contracts';
import { voiceRoute } from './voice.js';
import { streamChat } from './chat.js';
import type { compose } from '../composition/index.js';
import { operation } from '../errors.js';
import { maxMediaBytes } from '../adapters/media/files.js';
import { sameOriginWrite, sameSecret, trustedSite } from './access.js';
import { assetPathId, availableAssetFile, sendFile, studioFile } from './content.js';
import { json, readBytes, readJson } from './io.js';
import { jobEvents } from './job-events.js';
import { serveMcp } from './mcp.js';
import { ownerPairPath, type OwnerSession } from './owner-session.js';

type Request = { req: IncomingMessage; res: ServerResponse; path: string };

type Runtime = {
  address: string; ownerSession: OwnerSession; mcpToken: string; studio: string;
  host: Awaited<ReturnType<typeof compose>>;
};

export async function route(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  res.setHeader('x-content-type-options', 'nosniff');
  if (!trustedSite(req, runtime.address)) return json(res, refuse('unavailable', 'This request must come from the local Studio origin.'), 403);
  const path = new URL(req.url ?? '/', runtime.address).pathname;
  const label = routeLabel(path);
  const tracker = runtime.host.errors.observability.trackRequest({ method: req.method ?? 'GET', path: label });
  try {
    const result = await operation(runtime.host.errors, { name: 'http.request', work: () => dispatch(runtime, { req, res, path }) });
    if (!result.ok) sendFailure(res, result);
  } finally {
    tracker.end({ statusCode: res.statusCode, routePattern: label });
  }
}

function routeLabel(path: string) {
  if (path.startsWith('/api/')) return '/api/:transport';
  return path === '/mcp' ? '/mcp' : '/:studio';
}
function sendFailure(res: ServerResponse, failure: Extract<import('@sanaa/contracts').Outcome, { ok: false }>) {
  if (!res.headersSent) json(res, failure, statusCode(failure.code));
  else if (!res.writableEnded) res.end();
}
function isRead(req: IncomingMessage) { return req.method === 'GET' || req.method === 'HEAD'; }

async function dispatch(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  if (path === '/mcp') return mcp(runtime, req, res);
  if (path.startsWith('/api/')) return api(runtime, input);
  if (!isRead(req)) throw new Refusal('not_found', 'Route not found.');
  return sendFile(req, res, await studioFile({ root: runtime.studio, path, routes: runtime.host.routes.table() }));
}

async function api(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  const method = req.method;
  if (method === 'GET' && path === '/api/health') return json(res, { ready: true });
  if (method === 'GET' && path === ownerPairPath) return pairOwner(runtime, req, res);
  return owner(runtime, input);
}

function pairOwner(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  const code = new URL(req.url ?? '/', runtime.address).searchParams.get('code') ?? undefined;
  const cookie = req.headers.authorization ? undefined : runtime.ownerSession.redeem(code);
  const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
  if (!cookie) { res.writeHead(403, headers).end('This pairing link is invalid or expired. Restart Studio for a new link.'); return; }
  res.writeHead(303, { ...headers, 'set-cookie': cookie, location: '/' }).end();
}

async function owner(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  if (req.headers.authorization || !runtime.ownerSession.accepts(req.headers.cookie)) {
    return json(res, refuse('unavailable', 'Open the Studio pairing link to authorize this request.'), 403);
  }
  if (!isRead(req) && !sameOriginWrite(req)) return json(res, refuse('unavailable', 'This action must come from the Studio page.'), 403);
  if (path === '/api/voice') return voiceRoute(runtime.host.voice, input);
  if (req.method === 'POST') return ownerPost(runtime, input);
  return ownerRead(runtime, input);
}

async function ownerRead(runtime: Runtime, { req, res, path }: Request) {
  const { host } = runtime;
  if (path.startsWith('/api/assets/') && isRead(req)) {
    const asset = await host.library.available(assetPathId(path));
    return sendFile(req, res, await availableAssetFile(host.library.locate(asset)));
  }
  if (req.method === 'GET') {
    const state = ownerState(host, path);
    if (state) return json(res, state());
    if (path.startsWith('/api/job-events/')) {
      const tool = jobTool(host, new URL(req.url ?? '/', runtime.address).searchParams.get('tool'));
      return jobEvents(req, res, { id: path.split('/').at(-1), get: id => host.dispatcher.call({ id: tool, input: { id } }, 'owner') });
    }
  }
  throw new Refusal('not_found', 'Route not found.');
}

/** Job events follow video jobs by default, or a registered read-only `*.job.get` tool such as `photo.job.get` or `modules.engine.job.get`. */
function jobTool(host: Runtime['host'], named: string | null) {
  if (named === null) return 'video.job.get';
  const tool = host.tools.tools.get(named);
  if (!tool || tool.risk !== 'read' || !/^[a-z_]+(?:\.[a-z_]+)?\.job\.get$/.test(named)) throw new Refusal('not_found', 'Job events are not available for this tool.');
  return named;
}

function ownerState(host: Runtime['host'], path: string): (() => unknown) | undefined {
  if (path === '/api/navigation') return () => ({ ...host.navigation(), registryRevision: host.routes.revision() });
  if (path === '/api/registry') return host.routes.snapshot;
  if (path === '/api/tools/catalog') return host.tools.catalog;
  if (path === '/api/modules') return host.modules.catalog;
}

async function ownerPost(runtime: Runtime, { req, res, path }: Request) {
  const { host } = runtime;
  if (path === '/api/tools/call') return json(res, await host.dispatcher.call(await readJson(req), 'owner'));
  if (path === '/api/tools/agent') return json(res, await host.dispatcher.call(await readJson(req), 'agent'));
  if (path === '/api/uploads') return json(res, await host.files.stage(await readBytes(req, maxMediaBytes)));
  if (path === '/api/uploads/font') return json(res, await host.files.stage(await readBytes(req, fontBytesLimit), { kind: 'font' }));
  if (path === '/api/chat') return streamChat(host, req, res);
  throw new Refusal('not_found', 'Route not found.');
}

async function mcp(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  const bearer = 'Bearer ' + runtime.mcpToken;
  const auth = req.headers.authorization;
  const run = auth?.startsWith('Bearer ') ? runtime.host.chat.authorized(auth.slice(7)) : undefined;
  if (!run && !sameSecret(auth, bearer)) return json(res, refuse('unavailable', 'An MCP bearer token is required.'), 401);
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
  return serveMcp({ req, res, address: runtime.address, mount: runtime.host.mcp, caller: run ?? { kind: 'external-agent' } });
}

function statusCode(code: string) {
  return ({ invalid_input: 400, not_found: 404, unavailable: 503, busy: 429, conflict: 409 })[code] ?? 500;
}
