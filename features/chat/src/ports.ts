import type { ChatEvent, ChatInput, ChatMessage, Conversation, ProviderId, ProviderStatus } from '@sanaa/contracts';

export type Turn = {
  id: string; provider: ProviderId; message: string; history: string; token: string; session?: string; reasoning?: ChatInput['reasoning'];
};
export interface ChatProvider {
  inventory(required: { refresh: boolean }): Promise<ProviderStatus[]>;
  run(required: { turn: Turn; signal: AbortSignal; emit(event: ChatEvent): void; spawned?(): void }): Promise<{ session?: string }>;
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
