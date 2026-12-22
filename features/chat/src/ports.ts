import type { ChatEvent, ChatInput, ChatMessage, Conversation, ProviderId, ProviderStatus } from '@sanaa/contracts';

export type Turn = {
  id: string; provider: ProviderId; message: string; history: string; token: string; session?: string; reasoning?: ChatInput['reasoning'];
  /** Where the owner was when they sent the message. */
  page?: ChatInput['page'];
  conversationId?: string;
  /** Use the owner's personal CLI setup for this turn. The host fills it from its settings. */
  personal?: boolean;
};
export interface ChatProvider {
  /** Where a saved CLI session may be resumed. A provider that keeps no sessions leaves this out. */
  sessionScope?(provider: ProviderId, workspace: string): string;
  inventory(required: { refresh: boolean }): Promise<ProviderStatus[]>;
  run(required: { turn: Turn; signal: AbortSignal; emit(event: ChatEvent): void; spawned?(): void }): Promise<{ session?: string }>;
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
  session(conversationId: string, provider: ProviderId): Promise<string | undefined>;
  setSession(required: { conversationId: string; provider: ProviderId; session?: string }): Promise<void>;
}
