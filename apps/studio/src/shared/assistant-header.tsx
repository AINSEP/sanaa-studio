import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@jini-ai/ui-kit/react';
import { ConversationList, ConversationTitle, defaultConversationListHooks } from '@jini-ai/chat/react';
import { RemixIcon, useT } from '@jini-ai/ui';
import type { ComponentProps } from 'react';
import type { useConversations } from './chat-conversations.js';

export function DockIcon({ label, icon, onClick, disabled }: {
  label: string; icon: ComponentProps<typeof RemixIcon>['name']; onClick(): void; disabled?: boolean;
}) {
  return <button type="button" className="jini-assistant-dock-icon-button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
    <RemixIcon name={icon} size={16}/>
  </button>;
}

type HeaderProps = {
  model: ReturnType<typeof useConversations>; busy: boolean; expanded: boolean; expand(): void; close(): void;
};

export function AssistantHeader({ model, busy, expanded, expand, close }: HeaderProps) {
  const t = useT();
  const id = model.active?.id ?? null;
  const title = model.rows.find(row => row.id === id)?.title ?? null;
  const rename = async (next: string) => { if (id) await model.rename(id, next); };
  const display = title ?? t('New chat');
  return <header className="jini-chat-pane__header sanaa-chat-header">
    <div className="jini-chat-pane__heading">
      <h2 className="jini-chat-pane__title" title={display}>
        <ConversationTitle key={id} title={title} displayTitle={display} disabled={busy || !id} onRename={rename}/>
      </h2>
    </div>
    <DockIcon label={t('New chat')} icon="add-line" onClick={model.newChat} disabled={busy}/>
    <ChatHistory model={model} busy={busy}/>
    {!expanded && <DockIcon label={t('Expand chat')} icon="fullscreen-line" onClick={expand}/>}
    <DockIcon label={t(expanded ? 'Leave chat' : 'Close assistant')} icon="close-line" onClick={close}/>
  </header>;
}

function ChatHistory({ model, busy }: Pick<HeaderProps, 'model' | 'busy'>) {
  const t = useT();
  const saved = model.rows.filter(row => row.title || row.messageCount > 0);
  const select = (id: string) => { if (!busy) void model.select(id); };
  const confirmation = useChatDelete();
  return <><ConversationList hooks={defaultConversationListHooks} conversations={saved} activeConversationId={model.active?.id ?? null}
    triggerLabel={t('Chat history')} createDisabled={busy} onSelect={select} onCreate={model.newChat}
    onDelete={busy ? undefined : model.remove} onRename={busy ? undefined : model.rename} confirmDelete={confirmation.ask}
    emptyState={t('No conversations yet.')}/>
    <ConfirmDialog open={confirmation.open} className="studio-confirm" title={t('Delete conversation?')}
      consequence={t('The transcript will be removed. This cannot be undone.')} tone="danger"
      confirmLabel={t('Delete conversation')} cancelLabel={t('Cancel')} agentMayConfirm={false}
      onConfirm={confirmation.approve} onCancel={confirmation.cancel}/>
  </>;
}

function useChatDelete() {
  const [open, setOpen] = useState(false);
  const pending = useRef<(confirmed: boolean) => void>(undefined);
  useEffect(() => () => { pending.current?.(false); }, []);
  const answer = (confirmed: boolean) => {
    pending.current?.(confirmed);
    pending.current = undefined;
    setOpen(false);
  };
  return {
    open,
    ask: () => new Promise<boolean>(resolve => {
      pending.current?.(false);
      pending.current = resolve;
      setOpen(true);
    }),
    approve: () => answer(true),
    cancel: () => answer(false),
  };
}

