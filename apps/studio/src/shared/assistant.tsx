import { useMemo, useRef, useState } from 'react';
import { ChatSurfacesProvider, createToolRendererRegistry, JiniChatProvider } from '@jini-ai/chat/react';
import { ChatPane, type ChatPaneActivity, type ChatPaneComposerHandle, type ChatPaneRunContextInput } from '@jini-ai/chat/react/chat-pane';
import { useT } from '@jini-ai/ui';
import { modelEvent } from '@sanaa/contracts';
import { useComposerVoiceInput } from '@jini-ai/voice/react';
import { ApprovalCard } from './chat-approval.js';
import { AssistantVoice } from './assistant-voice.js';
import { AssistantHeader } from './assistant-header.js';
import { useConversations } from './chat-conversations.js';
import { useChatFork } from './chat-fork.js';
import { useChatDisplay } from './chat-display.js';
import { useReplyState } from './chat-reply.js';
import { chatSurfaces } from './chat-surfaces.js';
import { makeChatTransport } from './chat-transport.js';
import { readPageSnapshot } from './page-snapshot.js';
import { providerAgents, switchFailure, type useChatInventory } from './chat-providers.js';
import { EmptyState, PageHeader } from './page-chrome.js';
import type { Session } from './hooks.js';

type AssistantProps = {
  useTHook?: typeof useT; useConversationsHook?: typeof useConversations; useComposerVoiceInputHook?: typeof useComposerVoiceInput;
  session: Session; inventory: ReturnType<typeof useChatInventory>; visible: boolean; expanded: boolean; expand(): void; close(): void;
};

export function Assistant({ session, inventory, visible, expanded, expand, close,
  useTHook = useT, useConversationsHook = useConversations, useComposerVoiceInputHook = useComposerVoiceInput }: AssistantProps) {
  const t = useTHook();
  const display = useChatDisplay(t);
  const { api, invoke, refresh } = session;
  const voice = useComposerVoiceInputHook<ChatPaneComposerHandle>();
  const chats = useConversationsHook({ api, enabled: visible });
  const reply = useReplyState(chats.active);
  const fork = useChatFork({ api, chats, onMessagesChange: reply.onMessagesChange });
  const [activity, setActivity] = useState<ChatPaneActivity>('ready');
  const latest = useRef({ chats, inventory, t });
  latest.current = { chats, inventory, t };
  const agents = useMemo(() => providerAgents({ providers: inventory.providers, t }), [inventory.providers, t]);
  const transport = useMemo(() => makeChatTransport({
    api, t: (key, vars) => latest.current.t(key, vars),
    blocked: () => latest.current.inventory.checking ? latest.current.t('Checking installed CLIs…') : undefined,
    refresh: () => { refresh(); void latest.current.chats.refreshList(); },
  }), [api, refresh]);
  const registry = useMemo(() => {
    const registry = createToolRendererRegistry();
    registry.register({ name: 'studio_approval', renderer: props => <ApprovalCard {...props} invoke={invoke}/> });
    return registry;
  }, [invoke]);
  const busy = chatBusy(chats.loading, activity);
  const footer = chatFooter({ chats, busy, t, capped: reply.state === 'capped', splitFailure: fork.error?.message ?? switchFailure(inventory.failed) });
  const header = <div className="studio-chat-top">
    {expanded && <PageHeader eyebrow="Assistant" title="Chat" subtitle="Work through ideas or use Studio tools in a conversation."/>}
    <AssistantHeader sections={display.sections} model={chats} busy={busy} expanded={expanded} expand={expand} close={close}/>
  </div>;
  return <ChatSurfacesProvider surfaces={chatSurfaces}>
    <JiniChatProvider transport={transport} toolRendererRegistry={registry} i18n={{ t, locale: 'en' }}>
      {chats.active ? <ChatPane key={chats.active.id} header={header} transport={transport} conversationId={chats.active.id}
        composerHandle={voice.composerHandle} leadingAccessory={visible ? <AssistantVoice api={api} onTranscript={voice.insertTranscript}/> : null}
        title={t('Assistant')} placeholder={t('Ask Studio to help…')} initialMessages={chats.active.messages}
        agents={agents} selection={inventory.selection} onSelectionChange={inventory.select} runContext={runContext}
        onActivityChange={setActivity} onMessagesChange={fork.onMessagesChange} onForkFromMessage={fork.onForkFromMessage} daemonOnline {...display.props}
        toolCallDisplay={reply.state === 'approval' ? 'show' : display.props.toolCallDisplay} disabled={chats.loading}
        workingDirectoryControlPlacement="none" footer={footer} renderMessageActions={turnModel}
        emptyState={<div className="jini-assistant-empty-state"><EmptyState icon="sparkling-2-line" title="What are we making?" detail="Ask about your workspace, or start something new."/></div>}/>
        : <div className="jini-chat-pane studio-chat-loading">{header}
          <ChatLoading useTHook={useTHook} chats={chats} visible={visible}/>
        </div>}
    </JiniChatProvider>
  </ChatSurfacesProvider>;
}

function chatBusy(loading: boolean, activity: ChatPaneActivity) {
  return loading || activity === 'queued' || activity === 'streaming';
}

function ChatLoading({ chats, visible, useTHook = useT }: { useTHook?: typeof useT; chats: ReturnType<typeof useConversations>; visible: boolean }) {
  const t = useTHook();
  if (chats.failure) return <div className="studio-chat-notice"><p role="alert">{t(chats.failure)}</p>
    <button type="button" onClick={chats.reload}>{t('Try again')}</button></div>;
  return visible ? <p role="status" className="studio-chat-notice">{t('Loading Studio chat…')}</p> : null;
}
/** The model the CLI reported for this turn, shown beside the reply's actions. */
function turnModel({ events }: { events?: readonly unknown[] }) {
  const model = events?.map(event => modelEvent.safeParse(event).data?.data.model).findLast(Boolean);
  return model ? <span className="studio-turn-model">{model}</span> : null;
}
function runContext({ selection }: ChatPaneRunContextInput) { return { reasoning: selection.reasoning, page: readPageSnapshot() }; }

function chatFooter({ chats, busy, t, capped, splitFailure }: {
  chats: ReturnType<typeof useConversations>; busy: boolean; t: ReturnType<typeof useT>; capped: boolean; splitFailure?: string;
}) {
  const failure = chats.failure || splitFailure;
  if (failure) return <p className="studio-chat-notice" role="alert">{t(failure)}</p>;
  if (!capped) return undefined;
  return <div role="status" className="studio-chat-notice">
    {t('This reply reached its step limit.')} <button type="button" onClick={chats.newChat} disabled={busy}>{t('Continue in new chat')}</button>
  </div>;
}
