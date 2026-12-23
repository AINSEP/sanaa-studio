import { useCallback, useEffect, useRef, useState } from 'react';
import { chatSettings, type ChatSettings } from '@sanaa/contracts';
import type { StudioApi } from '../api.js';
import { applyChange, type Change } from './selection.js';

type ById = Partial<Record<string, ChatSettings>>;
const none: ChatSettings = {};

/** The settings in a tool's reply, or `undefined` when it failed. */
async function settingsIn(call: ReturnType<StudioApi['invoke']>) {
  const reply = await call.catch(() => undefined);
  if (!reply?.ok) return undefined;
  const { conversationId: _, ...value } = reply.value as { conversationId: string };
  return chatSettings.safeParse(value).data;
}

/**
 * Each conversation's saved provider, model, effort and folder. Opening or switching a conversation only reads.
 * `save` is for a person's own pick: it shows at once, saves in order, and goes back when the latest one is refused.
 */
export function useChatSettings({ api, conversationId }: { api: StudioApi; conversationId?: string }) {
  const [byId, setById] = useState<ById>({});
  const [failedIn, setFailedIn] = useState<string>();
  // `latest` counts the picks made in a conversation and `running` those still being saved.
  const saves = useRef({ queue: Promise.resolve(), confirmed: {} as ById, latest: {} as Partial<Record<string, number>>, running: {} as Partial<Record<string, number>> });
  const show = useCallback((id: string, value: ChatSettings) => setById(previous => ({ ...previous, [id]: value })), []);
  const reload = useCallback(async () => {
    if (!conversationId) return;
    const state = saves.current;
    const picks = state.latest[conversationId];
    const value = await settingsIn(api.invoke('chat.conversation.settings.get', { conversationId }));
    // A pick made while this was being read is newer than what it read.
    if (state.running[conversationId] || state.latest[conversationId] !== picks) return;
    state.confirmed[conversationId] = value ?? state.confirmed[conversationId] ?? {};
    show(conversationId, state.confirmed[conversationId]);
  }, [api, conversationId, show]);
  useEffect(() => { void reload(); }, [reload]);
  function save(change: Change) {
    if (!conversationId) return;
    const state = saves.current;
    const pick = state.latest[conversationId] = (state.latest[conversationId] ?? 0) + 1;
    state.running[conversationId] = (state.running[conversationId] ?? 0) + 1;
    setFailedIn(undefined);
    setById(previous => ({ ...previous, [conversationId]: applyChange(previous[conversationId] ?? {}, change) }));
    state.queue = state.queue.then(async () => {
      const value = await settingsIn(api.invoke('chat.conversation.settings.set', { ...change, conversationId }));
      state.running[conversationId] = (state.running[conversationId] ?? 1) - 1;
      if (value) state.confirmed[conversationId] = value;
      if (pick !== state.latest[conversationId]) return;
      show(conversationId, state.confirmed[conversationId] ?? {});
      if (!value) setFailedIn(conversationId);
    });
  }
  const stored = conversationId ? byId[conversationId] : undefined;
  return { stored: stored ?? none, loaded: stored !== undefined, failed: failedIn && failedIn === conversationId ? 'select' as const : false as const, save, reload };
}
