import type { ChatEvent } from '@sanaa/contracts';
import type { McpRun } from '../../src/http/chat-mcp.js';

/** A run as the chat bridge sees one. A stopped run drops later events. */
export function stoppableRun(): { run: McpRun; events: ChatEvent[]; stop(): void } {
  const controller = new AbortController();
  const events: ChatEvent[] = [];
  const emit = (event: ChatEvent) => { if (!controller.signal.aborted) events.push(event); };
  const run = { signal: controller.signal, mcpReady() {}, emit } as unknown as McpRun;
  return { run, events, stop: () => controller.abort() };
}
