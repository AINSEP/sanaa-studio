import { QUIET_REQUEST_HEADER } from '@jini-ai/core/contracts/observability';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { finished } from 'node:stream/promises';
import { approvalReloadMessage, editorTransferPath, fontBytesLimit, ok, pageEventsPath, Refusal, refuse, toolCall, type Failure, type LocalAccessMode, type LocalAccessStatus, type McpCredential } from '@sanaa/contracts';
import { secretRoute } from '../extensions/secrets/http.js';
import { voiceRoute } from './voice.js';
import { openChatStream, streamChat } from './chat.js';
import { externalDriverRoute } from './external-driver.js';
import type { compose } from '../composition/index.js';
import { operation } from '../errors.js';
import type { LocalAccessPolicy } from '../ports/local-access.js';
import { assetPathId, availableAssetFile, sendFile, studioFile, studioRoute } from './content.js';
import { sendEditorFile } from './editor-files.js';
import { isEditorLivePath, serveEditorLive } from './editor-live.js';
import { clientSignal, json, readBytes, readJson, sendFailure } from './io.js';
import { jobEvents } from './job-events.js';
import { serveMcp } from './mcp.js';
import { ownerPairPath, type OwnerSession } from './owner-session.js';

type Request = { failure?: Failure; req: IncomingMessage; res: ServerResponse; path: string; matched(pattern: string): void };

type Runtime = {
  access: LocalAccessPolicy; address: string; ownerSession: OwnerSession; mcpToken: string; studio: string;
  pageEvents?: RequestListener;
  diagnostics?: ReturnType<typeof import('../adapters/jini/observability.js').observabilityRoutes>;
  host: Awaited<ReturnType<typeof compose>>;
};

export async function route(runtime: Runtime, req: IncomingMessage, res: ServerResponse) {
  res.setHeader('x-content-type-options', 'nosniff');
  const isPage = (path: string) => studioRoute(path, runtime.host.routes.table())?.page === true;
  const path = URL.parse(req.url ?? '/', runtime.address)?.pathname;
  if (path === undefined) return json(res, refuse('invalid_input', 'Send a valid request path.'), 400);
  const credentials = accessCredentials(runtime, { req, path });
  const admission = runtime.access.trustedSite(req, { address: runtime.address, isPage, credentials });
  if (!admission.ok) {
    await operation(runtime.host.errors, { name: 'http.request', responseStatus: () => res.statusCode,
      work: async () => ok(rejectSite(res, admission, isPageDocument(req) && isPage(path))) });
    return;
  }
  const tracked = trackRoute(runtime.host.errors.observability.trackRequest({ method: req.method ?? 'GET', path: 'unmatched' }));
  try {
    const input: Request = { req, res, path, matched: tracked.matched };
    const result = await tracked.run(() => operation(runtime.host.errors, { name: 'http.request', responseStatus: () => res.statusCode,
      work: async () => { await dispatch(runtime, input); return input.failure ?? ok(undefined); } }));
    if (!result.ok && !res.writableEnded) sendFailure(res, result, runtime.host.errors);
  } finally {
    tracked.end(res);
  }
}

function isPageDocument(req: IncomingMessage) {
  return isRead(req) && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
}

function rejectSite(res: ServerResponse, admission: Extract<ReturnType<LocalAccessPolicy['trustedSite']>, { ok: false }>, document: boolean) {
  if (document) {
    res.writeHead(admission.status === 401 ? 401 : 403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    return res.end('Studio could not open this page. Open Studio directly from the launcher and try again.');
  }
  if (admission.status === 401) return json(res, { ok: false, code: admission.code, message: admission.message }, 401);
  return json(res, refuse('unavailable', 'This request must come from the local Studio origin.'), 403);
}

function accessCredentials({ ownerSession, host, mcpToken }: Runtime, { req, path }: Pick<Request, 'req' | 'path'>) {
  const shell = ownerSession.credential;
  if (path !== '/mcp') return { shell };
  const token = req.headers.authorization?.match(/^Bearer ([^\s,]+)$/)?.[1];
  return { shell, bearer: token && host.chat.authorized(token) ? token : mcpToken };
}

function acceptsJson(runtime: Runtime, input: Pick<Request, 'req' | 'path'>) {
  return runtime.access.acceptsJson(input.req, runtime.address, accessCredentials(runtime, input));
}

// Start the scope before the first settings query. Only the registered pattern is saved at the end.
function trackRoute(tracker: ReturnType<Runtime['host']['errors']['observability']['trackRequest']>) {
  let pattern: string | undefined;
  return {
    run: <T>(work: () => T) => tracker.run ? tracker.run(work) : work(),
    matched: (label: string) => { pattern ??= label; },
    end(res: ServerResponse) {
      tracker.end({ statusCode: res.statusCode, routePattern: pattern ?? 'unmatched', quietWhenFast: res.getHeader(QUIET_REQUEST_HEADER) === '1' });
    },
  };
}

function at(input: Request, pattern: string) {
  const hit = input.path === pattern;
  if (hit) input.matched(pattern);
  return hit;
}

/** A route whose last part is one caller-chosen value. */
function under(input: Request, prefix: string) {
  const hit = input.path.startsWith(prefix);
  if (hit) input.matched(prefix + ':id');
  return hit;
}
function isRead(req: IncomingMessage) { return req.method === 'GET' || req.method === 'HEAD'; }

async function dispatch(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  if (at(input, '/mcp')) return mcp(runtime, req, res);
  if (runtime.diagnostics?.paths.has(path)) return ownerDiagnostics(runtime, input, runtime.diagnostics.handle);
  if (path.startsWith('/api/')) return api(runtime, input);
  if (!isRead(req)) throw new Refusal('not_found', 'Route not found.');
  if (under(input, '/editors/')) return sendEditorFile(req, res, { ...runtime.host.editors, path, origin: runtime.address });
  return page(runtime, input);
}

async function page(runtime: Runtime, { req, res, path, matched }: Request) {
  const routes = runtime.host.routes.table();
  const found = studioRoute(path, routes);
  if (found) matched(found.pattern);
  const file = await studioFile({ root: runtime.studio, path, routes });
  if (found?.page && runtime.access.mayStartOwnerSession(req, runtime.address) && await runtime.host.settings.localAccess() === 'open') {
    // A browser reloading after a restart needs the current launch's session.
    res.setHeader('cache-control', 'no-store');
    res.setHeader('set-cookie', runtime.ownerSession.setCookie());
  }
  return sendFile(req, res, file);
}

async function api(runtime: Runtime, input: Request) {
  const { req, res } = input;
  const method = req.method;
  if (method === 'GET' && at(input, '/api/health')) return json(res, { ready: true });
  // Before the owner gate: the test driver authenticates with its chat run's token, as a CLI does on /mcp.
  if (await externalDriverRoute(runtime, input)) return;
  const mode = await runtime.host.settings.localAccess();
  if (method === 'GET' && at(input, '/api/local-access')) {
    return json(res, { localAccess: mode, canManage: ownerAllowed(runtime, req, mode) } satisfies LocalAccessStatus);
  }
  if (method === 'GET' && mode === 'locked' && at(input, ownerPairPath)) return pairOwner(runtime, req, res);
  if (!ownerAllowed(runtime, req, mode)) {
    // Refused before any owner route is matched.
    input.matched('/api/(locked)');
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
  if (at(input, '/api/voice')) return voiceRoute(runtime.host.voice, input);
  if (isEditorLivePath(path)) return editorPage(runtime, input);
  if (chatPaths.has(path)) return chatPage(runtime, input);
  // The origin and local-access checks above also protect the telemetry ingress.
  if (runtime.pageEvents && at(input, pageEventsPath)) return pageEvents(runtime.pageEvents, input);
  if (at(input, '/api/secrets')) return ownerSecrets(runtime, input);
  if (req.method === 'POST') return ownerPost(runtime, input);
  if (req.method === 'GET' && at(input, '/api/local-access/token')) return mcpCredential(runtime, { req, res });
  return ownerRead(runtime, input);
}

const chatPaths = new Set(['/api/agents', '/api/agents/rescan', '/api/attachments']);

/** Jini's chat routes. Upload bytes are posted as they are; every other change is JSON. */
function chatPage(runtime: Runtime, { req, res, path }: Request) {
  const upload = path === '/api/attachments' && req.method === 'POST';
  if (!upload && !isRead(req) && !acceptsJson(runtime, { req, path })) return unsupportedMedia(res);
  return runtime.host.chatRoutes({ req, res, path, address: runtime.address });
}

/** Document bytes are posted as they are; everything else an editor page posts is JSON. */
function editorPage(runtime: Runtime, { req, res, path, matched }: Request) {
  const needsJson = req.method === 'POST' && !path.startsWith(editorTransferPath);
  if (needsJson && !acceptsJson(runtime, { req, path })) return unsupportedMedia(res);
  return serveEditorLive(runtime.host.editorLive, { req, res, path, matched, address: runtime.address });
}

async function mcpCredential(runtime: Runtime, { req, res }: Pick<Request, 'req' | 'res'>) {
  // Check the cookie directly as well as the mode so a request admitted in open mode cannot read the credential.
  if (!shellAuthorized(runtime, req)) return json(res, refuse('unavailable', 'The Studio shell cookie is required.'), 403);
  if (await runtime.host.settings.localAccess() !== 'locked') throw new Refusal('not_found', 'Local access is open.');
  return json(res, { token: runtime.mcpToken } satisfies McpCredential);
}

async function ownerRead(runtime: Runtime, input: Request) {
  const { req, res, path } = input;
  const { host } = runtime;
  if (isRead(req) && under(input, '/api/video-previews/')) {
    res.setHeader('cache-control', 'no-store');
    return host.proxies.read(assetPathId(path), file => sendFile(req, res, file));
  }
  if (isRead(req) && under(input, '/api/assets/')) {
    const asset = await host.library.available(assetPathId(path));
    return sendFile(req, res, await availableAssetFile(host.library.locate(asset)));
  }
  if (isRead(req) && under(input, '/api/asset-previews/')) return sendPreview(host.library, input);
  if (req.method === 'GET') return ownerFeed(runtime, input);
  throw noRoute();
}

const noRoute = () => new Refusal('not_found', 'Route not found.');

/** What an open page follows: the state of one part of Studio, its chat replies, or a job's events. */
function ownerFeed(runtime: Runtime, input: Request) {
  const { req, res, path, matched } = input;
  if (at(input, '/api/chat/stream')) return openChatStream(runtime.host, res, new URL(req.url ?? '/', runtime.address).searchParams.get('hub'));
  const state = ownerState(runtime.host, path);
  if (state) { matched(path); return json(res, state()); }
  if (under(input, '/api/job-events/')) return streamJobEvents(runtime, input);
  throw noRoute();
}

async function sendPreview(library: Runtime['host']['library'], { res, path }: Request) {
  const picture = await library.preview(assetPathId(path));
  if (!picture) throw new Refusal('not_found', 'This file holds no preview picture.');
  res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': picture.length, 'x-content-type-options': 'nosniff',
    'cache-control': 'private, max-age=86400' }).end(picture);
}

async function streamJobEvents({ host, address }: Runtime, { req, res, path }: Request) {
  const named = new URL(req.url ?? '/', address).searchParams.get('tool');
  if (named !== null && !canFollowJob(host, named)) throw new Refusal('not_found', jobEventsUnavailable);
  const toolId = named ?? 'video.job.get';
  const failed = await jobEvents(res, {
    id: path.slice('/api/job-events/'.length),
    get: async (id, signal) => {
      if (!canFollowJob(host, toolId)) return refuse('not_found', jobEventsUnavailable);
      return host.dispatcher.call({ id: toolId, input: { id } }, 'owner', { signal });
    },
  });
  if (failed) sendFailure(res, failed, host.errors);
}

const jobEventsUnavailable = 'Job events are not available for this tool.';

function canFollowJob(host: Runtime['host'], toolId: string) {
  const tool = host.tools.tools.get(toolId);
  return tool?.risk === 'read' && tool.jobEvents === true;
}

function ownerState(host: Runtime['host'], path: string): (() => unknown) | undefined {
  if (path === '/api/navigation') return () => ({ ...host.navigation(), registryRevision: host.routes.revision() });
  if (path === '/api/registry') return host.routes.snapshot;
  if (path === '/api/tools/catalog') return () => toolCatalog(host);
  if (path === '/api/modules') return host.modules.catalog;
}

/** The list and its revision are read in one synchronous step. The revision is the one `/api/registry` and `/api/navigation` report. */
function toolCatalog(host: Runtime['host']) {
  const pages = host.modules.toolPages();
  return { revision: host.routes.revision(), tools: host.tools.catalog().map(tool => ({ ...tool, page: pages.get(tool.id) })) };
}

function ownerSecrets(runtime: Runtime, input: Request) {
  const { req, res } = input;
  if (!shellAuthorized(runtime, req)) throw new Refusal('unavailable', 'The Studio shell session is required.');
  if (req.method === 'GET') return secretRoute(runtime.host.secrets, input);
  if (req.method !== 'POST') throw noRoute();
  if (!acceptsJson(runtime, input)) return unsupportedMedia(res);
  return secretRoute(runtime.host.secrets, input);
}

async function ownerPost(runtime: Runtime, input: Request) {
  const { req, res } = input;
  const { host } = runtime;
  if (at(input, '/api/uploads')) return stageMedia(runtime, input);
  if (at(input, '/api/uploads/font')) return json(res, await host.files.stage(await readBytes(req, fontBytesLimit), { kind: 'font' }));
  if (!acceptsJson(runtime, input)) return unsupportedMedia(res);
  if (at(input, '/api/tools/call') || at(input, '/api/tools/agent')) return callTool(runtime, input);
  if (at(input, '/api/chat')) return streamChat(host, req, res);
  throw new Refusal('not_found', 'Route not found.');
}

async function stageMedia({ address, host }: Runtime, { req, res }: Request) {
  const name = new URL(req.url ?? '/', address).searchParams.get('name') ?? undefined;
  const length = req.headers['content-length'];
  const declaredBytes = length === undefined ? undefined : Number(length);
  try { return json(res, await host.files.stage(req.iterator({ destroyOnReturn: false }), { name, declaredBytes })); }
  catch (error) { req.resume(); throw error; }
}

function ownerDiagnostics(runtime: Runtime, input: Request, handle: RequestListener) {
  if (!shellAuthorized(runtime, input.req)) {
    return json(input.res, refuse('unavailable', 'The Studio shell session is required.'), 403);
  }
  input.matched(input.path);
  return pageEvents(handle, input);
}

async function pageEvents(handle: RequestListener, { req, res }: Request) {
  handle(req, res);
  // A tab closed before the reply arrived is not a failure.
  await finished(res).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error; });
}

/** An agent can neither approve a call itself nor answer an approval card. */
function agentRefusal(call: ReturnType<typeof toolCall.safeParse>['data'], ownerRoute: boolean) {
  if (call?.approval) return refuse('approval_required', approvalReloadMessage);
  if (ownerRoute && call?.id === 'chat.approval.respond') return refuse('approval_self_response', approvalReloadMessage);
}

async function callTool(runtime: Runtime, request: Request) {
  const { req, res, path } = request;
  const ownerRoute = path === '/api/tools/call';
  const caller = ownerRoute && shellAuthorized(runtime, req) ? 'owner' : 'agent';
  const input = await readJson(req);
  const call = toolCall.safeParse(input).data;
  const refused = caller === 'agent' ? agentRefusal(call, ownerRoute) : undefined;
  if (refused) return json(res, refused, 403);
  const result = await runtime.host.dispatcher.call(input, caller, { signal: clientSignal(res) });
  if (!result.ok) request.failure = result;
  return json(res, result);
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
  if (!acceptsJson(runtime, { req, path: '/mcp' })) return unsupportedMedia(res);
  return serveMcp({ req, res, mount: runtime.host.mcp, caller: run ?? { kind: 'external-agent' }, reporter: runtime.host.errors.reporter });
}
