import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ErrorReporter } from '@jini-ai/core/errors/reporter';
import type { CommandCaller } from '../adapters/jini/command-surface.js';
import { serveNodeMcp } from '../adapters/jini/node-http.js';
import type { compose } from '../composition/index.js';

type Mount = Awaited<ReturnType<typeof compose>>['mcp'];
export function serveMcp(required: {
  req: IncomingMessage; res: ServerResponse; mount: Mount; caller: CommandCaller; reporter: Pick<ErrorReporter, 'record'>;
}) {
  const { req, res, mount, caller, reporter } = required;
  return serveNodeMcp({ req, res, reporter, async handle(request) {
    if ('mcpReady' in caller && await listsTools(request)) caller.mcpReady();
    return mount(request, caller);
  } });
}

/** The mount reads the body itself, so look at a copy. Only a valid JSON body reaches this. */
async function listsTools(request: Request) {
  const body: unknown = await request.clone().json();
  return typeof body === 'object' && body !== null && 'method' in body && body.method === 'tools/list';
}
