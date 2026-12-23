import { json, type ChatEvent, type ChatMessage } from '@sanaa/contracts';
import { z } from 'zod';

const card = z.record(z.string(), json);

/**
 * A saved approval card as an agent may read it back. The card's sentence names the owner's records, so it stays with the
 * owner; the tool and its exact input are unchanged.
 */
export function agentEvent<E extends ChatEvent>(event: E): E {
  if (event.kind !== 'tool_use' || event.name !== 'studio_approval') return event;
  const parsed = card.safeParse(event.input);
  if (!parsed.success) return event;
  return { ...event, input: Object.fromEntries(Object.entries(parsed.data).filter(([key]) => key !== 'subject')) };
}

export function agentMessage(message: ChatMessage): ChatMessage {
  return message.events ? { ...message, events: message.events.map(agentEvent) } : message;
}
