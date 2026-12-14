import { chatEvent, type ChatEvent } from '@sanaa/contracts';
import { z } from 'zod';
import type { models } from './profile.js';

const textLimit = 24_000;

const payload = z.discriminatedUnion('type', [
  z.object({ type: z.literal('usage'), stopReason: z.string().optional(),
    usage: z.object({ input_tokens: z.number().optional(), output_tokens: z.number().optional() }).optional() }),
  z.object({ type: z.literal('text_delta'), delta: z.string() }),
  z.object({ type: z.literal('tool_use'), id: z.string(), name: z.string() }),
  z.object({ type: z.literal('tool_result'), toolUseId: z.string(), isError: z.boolean().optional() }),
  // The daemon labels its model receipts; any later CLI-reported model arrives as a switch from the launch pin.
  z.object({ type: z.literal('status'), label: z.enum(['starting_model', 'observed_model', 'model_switch']), model: z.string().min(1).max(160) }),
]);
export function createNativeEvents({ emit, token, provider }: { emit(event: ChatEvent): void; token: string; provider: keyof typeof models }) {
  const native = new Set<string>();
  let hasText = false;
  function observe(value: unknown) {
    const parsed = payload.safeParse(value);
    if (!parsed.success) return;
    const event = parsed.data;
    switch (event.type) {
      case 'usage':
        return publish(usageEvent(event));
      case 'status':
        return publish({ kind: 'ext', name: 'model', data: { model: event.model } });
      case 'text_delta':
        return text(event.delta);
      case 'tool_use':
        if (studioTool(event.name, provider)) return;
        native.add(event.id);
        return publish({ kind: 'tool_use', id: event.id, name: event.name, input: null });
      case 'tool_result':
        if (!native.delete(event.toolUseId)) return;
        return publish({ kind: 'tool_result', toolUseId: event.toolUseId, content: '', isError: event.isError ?? false });
    }
  }
  function text(delta: string) {
    hasText ||= delta.trim().length > 0;
    const redacted = delta.replaceAll(token, '[redacted]');
    for (const chunk of textChunks(redacted)) publish({ kind: 'text', text: chunk });
  }
  function publish(value: unknown) {
    const result = chatEvent.safeParse(value);
    if (result.success) emit(result.data);
  }
  return { observe, hasText: () => hasText };
}

// Studio calls get authoritative rows at the MCP server. Avoid storing native arguments or terminal output.
// OpenCode names MCP tools server_tool, so Studio's tools arrive as jini_*.
function studioTool(name: string, provider: keyof typeof models) {
  return name.startsWith('mcp__jini__') || (provider === 'opencode' && name.startsWith('jini_'));
}

// Native frames can exceed the outgoing text cap. Keep every code unit and split only between surrogate pairs.
function textChunks(value: string) {
  const chunks: string[] = [];
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + textLimit, value.length);
    if (end < value.length && splitsPair(value, end)) end -= 1;
    chunks.push(value.slice(start, end));
    start = end;
  }
  return chunks.length > 0 ? chunks : [value];
}

function splitsPair(value: string, index: number) {
  const before = value.charCodeAt(index - 1);
  const after = value.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

// Keep counts and the one actionable stop reason. Vendor metadata stays in the worker.
function usageEvent(event: Extract<z.infer<typeof payload>, { type: 'usage' }>) {
  return { kind: 'usage', inputTokens: event.usage?.input_tokens, outputTokens: event.usage?.output_tokens,
    stopReason: event.stopReason === 'max_tool_turns' ? event.stopReason : undefined };
}
