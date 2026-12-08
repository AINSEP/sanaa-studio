import { useCallback, useEffect, useRef, useState } from 'react';
import { chatMessage, conversation, type ChatMessage, type Conversation } from '@sanaa/contracts';
import { z } from 'zod';
import { readPreference, savePreference } from './preferences.js';
import type { StudioApi } from './api.js';

type LoadedChat = { id: string; messages: ChatMessage[] };
const list = z.array(conversation);
const transcript = z.array(chatMessage);

function checked<T>(schema: z.ZodType<T>, reply: Awaited<ReturnType<StudioApi['invoke']>>) {
  if (!reply.ok) throw new Error(reply.message);
  return schema.parse(reply.value);
}

export function useConversations({ api, enabled }: { api: StudioApi; enabled: boolean }) {
  const [rows, setRows] = useState<Conversation[]>([]);
  const [active, setActive] = useState<LoadedChat>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const locked = useRef(false);
  const booted = useRef(false);
  const activate = useCallback((chat: LoadedChat) => {
    setActive(chat);
    savePreference('chat.active', chat.id);
  }, []);
  const getList = useCallback(async () => checked(list, await api.invoke('chat.conversation.list', {})), [api]);
  const load = useCallback(async (id: string) => {
    activate({ id, messages: checked(transcript, await api.invoke('chat.history', { conversationId: id })) });
  }, [activate, api]);
  const create = useCallback(async () => {
    const row = checked(conversation, await api.invoke('chat.conversation.create', {}));
    setRows(previous => [row, ...previous]);
    activate({ id: row.id, messages: [] });
  }, [activate, api]);
  const operate = useCallback(async (work: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setLoading(true);
    setFailure('');
    try { await work(); }
    catch (error) { setFailure(error instanceof Error && !(error instanceof z.ZodError) ? error.message : 'Studio could not load conversations.'); }
    finally { locked.current = false; setLoading(false); }
  }, []);
  const reload = useCallback(() => operate(async () => {
    const saved = await getList();
    setRows(saved);
    const initial = saved.find(item => item.id === readPreference('chat.active', '')) ?? saved[0];
    if (initial) await load(initial.id);
    else await create();
  }), [create, getList, load, operate]);
  useEffect(() => {
    if (enabled && !booted.current) { booted.current = true; void reload(); }
  }, [enabled, reload]);
  return { rows, active, failure, loading, reload, ...conversationActions({ api, active, create, getList, load, operate, setRows, setFailure }) };
}

function conversationActions({ api, active, create, getList, load, operate, setRows, setFailure }: {
  api: StudioApi; active?: LoadedChat; create(): Promise<void>; getList(): Promise<Conversation[]>; load(id: string): Promise<void>;
  operate(work: () => Promise<void>): Promise<void>; setRows: React.Dispatch<React.SetStateAction<Conversation[]>>; setFailure(message: string): void;
}) {
  return {
    select: (id: string) => operate(() => active?.id === id ? Promise.resolve() : load(id)),
    newChat: () => operate(create),
    rename: (id: string, title: string) => operate(async () => {
      const row = checked(conversation, await api.invoke('chat.conversation.rename', { id, title }));
      setRows(previous => previous.map(item => item.id === row.id ? row : item));
    }),
    remove: (id: string) => operate(async () => {
      const reply = await api.invoke('chat.conversation.delete', { id });
      if (!reply.ok) throw new Error(reply.message);
      const rest = await getList();
      setRows(rest);
      if (active?.id !== id) return;
      if (rest[0]) await load(rest[0].id);
      else await create();
    }),
    refreshList: async () => {
      try { setRows(await getList()); }
      catch { setFailure('Studio could not load conversations.'); }
    },
  };
}
