import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { finished } from 'node:stream/promises';
import { editorTransferPath, fontBytesLimit, ok, pageEventsPath, Refusal, refuse, toolCall, type LocalAccessMode } from '@sanaa/contracts';
import { voiceRoute } from './voice.js';
import { streamChat } from './chat.js';
import { externalDriverRoute } from './external-driver.js';
import type { compose } from '../composition/index.js';
import { operation } from '../errors.js';
import type { LocalAccessPolicy } from '../ports/local-access.js';
import { assetPathId, availableAssetFile, sendFile, studioFile } from './content.js';
import { sendEditorFile } from './editor-files.js';
import { isEditorLivePath, serveEditorLive } from './editor-live.js';
import { clientSignal, json, readBytes, readJson, sendFailure } from './io.js';
import { jobEvents } from './job-events.js';
import { serveMcp } from './mcp.js';
import { ownerPairPath, type OwnerSession } from './owner-session.js';

type Request = { req: IncomingMessage; res: ServerResponse; path: string };

type Runtime = {
  access: LocalAccessPolicy; address: string; ownerSession: OwnerSession; mcpToken: string; studio: string;
  pageEvents?: RequestListener;
  host: Awaited<ReturnType<typeof compose>>;
};

export async function route(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  res.setHeader('x-content-type-options', 'nosniff');
  const isPage = (path: string) => path === '/' || runtime.host.routes.table().match(path) !== undefined;
  if (!runtime.access.trustedSite(req, runtime.address, isPage)) return json(res, refuse('unavailable', 'This request must come from the local Studio origin.'), 403);
  const path = URL.parse(req.url ?? '/', runtime.address)?.pathname;
  if (path === undefined) return json(res, refuse('invalid_input', 'Send a valid request path.'), 400);
  const label = routeLabel(path);
  const tracker = runtime.host.errors.observability.trackRequest({ method: req.method ?? 'GET', path: label });
  try {
    const result = await operation(runtime.host.errors, { name: 'http.request', work: async () => ok(await dispatch(runtime, { req, res, path })) });
    if (!result.ok) sendFailure(res, result, runtime.host.errors);
  } finally {
    tracker.end({ statusCode: res.statusCode, routePattern: label });
  }
}

function routeLabel(path: string) {
  if (path.startsWith('/api/')) return '/api/:transport';
  return path === '/mcp' ? '/mcp' : '/:studio';
}
function isRead(req: IncomingMessage) { return req.method === 'GET' || req.method === 'HEAD'; }

async function dispatch(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  if (path === '/mcp') return mcp(runtime, req, res);
  if (path.startsWith('/api/')) return api(runtime, input);
  if (!isRead(req)) throw new Refusal('not_found', 'Route not found.');
  if (path.startsWith('/editors/')) return sendEditorFile(req, res, { ...runtime.host.editors, path, origin: runtime.address });
  return sendFile(req, res, await studioFile({ root: runtime.studio, path, routes: runtime.host.routes.table() }));
}

async function api(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  const method = req.method;
  if (method === 'GET' && path === '/api/health') return json(res, { ready: true });
  // Before the owner gate: the test driver authenticates with its chat run's token, as a CLI does on /mcp.
  if (await externalDriverRoute(runtime, input)) return;
  const mode = await runtime.host.settings.localAccess();
  if (method === 'GET' && path === '/api/local-access') {
    return json(res, { localAccess: mode, canManage: ownerAllowed(runtime, req, mode) });
  }
  if (method === 'GET' && path === ownerPairPath && mode === 'locked') return pairOwner(runtime, req, res);
  if (!ownerAllowed(runtime, req, mode)) {
    return json(res, refuse('unavailable', 'Local access is locked. Open Studio from the launcher or use its locked-mode pairing link.'), 403);
  }
  return owner(runtime, input);
}

function ownerAllowed(runtime: Runtime, req: IncomingMessage, mode: LocalAccessMode) {
  return mode === 'open' || shellAuthorized(runtime, req);
}

function shellAuthorized(runtime: Runtime, req: IncomingMessage) {
  return runtime.access.acceptsShell(req, runtime.address, runtime.ownerSession.credential);
}

function pairOwner(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  const code = new URL(req.url ?? '/', runtime.address).searchParams.get('code') ?? undefined;
  const cookie = req.headers.authorization ? undefined : runtime.ownerSession.redeem(code);
  const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
  if (!cookie) return json(res, refuse('unavailable', 'This pairing link is invalid or expired. Restart Studio for a new link.'), 403);
  res.writeHead(303, { ...headers, 'set-cookie': cookie, location: '/' }).end();
}

async function owner(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  if (path === '/api/voice') return voiceRoute(runtime.host.voice, input);
  if (isEditorLivePath(path)) return editorPage(runtime, input);
  if (chatPaths.has(path)) return chatPage(runtime, input);
  // Jini's route checks the origin and the JSON body itself.
  if (path === pageEventsPath && runtime.pageEvents) return pageEvents(runtime.pageEvents, input);
  if (req.method === 'POST') return ownerPost(runtime, input);
  if (req.method === 'GET' && path === '/api/local-access/token') return mcpCredential(runtime, { req, res });
  return ownerRead(runtime, input);
}

const chatPaths = new Set(['/api/agents', '/api/agents/rescan', '/api/attachments']);

/** Jini's chat routes. Upload bytes are posted as they are; every other change is JSON. */
function chatPage(runtime: Runtime, { req, res, path }: Request) {
  const upload = path === '/api/attachments' && req.method === 'POST';
  if (!upload && !isRead(req) && !runtime.access.acceptsJson(req, runtime.address)) return unsupportedMedia(res);
  return runtime.host.chatRoutes({ req, res, path, address: runtime.address });
}

/** Document bytes are posted as they are; everything else an editor page posts is JSON. */
function editorPage(runtime: Runtime, { req, res, path }: Request) {
  const needsJson = req.method === 'POST' && !path.startsWith(editorTransferPath);
  if (needsJson && !runtime.access.acceptsJson(req, runtime.address)) return unsupportedMedia(res);
  return serveEditorLive(runtime.host.editorLive, { req, res, path, address: runtime.address });
}

async function mcpCredential(runtime: Runtime, { req, res }: Pick<Request, 'req' | 'res'>) {
  // Check the cookie directly as well as the mode so a request admitted in open mode cannot read the credential.
  if (!shellAuthorized(runtime, req)) return json(res, refuse('unavailable', 'The Studio shell cookie is required.'), 403);
  if (await runtime.host.settings.localAccess() !== 'locked') throw new Refusal('not_found', 'Local access is open.');
  return json(res, { token: runtime.mcpToken });
}

async function ownerRead(runtime: Runtime, { req, res, path }: Request) {
  const { host } = runtime;
  if (path.startsWith('/api/video-previews/') && isRead(req)) {
    res.setHeader('cache-control', 'no-store');
    return host.proxies.read(assetPathId(path), file => sendFile(req, res, file));
  }
  if (path.startsWith('/api/assets/') && isRead(req)) {
    const asset = await host.library.available(assetPathId(path));
    return sendFile(req, res, await availableAssetFile(host.library.locate(asset)));
  }
  if (req.method === 'GET') {
    const state = ownerState(host, path);
    if (state) return json(res, state());
    if (path.startsWith('/api/job-events/')) return streamJobEvents(runtime, { req, res, path });
  }
  throw new Refusal('not_found', 'Route not found.');
}

async function streamJobEvents({ host, address }: Runtime, { req, res, path }: Request) {
  const tool = jobTool(host, new URL(req.url ?? '/', address).searchParams.get('tool'));
  const failed = await jobEvents(res, {
    id: path.slice('/api/job-events/'.length),
    get: (id, signal) => host.dispatcher.call({ id: tool, input: { id } }, 'owner', { signal }),
  });
  if (failed) sendFailure(res, failed, host.errors);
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
  if (path === '/api/tools/catalog') return () => toolCatalog(host);
  if (path === '/api/modules') return host.modules.catalog;
}

function toolCatalog(host: Runtime['host']) {
  const pages = host.modules.toolPages();
  return host.tools.catalog().map(tool => ({ ...tool, page: pages.get(tool.id) }));
}

async function ownerPost(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  const { host } = runtime;
  if (path === '/api/uploads') {
    const name = new URL(req.url ?? '/', runtime.address).searchParams.get('name') ?? undefined;
    try { return json(res, await host.files.stage(req.iterator({ destroyOnReturn: false }), { name })); }
    catch (error) { req.resume(); throw error; }
  }
  if (path === '/api/uploads/font') return json(res, await host.files.stage(await readBytes(req, fontBytesLimit), { kind: 'font' }));
  if (!runtime.access.acceptsJson(req, runtime.address)) return unsupportedMedia(res);
  if (path === '/api/tools/call' || path === '/api/tools/agent') return callTool(runtime, input);
  if (path === '/api/chat') return streamChat(host, req, res);
  throw new Refusal('not_found', 'Route not found.');
}

async function pageEvents(handle: RequestListener, { req, res }: Request) {
  handle(req, res);
  // A tab closed before the reply arrived is not a failure.
  await finished(res).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error; });
}

async function callTool(runtime: Runtime, { req, res, path }: Request) {
  const caller = path === '/api/tools/call' ? 'owner' : 'agent';
  const input = await readJson(req);
  const result = await runtime.host.dispatcher.call(input, caller, { signal: clientSignal(res) });
  const call = toolCall.safeParse(input).data;
  if (result.ok && caller === 'owner' && isLockRequest(call)) {
    res.setHeader('set-cookie', runtime.ownerSession.setCookie());
  }
  return json(res, result);
}

function isLockRequest(call: ReturnType<typeof toolCall.parse> | undefined) {
  if (call?.id !== 'settings.local_access.set' && call?.id !== 'studio.settings.set') return false;
  return typeof call.input === 'object' && call.input !== null && 'localAccess' in call.input && call.input.localAccess === 'locked';
}

function unsupportedMedia(res: ServerResponse) {
  return json(res, refuse('invalid_input', 'Send an application/json request.'), 415);
}

async function mcp(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  const auth = req.headers.authorization;
  const run = auth?.startsWith('Bearer ') ? runtime.host.chat.authorized(auth.slice(7)) : undefined;
  if (!run && !runtime.access.acceptsBearer(req, runtime.address, runtime.mcpToken) && await runtime.host.settings.localAccess() === 'locked') {
    return json(res, refuse('unavailable', 'Local access is locked. Send the current MCP bearer token.'), 401);
  }
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
  if (!runtime.access.acceptsJson(req, runtime.address)) return unsupportedMedia(res);
  return serveMcp({ req, res, address: runtime.address, mount: runtime.host.mcp, caller: run ?? { kind: 'external-agent' } });
}
