import { useEffect, useState } from 'react';
import { defaultConversationListHooks } from '@jini-ai/chat/react';
import {
  useChatListOverlay, useCleanupPreview, useSelectedDeletion,
  type ChatCleanupClient, type ChatCleanupCopy, type WiredChatCleanup,
} from '@jini-ai/chat/react/chat-cleanup/chat-cleanup.hooks';
import { useT } from '@jini-ai/ui';
import { Refusal } from '@sanaa/contracts';
import type { useConversations } from './chat-conversations.js';

type Model = ReturnType<typeof useConversations>;

function cleanupCopy(t: ReturnType<typeof useT>): ChatCleanupCopy {
  const unavailable = t('Studio supports deletion by selection only.');
  return {
    open: t('Clean up chats'), done: t('Done'), untitled: t('New chat'),
    deleteSelected: ({ count }) => t('Delete selected ({count})', { count }),
    deleteSelectedBody: t('The selected conversations and their transcripts will be removed. This cannot be undone.'),
    errors: { notConfigured: unavailable, invalid: unavailable, failed: t('Studio could not delete the selected conversations.') },
    olderThan: t('Older than (days)'), reason: ({ reason }) => t(reason),
    dialog: {
      preview: t('Preview'), confirm: t('Delete'), choose: t('Choose again'), expired: t('Preview expired.'),
      partial: t('Some conversations were kept.'), count: ({ count }) => t('{count} conversations', { count }),
    },
  };
}

function selectionClient(model: Model, copy: ChatCleanupCopy): ChatCleanupClient {
  // Studio's dispatcher has no pin or age-preview tools. Never authorize those through delete-by-ID.
  const unsupported = async () => { throw new Refusal('unavailable', copy.errors.notConfigured); };
  return {
    preview: unsupported, apply: unsupported, setPinned: unsupported,
    async deleteSelected({ ids }) {
      const { deleted, kept: pending, failed } = await model.remove(ids);
      const kept = [...failed, ...pending].map(id => ({ id, title: null, reason: 'unknown' }));
      return { deleted, kept };
    },
  };
}

export function useStudioCleanup(model: Model): WiredChatCleanup {
  const copy = cleanupCopy(useT());
  const [open, setSelecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [olderThanDays, setOlderThanDays] = useState(30);
  const client = selectionClient(model, copy);
  const onError = () => setError(copy.errors.failed);
  const { hide, ...overlay } = useChatListOverlay({ client, onError });
  const ports = { client, copy, hide, onError };
  const selection = useSelectedDeletion({ ...ports, clearError: () => setError(null) });
  const useDialog = useCleanupPreview({ ...ports, olderThanDays, clock: Date.now });
  function setOpen(next: boolean) {
    setSelecting(next);
    selection.select({ ids: [] });
    setError(null);
  }
  return {
    ...overlay, ...selection, listHooks: historyHooks(open), kit: { Button: 'button' },
    copy, open, setOpen, olderThanDays, setOlderThanDays, useDialog, error,
  };
}

function useSelectionOpen(selecting: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => { if (selecting) setOpen(true); }, [selecting, setOpen]);
}

function historyHooks(selecting: boolean): WiredChatCleanup['listHooks'] {
  return {
    ...defaultConversationListHooks,
    useConversationListView(input, options) {
      const view = defaultConversationListHooks.useConversationListView(input, options);
      useSelectionOpen(selecting, view.setOpen);
      return view;
    },
  };
}
