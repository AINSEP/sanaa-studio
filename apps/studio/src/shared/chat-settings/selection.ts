import { resolveChatPaneSelection, type ChatPaneAgent, type ChatPaneAgentSelection } from '@jini-ai/chat/react/chat-pane';
import type { ChatSettings, ChatSettingsChange, ProviderId } from '@sanaa/contracts';
import { providerFor } from '../chat-transport.js';

export type Change = Omit<ChatSettingsChange, 'conversationId'>;
type Selection = ChatPaneAgentSelection;

/** The picker's id for a provider: Jini drops the literal `gemini`. */
export const pickerId = (provider: ProviderId) => provider === 'gemini' ? 'gemini-cli' : provider;

/** What the conversation asks the picker for. Jini resolves it against each model list. */
export function requested({ provider, model, reasoning }: ChatSettings, selected: ProviderId, agents: readonly ChatPaneAgent[]): Selection {
  const agentId = pickerId(provider ?? selected);
  // Jini's picker lists an alias such as `opus` under the model it stands for.
  const listed = agents.find(agent => agent.id === agentId)?.models?.find(option => option.id === model);
  const named = listed?.resolvedId ?? model;
  return { agentId, ...(named ? { model: named } : {}), ...(reasoning ? { reasoning } : {}) };
}

const same = (a: Selection, b: Selection) => a.agentId === b.agentId && a.model === b.model && a.reasoning === b.reasoning;

/**
 * What a person changed, from what ChatPane reports. ChatPane uses the same callback for its own corrections, which
 * are what Jini resolves from the selection it was given, and those are never saved: a stored model that is missing
 * stays stored. Only the fields the person moved away from what is shown are written.
 */
export function pickedChange({ next, shown, agents }: { next: Selection; shown: Selection; agents: readonly ChatPaneAgent[] }): Change | undefined {
  if (!next.agentId || same(next, shown) || same(next, resolveChatPaneSelection({ agents, requested: shown }))) return;
  const provider = providerFor(next.agentId);
  if (next.agentId !== shown.agentId) return { provider, model: null, reasoning: null };
  return {
    provider,
    ...(next.model === shown.model ? {} : { model: next.model ?? null }),
    ...(next.reasoning === shown.reasoning ? {} : { reasoning: next.reasoning ?? null }),
  };
}

/** The server's merge, so a pick shows at once. A new provider drops the old model and effort. */
export function applyChange(current: ChatSettings, change: Change): ChatSettings {
  const moved = change.provider !== undefined && current.provider !== undefined && change.provider !== current.provider;
  const next: Record<string, unknown> = { ...(moved ? { folder: current.folder } : current) };
  for (const [key, value] of Object.entries(change)) next[key] = value ?? undefined;
  return Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
}

/** A run names a model only when the person picked one: the stored one, or the fallback shown while it is missing. */
export function runModel(stored: ChatSettings, shown: Selection) {
  return stored.model && stored.provider && pickerId(stored.provider) === shown.agentId ? shown.model : undefined;
}
