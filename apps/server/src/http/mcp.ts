import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CommandCaller } from '../adapters/jini/command-surface.js';
import { bridgeNodeHttp } from '../adapters/jini/node-http.js';
import type { compose } from '../composition/index.js';

type Mount = Awaited<ReturnType<typeof compose>>['mcp'];
export function serveMcp(required: { req: IncomingMessage; res: ServerResponse; address: string; mount: Mount; caller: CommandCaller }) {
  const { mount, caller } = required;
  return bridgeNodeHttp(required, (request, body) => {
    if ('mcpReady' in caller && body && typeof body === 'object' && 'method' in body && body.method === 'tools/list') caller.mcpReady();
    return mount(request, caller);
  });
}
