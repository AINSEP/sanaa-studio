import { Refusal, threadId, type ChatSettings, type ChatSettingsChange, type ChosenProvider, type Invocation } from '@sanaa/contracts';
import type { ChatHistory, ChatSettingsStore } from '../ports.js';

export type ConversationSettings = ChatSettings & { conversationId: string };
type Deps = {
  history: Pick<ChatHistory, 'get'>; store?: ChatSettingsStore;
  /** The provider Studio would use when a conversation has none of its own. */
  selected(): Promise<ChosenProvider | undefined>;
  select(provider: ChosenProvider): Promise<unknown>;
};

/** Each conversation's provider, model, effort and folder. Only what was chosen is stored, never a fallback. */
export function createChatSettings(deps: Deps) {
  const { history } = deps;
  const stored = async (id: string) => await deps.store?.get(id) ?? {};
  const known = async (id: string) => {
    if (id !== threadId && !await history.get(id)) throw new Refusal('not_found', 'This conversation is no longer available.');
  };
  return {
    stored,
    async get(conversationId = threadId): Promise<ConversationSettings> {
      await known(conversationId);
      const settings = await stored(conversationId);
      return { conversationId, ...settings, provider: settings.provider ?? await deps.selected() };
    },
    async set(change: ChatSettingsChange, caller: Invocation['caller']): Promise<ConversationSettings> {
      const conversationId = change.conversationId ?? threadId;
      await known(conversationId);
      const settings = apply(await stored(conversationId), change, await deps.selected());
      await deps.store?.put(conversationId, settings);
      // A new chat starts from the owner's own choices, not from what an agent set.
      if (caller === 'owner') {
        await deps.store?.setLast(settings);
        if (change.provider) await deps.select(change.provider);
      }
      return { conversationId, ...settings };
    },
    async start(conversationId: string) { await deps.store?.put(conversationId, await deps.store.last()); },
    async inherit(conversationId: string, source: string) { await deps.store?.put(conversationId, await deps.store.get(source)); },
    async forget(conversationId: string) { await deps.store?.put(conversationId, undefined); },
  };
}

function apply(current: ChatSettings, change: ChatSettingsChange, selected: ChosenProvider | undefined): ChatSettings {
  const provider = change.provider ?? current.provider ?? selected;
  const moved = change.provider !== undefined && current.provider !== undefined && change.provider !== current.provider;
  const kept = moved ? { folder: current.folder } : current;
  const next = { provider, model: pick(change.model, kept.model), reasoning: pick(change.reasoning, kept.reasoning), folder: pick(change.folder, kept.folder) };
  return Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
}

/** Absent keeps the value and `null` clears it. */
function pick(change: string | null | undefined, current: string | undefined) {
  return change === undefined ? current : change ?? undefined;
}
