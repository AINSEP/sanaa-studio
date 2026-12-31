import type { ChatAgent, ChatAttachmentRef, ChatEvent, ChatInput, ChatMessage, ChatSettings, ClaimedAttachment, CliCapabilities, ConfirmCliAction, Conversation, ProviderId, ProviderStatus } from '@sanaa/contracts';

/** One ordered reply stream, with its unresolved text flushed before the terminal record. */
export type ReplyRedactor = { push(delta: string): string; flush(): string };

export type Turn = {
  incidentId?: string;
  priorUsage?: Extract<ChatEvent, { kind: 'usage' }>[];
  id: string; provider: ProviderId; message: string; history: string; token: string; session?: string; reasoning?: ChatInput['reasoning'];
  /** Where the owner was when they sent the message. */
  page?: ChatInput['page'];
  conversationId?: string;
  /** Use the owner's personal CLI setup for this turn. The host fills it from its settings. */
  personal?: boolean;
  /** Full native CLI access with these abilities; absent keeps the CLI to Studio's MCP tools. The host fills it. */
  fullAccess?: CliCapabilities;
  /** The host's Always on preference for this turn. */
  alwaysOn?: boolean;
  /** The owner's pick; absent launches Studio's own default. */
  model?: string;
  workingDirectory?: string;
  attachments?: ClaimedAttachment[];
};
export interface ChatProvider {
  /** Where a saved CLI session may be resumed. A provider that keeps no sessions leaves this out. */
  sessionScope?(provider: ProviderId, workspace: string, pick?: Omit<SessionKey, 'provider'>): string;
  /** `first` is checked before the other CLIs. With `early` the answer comes once it is known, the rest still `checking`. */
  inventory(required: { refresh: boolean; first?: ProviderId; early?: boolean }): Promise<ProviderStatus[]>;
  /** Runtimes with their models. A provider without it offers no model choice. */
  agents?(required: { refresh: boolean; personal?: boolean; first?: ProviderId }): Promise<ChatAgent[]>;
  /** `confirm` asks the owner on a chat card; the host supplies it. */
  run(required: { turn: Turn; signal: AbortSignal; emit(event: ChatEvent): void; spawned?(): void; confirm?: ConfirmCliAction }): Promise<{ session?: string }>;
}
/** The owner's persisted runtime choice, so a restart and a fresh browser restore the same provider. */
export interface ChatSelection {
  read(): Promise<ProviderId | undefined>;
  save(provider: ProviderId): Promise<void>;
}
export interface ChatHistory {
  list(): Promise<Conversation[]>;
  get(id: string): Promise<Conversation | null>;
  create(id: string): Promise<Conversation>;
  rename(input: { id: string; title: string }, source?: 'generated' | 'manual'): Promise<Conversation | null>;
  delete(id: string): Promise<void>;
  messages(id: string): Promise<ChatMessage[]>;
  recent(id: string, limit: number): Promise<ChatMessage[]>;
  save(conversationId: string, message: ChatMessage): Promise<ChatMessage>;
  session(conversationId: string, key: SessionKey): Promise<string | undefined>;
  setSession(required: SessionKey & { conversationId: string; session?: string }): Promise<void>;
  /** Forget the conversation's sessions under every other key: they miss the messages of the turn about to run. */
  keepSession(required: SessionKey & { conversationId: string }): Promise<void>;
}
/** What a CLI session was started with. Only a session with the same key may be resumed. */
export type SessionKey = { provider: ProviderId; model?: string; folder?: string };
export interface ChatSettingsStore {
  get(conversationId: string): Promise<ChatSettings | undefined>;
  /** `undefined` removes the conversation's row. */
  put(conversationId: string, settings: ChatSettings | undefined): Promise<void>;
  /** The owner's latest choice, which a new chat starts with. */
  last(): Promise<ChatSettings | undefined>;
  setLast(settings: ChatSettings): Promise<void>;
  /** Folders conversations use, the latest first. */
  folders(): Promise<string[]>;
}
export interface ChatAttachments {
  /** Takes the uploads for one run, in order. Each file stays readable until `release`. */
  claim(required: { attachments: ChatAttachmentRef[]; runId: string }): Promise<ClaimedAttachment[]>;
  release(runId: string): Promise<void>;
}
