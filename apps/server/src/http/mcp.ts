import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { toolCall, toolDescribe, toolSearch } from '@sanaa/contracts';
import { z } from 'zod';
import type { compose } from '../composition/index.js';
import { chatMcp } from './chat-mcp.js';
import { metaTool } from './meta.js';

const specs = [
  ['search_tools', 'Find first-party Studio tools by keyword or intent.', toolSearch],
  ['describe_tool', 'Read the schema, risk and example for a tool.', toolDescribe],
  ['invoke', 'Invoke a Studio tool using its validated input. All agent approval rules apply.', toolCall.omit({ approval: true })],
] as const;

export async function serveMcp(required: { req: IncomingMessage; res: ServerResponse; host: Awaited<ReturnType<typeof compose>>; body: unknown; run?: NonNullable<ReturnType<Awaited<ReturnType<typeof compose>>['chat']['authorized']>> }) {
  const { req, res, host, body, run } = required;
  const server = new Server({ name: 'sanaa-studio', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    run?.mcpReady();
    return { tools: specs.map(([name, description, schema]) => ({ name, description, inputSchema: {
      ...z.toJSONSchema(schema, { io: 'input' }), type: 'object' as const,
    } })) };
  });
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const { name, arguments: input = {} } = request.params;
    const result = run ? await chatMcp({ host, run, name, input }) : await metaTool(host, name, input);
    return { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !result.ok };
  });
  // Each POST is independent. No transport session survives a browser or agent disconnect.
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } finally {
    await server.close();
  }
}
