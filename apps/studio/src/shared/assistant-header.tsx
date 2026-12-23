import { ChatCleanupPanel, ChatCleanupSelectionActions } from '@jini-ai/chat/react/chat-cleanup/ChatCleanupPanel';
import type { ChatCleanupConfirm } from '@jini-ai/chat/react/chat-cleanup/chat-cleanup.hooks';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@jini-ai/ui-kit/react';
import { ConversationList, ConversationTitle, ChatSettingsDialog, useChatSettingsDialog } from '@jini-ai/chat/react';
import { RemixIcon, useT } from '@jini-ai/ui';
import type { ComponentProps } from 'react';
import { useStudioCleanup } from './chat-cleanup.js';
import type { useConversations } from './chat-conversations.js';
import type { useAgentBehavior } from './assistant-behavior.js';

function DockIcon({ label, icon, onClick, disabled, extra = '' }: {
  label: string; icon: ComponentProps<typeof RemixIcon>['name']; onClick(): void; disabled?: boolean; extra?: string;
}) {
  return <button type="button" className={'jini-assistant-dock-icon-button' + extra} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
    <RemixIcon name={icon} size={16}/>
  </button>;
}

type HeaderProps = {
  sections: ComponentProps<typeof ChatSettingsDialog>['displaySections'];
  model: ReturnType<typeof useConversations>; busy: boolean; behavior: ReturnType<typeof useAgentBehavior>; close(): void;
};

export function AssistantHeader({ sections, model, busy, behavior, close }: HeaderProps) {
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
    <ChatHistory sections={sections} model={model} busy={busy} behavior={behavior}/>
    {/* The column is always there on a wide window, so only the narrow overlay shows this. */}
    <DockIcon label={t('Close assistant')} icon="close-line" onClick={close} extra=" studio-column-close"/>
  </header>;
}

type HistoryProps = Pick<HeaderProps, 'model' | 'busy' | 'sections' | 'behavior'>;

function ChatHistory({ model, busy, sections, behavior }: HistoryProps) {
  const t = useT();
  const saved = model.rows.filter(row => row.title || row.messageCount > 0);
  const select = (id: string) => { if (!busy) void model.select(id); };
  const confirmation = useChatDelete();
  const cleanup = useStudioCleanup(model);
  const selecting = cleanup.open && !busy;
  const remove = async (id: string) => { await model.remove([id]); };
  const editable = !busy && !selecting;
  return <><ConversationList hooks={cleanup.listHooks} conversations={cleanup.visibleConversations({ conversations: saved })}
    activeConversationId={model.active?.id ?? null} triggerLabel={t('Chat history')} createDisabled={busy}
    onSelect={select} onCreate={model.newChat} onDelete={editable ? remove : undefined}
    onRename={editable ? model.rename : undefined} confirmDelete={() => confirmation.ask()}
    selectable={selecting} selectedIds={cleanup.selectedIds} onSelectionChange={cleanup.select}
    selectionActions={<ChatCleanupSelectionActions cleanup={cleanup} confirm={confirmation.ask}/>}
    emptyState={t('No conversations yet.')}/>
    <ChatSettings behavior={behavior} sections={sections} editable={editable} cleanup={cleanup} confirm={confirmation.ask}/>
    <DeleteConfirmation confirmation={confirmation}/>
  </>;
}

function ChatSettings({ sections, editable, cleanup, confirm, behavior }: {
  behavior: HeaderProps['behavior'];
  sections: HeaderProps['sections']; editable: boolean; cleanup: ReturnType<typeof useStudioCleanup>; confirm: ChatCleanupConfirm;
}) {
  const t = useT();
  const settings = useChatSettingsDialog({});
  const startSelection = (open: boolean) => {
    settings.close();
    cleanup.setOpen(open);
  };
  return <>
    <DockIcon label={t('Chat settings')} icon="settings-3-line" onClick={() => { behavior.reload(); settings.show(); }}/>
    <ChatSettingsDialog open={settings.open} onClose={settings.close} displaySections={sections} t={t} {...behavior.ports}
      permissions={{ enabled: false, canEdit: false, capabilities: [], onChange: () => undefined,
        unavailableReason: t('Studio manages CLI permissions outside chat settings.') }}
      displayExtra={editable && <ChatCleanupPanel cleanup={{ ...cleanup, setOpen: startSelection }} confirm={confirm}/>}/>
  </>;
}

function DeleteConfirmation({ confirmation }: { confirmation: ReturnType<typeof useChatDelete> }) {
  const t = useT();
  return <ConfirmDialog open={confirmation.open} className="studio-confirm" title={confirmation.dialog?.title ?? t('Delete conversation?')}
      consequence={confirmation.dialog?.body ?? t('The transcript will be removed. This cannot be undone.')} tone="danger"
      confirmLabel={confirmation.dialog?.confirmLabel ?? t('Delete conversation')} cancelLabel={t('Cancel')} agentMayConfirm={false}
      onConfirm={confirmation.approve} onCancel={confirmation.cancel}/>;
}

function useChatDelete() {
  const [dialog, setDialog] = useState<Parameters<ChatCleanupConfirm>[0]['dialog']>();
  const [open, setOpen] = useState(false);
  const pending = useRef<(confirmed: boolean) => void>(undefined);
  useEffect(() => () => { pending.current?.(false); }, []);
  const answer = (confirmed: boolean) => {
    pending.current?.(confirmed);
    pending.current = undefined;
    setOpen(false);
  };
  return {
    open, dialog,
    ask: (request?: Parameters<ChatCleanupConfirm>[0]) => new Promise<boolean>(resolve => {
      pending.current?.(false);
      setDialog(request?.dialog);
      pending.current = resolve;
      setOpen(true);
    }),
    approve: () => answer(true),
    cancel: () => answer(false),
  };
}

