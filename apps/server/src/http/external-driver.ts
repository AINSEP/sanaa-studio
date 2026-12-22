import type { IncomingMessage, ServerResponse } from 'node:http';
import { id, Refusal, refuse } from '@sanaa/contracts';
import { z } from 'zod';
import { commandCall, listedCommand } from '../adapters/jini/command-surface.js';
import type { compose } from '../composition/index.js';
import type { LocalAccessPolicy } from '../ports/local-access.js';
import { json, readJson } from './io.js';

type Runtime = { access: LocalAccessPolicy; address: string; host: Awaited<ReturnType<typeof compose>> };
type Request = { req: IncomingMessage; res: ServerResponse; path: string; matched?(pattern: string): void };
type Run = NonNullable<ReturnType<Runtime['host']['chat']['authorized']>>;
type Command = { name: string; input: unknown };

const delegatedPath = '/api/delegated-tool-calls';
const delegatedCall = z.strictObject({ runId: id, toolUseId: z.string(), toolId: z.string(), input: z.unknown() });

/**
 * The tool routes Jini's test-only external driver calls instead of MCP. They answer only the bearer token of a live
 * external-driver run; every other request is left to the router untouched.
 */
export async function externalDriverRoute(runtime: Runtime, { req, res, path, matched }: Request): Promise<boolean> {
  const wanted = req.method === 'GET' ? path.startsWith('/api/tools/') : req.method === 'POST' && path === delegatedPath;
  const run = wanted ? driverRun(runtime, req) : undefined;
  if (!run) return false;
  matched?.(pattern(req, path));
  if (req.method === 'POST') await delegated(runtime, { req, res, run });
  else await lookup(runtime, { req, res, run, path });
  return true;
}

function pattern({ method }: IncomingMessage, path: string) {
  if (method === 'POST') return delegatedPath;
  return path === '/api/tools/search' ? path : '/api/tools/:id';
}

function driverRun({ host }: Runtime, req: IncomingMessage) {
  const auth = req.headers.authorization;
  const run = auth?.startsWith('Bearer ') ? host.chat.authorized(auth.slice(7)) : undefined;
  return run?.assistant.agentId === 'external-driver' ? run : undefined;
}

async function lookup(runtime: Runtime, { req, res, run, path }: Request & { run: Run }) {
  const url = new URL(req.url ?? '/', runtime.address);
  if (path === '/api/tools/search') {
    const limit = url.searchParams.get('limit');
    const input = { query: url.searchParams.get('q') ?? '', ...(limit === null ? {} : { limit: Number(limit) }) };
    return send(runtime, { res, run, command: { name: 'search_tools', input } });
  }
  const tool = decodeToolId(path.slice('/api/tools/'.length));
  const listed = listedCommand(runtime.host.commands, tool);
  if (!listed) return send(runtime, { res, run, command: { name: 'describe_tool', input: { id: tool } } });
  // The driver reads these at startup: its tools/list.
  run.mcpReady();
  json(res, listed);
}

function decodeToolId(value: string) {
  try { return decodeURIComponent(value); }
  catch { throw new Refusal('invalid_input', 'Send a valid tool ID.'); }
}

async function delegated(runtime: Runtime, { req, res, run }: Pick<Request, 'req' | 'res'> & { run: Run }) {
  if (!runtime.access.acceptsJson(req, runtime.address)) return json(res, refuse('invalid_input', 'Send an application/json request.'), 415);
  const call = delegatedCall.safeParse(await readJson(req)).data;
  if (!call) throw new Refusal('invalid_input', 'Send a valid delegated tool call.');
  if (call.runId !== run.id) return json(res, refuse('unavailable', 'This token belongs to another run.'), 403);
  return send(runtime, { res, run, command: { name: call.toolId, input: call.input } });
}

/** The MCP result object, unchanged: content (images included) and isError. */
async function send({ host }: Runtime, { res, run, command }: { res: ServerResponse; run: Run; command: Command }) {
  const disconnected = new AbortController();
  const abort = () => disconnected.abort();
  res.once('close', abort);
  try { json(res, await commandCall(host.commands, { ...command, signal: disconnected.signal }, run)); }
  finally { res.off('close', abort); }
}
