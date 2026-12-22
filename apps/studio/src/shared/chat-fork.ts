import { useCallback, useRef } from 'react';
import type { ChatMessage } from '@jini-ai/chat';
import { useForkFromMessage } from '@jini-ai/chat/react';
import { conversation, type Conversation } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from './api.js';
import type { useConversations } from './chat-conversations.js';

/** What `chat.conversation.rename` and `chat.conversation.seed` take. A longer carried-over chat keeps its ends. */
const titleChars = 50;
const seedChars = 500_000;
const seedHead = 200;

function value(reply: Awaited<ReturnType<StudioApi['invoke']>>) {
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
}

const fitted = (content: string) => content.length <= seedChars ? content
  : content.slice(0, seedHead) + '…' + content.slice(seedHead + 1 - seedChars);

/** Jini's split-chat ports over Studio's own conversation tools. */
export function forkPort(api: StudioApi, select: (row: Conversation) => void, source: () => string | undefined = () => undefined) {
  return {
    async create(title: string) {
      const { id } = conversation.parse(value(await api.invoke('chat.conversation.create', {})));
      return conversation.parse(value(await api.invoke('chat.conversation.rename', { id, title: title.slice(0, titleChars) })));
    },
    async save({ conversationId, message }: { conversationId: string; message: { content: string } }) {
      // Naming the source hands its model, effort and folder to the new chat.
      z.object({ seeded: z.literal(true) }).parse(value(await api.invoke('chat.conversation.seed',
        { conversationId, content: fitted(message.content), sourceConversationId: source() })));
    },
    async remove(id: string) { value(await api.invoke('chat.conversation.delete', { id })); },
    select,
  };
}

/** The split arrow beside Copy: a new chat that starts with this one, up to that reply. */
export function useChatFork({ api, chats, onMessagesChange }: {
  api: StudioApi; chats: ReturnType<typeof useConversations>; onMessagesChange(messages: ChatMessage[]): void;
}) {
  const { active, adopt } = chats;
  const splitting = useRef<string>(undefined);
  const port = forkPort(api, row => { void adopt(row); }, () => splitting.current);
  const source = { activeId: active?.id ?? null, paneKey: active?.id ?? '', initialMessages: active?.messages ?? [] };
  const { error, onForkFromMessage, observeMessages } = useForkFromMessage({ source, port });
  const changed = useCallback((messages: ChatMessage[]) => {
    observeMessages(messages);
    onMessagesChange(messages);
  }, [observeMessages, onMessagesChange]);
  const fork = (input: Parameters<typeof onForkFromMessage>[0]) => {
    splitting.current = input.sessionId;
    return onForkFromMessage(input);
  };
  return { error, onForkFromMessage: fork, onMessagesChange: changed };
}
