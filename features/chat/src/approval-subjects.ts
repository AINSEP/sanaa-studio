import { lookUp, unread, type ApprovalSubject } from '@sanaa/contracts';
import type { createChat } from './service.js';

type Chats = Pick<ReturnType<typeof createChat>, 'list'>;

async function findChat(chats: Chats, id: string) {
  return (await lookUp(() => chats.list()))?.find(chat => chat.id === id);
}

export async function deleteChat(chats: Chats, { id }: { id: string }): Promise<ApprovalSubject> {
  const chat = await findChat(chats, id);
  if (!chat) return unread('Permanently delete a chat that could not be looked up (ID {id})?', id);
  return { sentence: 'Permanently delete the chat {chat}?', values: { chat: chat.title ?? '' }, covers: ['id'] };
}

/** The message is what is being approved, so the sentence carries all of it. */
export async function sendMessage(chats: Chats, { message, conversationId }: { message: string; conversationId?: string }): Promise<ApprovalSubject> {
  const covers = ['message', 'conversationId'];
  if (!conversationId) return { sentence: 'Send this message to the assistant: {message}', values: { message }, covers };
  const chat = await findChat(chats, conversationId);
  if (!chat) return { sentence: 'Send this message to the assistant, in a chat that could not be looked up (ID {id}): {message}',
    values: { id: conversationId, message }, covers: [] };
  return { sentence: 'Send this message to the assistant in the chat {chat}: {message}', values: { chat: chat.title ?? '', message }, covers };
}
