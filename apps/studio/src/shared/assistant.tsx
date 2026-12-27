import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

export function Assistant(props: AssistantProps) {
  const { session, visible, close, useTHook = useT, useConversationsHook = useConversations, useComposerVoiceInputHook = useComposerVoiceInput } = props;
  const t = useTHook();
  const display = useChatDisplay(t);
  const { api, invoke } = session;
  const voice = useComposerVoiceInputHook<ChatPaneComposerHandle>();
  const chats = useConversationsHook({ api, enabled: visible });
  const [queueMemory] = useState(createChatQueueMemory);
  const replying = useReplyingChats();
  const replies = useLiveReplies(voice.composerHandle);
  const behavior = useAgentBehavior({ session, visible, activeRun: replies.activeRun, composer: replies.composer, t });
  const registry = useMemo(() => {
    const registry = createToolRendererRegistry();
    registry.register({ name: 'studio_approval', renderer: props => <ApprovalCard {...props} invoke={invoke}/> });
    return registry;
  }, [invoke]);
  const activeId = chats.active?.id;
  const header = <div className="studio-chat-top">
    <AssistantHeader sections={display.sections} model={chats} busy={chats.loading} behavior={behavior} close={close}/>
    <OtherReplies chats={chats} ids={[...replying.chats.keys()].filter(id => id !== activeId)} t={t}/>
  </div>;
  // A chat with a running reply keeps its pane while another is shown, so its stream, Stop button and cards stay live.
  const open = new Map(replying.chats);
  if (chats.active && !open.has(chats.active.id)) open.set(chats.active.id, chats.active);
  return <ChatSurfacesProvider surfaces={chatSurfaces}>
    {[...open.values()].sort((a, b) => a.id.localeCompare(b.id)).map(chat => <ChatSession key={chat.id} chat={chat} shown={chat.id === activeId}
      host={{ props, t, display, chats, voice, queueMemory, registry, header, report: replying.report, follow: replies.follow }}/>)}
    {chats.active ? null : <div className="jini-chat-pane studio-chat-loading">{header}
      <ChatLoading useTHook={useTHook} chats={chats} visible={visible}/>
    </div>}
  </ChatSurfacesProvider>;
}

type LoadedChat = NonNullable<ReturnType<typeof useConversations>['active']>;
type ChatTransport = ReturnType<typeof makeChatTransport>;
type Host = {
  props: AssistantProps; t: ReturnType<typeof useT>; display: ReturnType<typeof useChatDisplay>; chats: ReturnType<typeof useConversations>;
  voice: ReturnType<typeof useComposerVoiceInput<ChatPaneComposerHandle>>; queueMemory: ReturnType<typeof createChatQueueMemory>;
  registry: ReturnType<typeof createToolRendererRegistry>; header: ReactNode;
  report(chat: LoadedChat, replying: boolean): void; follow(transport: ChatTransport): () => void;
};

/** One conversation's pane, with its own transport, choices and reply state. */
function ChatSession({ chat: latest, shown, host }: { chat: LoadedChat; shown: boolean; host: Host }) {
  const { props: { session, inventory, visible, controlHooks, Voice = AssistantVoice }, t, display, chats, voice, header, report, follow } = host;
  const { api, refresh } = session;
  // The transcript the pane opened with. It holds its own messages from then on.
  const [chat] = useState(latest);
  const reply = useReplyState(chat);
  const fork = useChatFork({ api, chats: { ...chats, active: chat }, onMessagesChange: reply.onMessagesChange });
  const [activity, setActivity] = useState<ChatPaneActivity>('ready');
  const mic = shown && visible ? <Voice api={api} onTranscript={voice.insertTranscript}/> : null;
  const controls = useChatControls({ session, inventory, conversationId: chat.id, enabled: visible, t, mic }, controlHooks);
  const live = useRef({ inventory, controls, chats, t });
  live.current = { inventory, controls, chats, t };
  const transport = useMemo(() => makeChatTransport({
    api, t: (key, vars) => live.current.t(key, vars),
    blocked: () => sendBlocker(live.current),
    // The reply may have changed this chat's model or folder, so they are read again.
    refresh: () => { refresh(); void live.current.chats.refreshList(); void live.current.controls.reload(); },
  }), [api, refresh]);
  useEffect(() => follow(transport), [follow, transport]);
  const running = activity === 'queued' || activity === 'streaming';
  useEffect(() => { report(chat, running); }, [report, chat, running]);
  const busy = chatBusy(chats.loading, activity);
  const footer = chatFooter({ chats, busy, t, capped: reply.state === 'capped', splitError: fork.error, switchFailed: controls.failed });
  return <JiniChatProvider transport={transport} toolRendererRegistry={host.registry} i18n={{ t, locale: 'en' }}>
    <ChatPane header={shown ? header : null} transport={transport} conversationId={chat.id}
      composerHandle={shown ? voice.composerHandle : undefined} queueMemory={host.queueMemory} {...controls.pane}
      className={[controls.pane.className, !shown && 'studio-chat-elsewhere'].filter(Boolean).join(' ')}
      title={t('Assistant')} placeholder={t('Ask Studio to help…')} initialMessages={chat.messages}
      onActivityChange={setActivity} onMessagesChange={fork.onMessagesChange} onForkFromMessage={fork.onForkFromMessage} daemonOnline {...display.props}
      toolCallDisplay={reply.state === 'approval' ? 'show' : display.props.toolCallDisplay} disabled={chats.loading}
      footer={footer} renderMessageActions={message => <>{turnModel(message)}{controls.actions(message)}</>}
      emptyState={<div className="jini-assistant-empty-state"><EmptyState icon="sparkling-2-line" title="What are we making?" detail="Ask about your workspace, or start something new."/></div>}/>
  </JiniChatProvider>;
}

/** The chats with a reply running or queued, as they were when their panes opened. */
function useReplyingChats() {
  const [chats, setChats] = useState<ReadonlyMap<string, LoadedChat>>(new Map());
  const report = useCallback((chat: LoadedChat, replying: boolean) => setChats(previous => {
    if (previous.has(chat.id) === replying) return previous;
    const next = new Map(previous);
    if (replying) next.set(chat.id, chat);
    else next.delete(chat.id);
    return next;
  }), []);
  return { chats, report };
}

/** Every pane's transport, so that leaving the chat can stop every reply, not only the one on screen. */
function useLiveReplies(shown: ReturnType<typeof useComposerVoiceInput<ChatPaneComposerHandle>>['composerHandle']) {
  const [transports] = useState(() => new Set<ChatTransport>());
  return useMemo(() => ({
    follow(transport: ChatTransport) {
      transports.add(transport);
      return () => { transports.delete(transport); };
    },
    activeRun: () => [...transports].flatMap(transport => transport.activeRuns()).at(-1),
    composer: { current: { stopRun: () => {
      shown.current?.stopRun();
      for (const transport of transports) {
        for (const id of transport.activeRuns()) void transport.stopRun(id).catch(() => undefined);
      }
    } } },
  }), [shown, transports]);
}

/** Which other chats are replying, each a way back to it. */
function OtherReplies({ chats, ids, t }: { chats: ReturnType<typeof useConversations>; ids: string[]; t: ReturnType<typeof useT> }) {
  if (!ids.length) return null;
  return <div role="status" className="studio-chat-notice">{t('Also replying:')} {ids.map(id => <button key={id} type="button"
    disabled={chats.loading} onClick={() => chats.select(id)}>{chats.rows.find(row => row.id === id)?.title ?? t('New chat')}</button>)}</div>;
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
