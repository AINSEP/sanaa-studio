import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { toolCall, toolId, type WorkerTurn } from '@sanaa/contracts';
import { z } from 'zod';

const response = z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1);
const query = z.string().trim().min(1).max(160);
function command(message: string) {
  if (message.startsWith('/describe ')) return { name: 'describe_tool', arguments: { id: toolId.parse(message.slice(10).trim()) } };
  if (message.startsWith('/invoke ')) {
    const { id, input } = toolCall.omit({ approval: true }).parse(JSON.parse(message.slice(8)));
    return { name: 'execute_delegated_tool', arguments: { toolId: id, input } };
  }
  return { name: 'search_tools', arguments: { query: query.parse(message.replace(/^\/search /, '').slice(0, 160)), limit: 8 } };
}

export async function runConsole(input: WorkerTurn, signal: AbortSignal) {
  const transport = new StreamableHTTPClientTransport(new URL(input.endpoint), {
    requestInit: { headers: { authorization: 'Bearer ' + input.token } },
  });
  const client = new Client({ name: 'sanaa-local-assistant', version: '0.1.0' });
  try {
    await client.connect(transport, { timeout: 5000, signal });
    const result = await client.callTool(command(input.message), undefined, { timeout: 30_000, signal });
    const content = response.parse(result.content);
    const text = content[0]!.text;
    return result.isError ? text.slice(0, 22_000) : prettify(text);
  } finally {
    await client.close();
  }
}

function prettify(text: string) {
  try { return '\x60\x60\x60json\n' + JSON.stringify(JSON.parse(text), null, 2).slice(0, 22_000) + '\n\x60\x60\x60'; }
  catch { return text.slice(0, 22_000); }
}
