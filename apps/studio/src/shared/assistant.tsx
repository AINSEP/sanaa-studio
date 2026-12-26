import { useMemo, useRef, useState } from 'react';
import { ChatSurfacesProvider, createChatQueueMemory, createToolRendererRegistry, JiniChatProvider } from '@jini-ai/chat/react';
import { ChatPane, type ChatPaneActivity, type ChatPaneComposerHandle } from '@jini-ai/chat/react/chat-pane';
import { useT } from '@jini-ai/ui';
import { modelEvent } from '@sanaa/contracts';
import { useComposerVoiceInput } from '@jini-ai/voice/react';
import { ApprovalCard } from './chat-approval.js';
import { AssistantVoice } from './assistant-voice.js';
import { AssistantHeader } from './assistant-header.js';
import { useAgentBehavior } from './assistant-behavior.js';
import { useConversations } from './chat-conversations.js';
import { useChatFork } from './chat-fork.js';
import { useChatDisplay } from './chat-display.js';
import { useReplyState } from './chat-reply.js';
import { chatSurfaces } from './chat-surfaces.js';
import { makeChatTransport } from './chat-transport.js';
import { useChatControls, type ChatControlHooks } from './chat-controls.js';
import { switchFailure, type useChatInventory } from './chat-providers.js';
import { EmptyState } from './page-chrome.js';
import type { Session } from './hooks.js';

type AssistantProps = {
  useTHook?: typeof useT; useConversationsHook?: typeof useConversations; useComposerVoiceInputHook?: typeof useComposerVoiceInput;
  controlHooks?: ChatControlHooks; Voice?: typeof AssistantVoice;
  session: Session; inventory: ReturnType<typeof useChatInventory>; visible: boolean; close(): void;
};

export function Assistant({ session, inventory, visible, close,
  useTHook = useT, useConversationsHook = useConversations, useComposerVoiceInputHook = useComposerVoiceInput,
  controlHooks, Voice = AssistantVoice }: AssistantProps) {
  const t = useTHook();
  const display = useChatDisplay(t);
  const { api, invoke, refresh } = session;
  const voice = useComposerVoiceInputHook<ChatPaneComposerHandle>();
  const chats = useConversationsHook({ api, enabled: visible });
  const [queueMemory] = useState(createChatQueueMemory);
  const reply = useReplyState(chats.active);
  const fork = useChatFork({ api, chats, onMessagesChange: reply.onMessagesChange });
  const [activity, setActivity] = useState<ChatPaneActivity>('ready');
  const mic = visible ? <Voice api={api} onTranscript={voice.insertTranscript}/> : null;
  const controls = useChatControls({ session, inventory, conversationId: chats.active?.id, enabled: visible, t, mic }, controlHooks);
  const latest = useRef({ chats, inventory, controls, t });
  latest.current = { chats, inventory, controls, t };
  const transport = useMemo(() => makeChatTransport({
    api, t: (key, vars) => latest.current.t(key, vars),
    blocked: () => sendBlocker(latest.current),
    // The reply may have changed this chat's model or folder, so they are read again.
    refresh: () => { refresh(); void latest.current.chats.refreshList(); void latest.current.controls.reload(); },
  }), [api, refresh]);
  const behavior = useAgentBehavior({ session, visible, activeRun: transport.activeRun, composer: voice.composerHandle, t });
  const registry = useMemo(() => {
    const registry = createToolRendererRegistry();
    registry.register({ name: 'studio_approval', renderer: props => <ApprovalCard {...props} invoke={invoke}/> });
    return registry;
  }, [invoke]);
  const busy = chatBusy(chats.loading, activity);
  const footer = chatFooter({ chats, busy, t, capped: reply.state === 'capped', splitError: fork.error, switchFailed: controls.failed });
  const header = <div className="studio-chat-top">
    <AssistantHeader sections={display.sections} model={chats} busy={busy} behavior={behavior} close={close}/>
  </div>;
  return <ChatSurfacesProvider surfaces={chatSurfaces}>
    <JiniChatProvider transport={transport} toolRendererRegistry={registry} i18n={{ t, locale: 'en' }}>
      {chats.active ? <ChatPane key={chats.active.id} header={header} transport={transport} conversationId={chats.active.id}
        composerHandle={voice.composerHandle} queueMemory={queueMemory} {...controls.pane}
        title={t('Assistant')} placeholder={t('Ask Studio to help…')} initialMessages={chats.active.messages}
        onActivityChange={setActivity} onMessagesChange={fork.onMessagesChange} onForkFromMessage={fork.onForkFromMessage} daemonOnline {...display.props}
        toolCallDisplay={reply.state === 'approval' ? 'show' : display.props.toolCallDisplay} disabled={chats.loading}
        footer={footer} renderMessageActions={message => <>{turnModel(message)}{controls.actions(message)}</>}
        emptyState={<div className="jini-assistant-empty-state"><EmptyState icon="sparkling-2-line" title="What are we making?" detail="Ask about your workspace, or start something new."/></div>}/>
        : <div className="jini-chat-pane studio-chat-loading">{header}
          <ChatLoading useTHook={useTHook} chats={chats} visible={visible}/>
        </div>}
    </JiniChatProvider>
  </ChatSurfacesProvider>;
}

/** A send waits for the sign-in check and for the chat's saved choices. */
function sendBlocker({ inventory, controls, t }: { inventory: AssistantProps['inventory']; controls: { loaded: boolean }; t: ReturnType<typeof useT> }) {
  return inventory.checking || !controls.loaded ? t('Checking installed CLIs…') : undefined;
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

function chatFooter({ chats, busy, t, capped, splitError, switchFailed }: {
  chats: ReturnType<typeof useConversations>; busy: boolean; t: ReturnType<typeof useT>; capped: boolean;
  splitError?: Error | null; switchFailed: Parameters<typeof switchFailure>[0];
}) {
  const failure = chats.failure || (splitError?.message ?? switchFailure(switchFailed));
  if (failure) return <p className="studio-chat-notice" role="alert">{t(failure)}</p>;
  if (!capped) return undefined;
  return <div role="status" className="studio-chat-notice">
    {t('This reply reached its step limit.')} <button type="button" onClick={chats.newChat} disabled={busy}>{t('Continue in new chat')}</button>
  </div>;
}
