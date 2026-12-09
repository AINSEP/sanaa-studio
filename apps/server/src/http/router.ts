import type { IncomingMessage, ServerResponse } from 'node:http';
import { fontBytesLimit, Refusal, refuse } from '@sanaa/contracts';
import { voiceRoute } from './voice.js';
import { streamChat } from './chat.js';
import type { compose } from '../composition/index.js';
import { operation } from '../errors.js';
import { maxMediaBytes } from '../adapters/media/files.js';
import { ownerAuthorized, sameSecret, trustedSite } from './access.js';
import { assetPathId, availableAssetFile, sendFile, studioFile } from './content.js';
import { json, readBytes, readJson } from './io.js';
import { jobEvents } from './job-events.js';
import { serveMcp } from './mcp.js';
import { registryDescriptors } from '../wiring.js';

type Request = { req: IncomingMessage; res: ServerResponse; path: string };

type Runtime = {
  address: string; ownerToken: string; mcpToken: string; studio: string;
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
  return sendFile(req, res, await studioFile({ root: runtime.studio, path }));
}

async function api(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  const method = req.method;
  if (method === 'GET' && path === '/api/health') return json(res, { ready: true });
  if (method === 'GET' && path === '/api/session') {
    if (req.headers['x-sanaa-session'] !== 'studio') throw new Refusal('unavailable', 'Open Studio to start a local session.');
    return json(res, { token: runtime.ownerToken });
  }
  if (path.startsWith('/api/assets/') && isRead(req)) {
    const asset = await runtime.host.library.available(assetPathId(path));
    return sendFile(req, res, await availableAssetFile(runtime.host.library.locate(asset)));
  }
  return owner(runtime, input);
}

async function owner(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  if (!ownerAuthorized(req, runtime.ownerToken)) return json(res, refuse('unavailable', 'Open Studio to authorize this request.'), 403);
  const { host } = runtime;
  if (path === '/api/voice') return voiceRoute(host.voice, input);
  if (req.method === 'POST') return ownerPost(runtime, input);
  if (req.method === 'GET') {
    if (path === '/api/navigation') return json(res, host.navigation());
    if (path === '/api/tools/catalog') return json(res, registryDescriptors(host.registry));
    if (path.startsWith('/api/job-events/')) return jobEvents(req, res, {
      id: path.split('/').at(-1), get: id => host.dispatcher.call({ id: 'video.job.get', input: { id } }, 'owner'),
    });
  }
  throw new Refusal('not_found', 'Route not found.');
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
