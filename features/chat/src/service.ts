import { Refusal, threadId, type ChatEvent, type ChatInput, type ChatMessage, type Conversation, type ProviderId, type ProviderStatus } from '@sanaa/contracts';
import type { ChatHistory, ChatProvider, ChatSelection, Turn } from './ports.js';
import { createRun } from './run.js';

export type Timing = { id: string; provider: ProviderId; stage: 'mcp-ready' | 'first-text'; ms: number };
type Run = ReturnType<typeof createRun>;
type Dependencies = {
  history: ChatHistory; provider: ChatProvider; selection?: ChatSelection; id(): string; token(): string; now(): number; report(error: unknown): string;
  timing?(input: Timing): void;
};

const HISTORY_ROWS = 24;
const HISTORY_CHARS = 12_000;
const LINE_CHARS = 1500;
const TOOL_INPUT_CHARS = 120;
const TOOL_RESULT_CHARS = 200;
const OMITTED = '…[earlier context omitted]';

export interface ChatService {
  start(input: ChatInput): Promise<{ id: string }>;
  read(conversationId?: string): Promise<ChatMessage[]>;
  list(): Promise<Conversation[]>;
  create(): Promise<Conversation>;
  rename(input: { id: string; title: string }): Promise<Conversation>;
  delete(id: string): Promise<void>;
  inventory(input: { refresh: boolean }): Promise<{ providers: ProviderStatus[]; selected: ProviderId }>;
  select(provider: ProviderId): Promise<{ selected: ProviderId }>;
  run(id: string): Run | undefined;
  authorized(token: string): Run | undefined;
  close(): Promise<void>;
}

export function createChat(deps: Dependencies): ChatService {
  const state: { latest?: Run; pending?: Promise<void>; selected?: ProviderId; closing?: boolean } = {};
  const ensureIdle = () => {
    if (state.pending || state.closing) throw new Refusal('busy', 'Finish the active reply before starting another.');
  };
  const restoreSelection = async () => {
    if (!deps.selection || state.selected !== undefined) return;
    const saved = await deps.selection.read().catch(() => undefined);
    // A select() that finished while the read was pending is newer than the stored value.
    state.selected ??= saved;
  };
  const { history } = deps;
  return {
    async start(input) {
      ensureIdle();
      const run = prepareRun(deps, input);
      state.latest = run;
      state.pending = execute({ deps, run, input }).finally(() => { state.pending = undefined; });
      return { id: run.id };
    },
    list: history.list,
    create() { ensureIdle(); return history.create(deps.id()); },
    async rename(input) {
      const row = await history.rename(input);
      if (!row) throw missing();
      return row;
    },
    async delete(id) { ensureIdle(); await history.delete(id); },
    read: id => readHistory(history, id, () => (state.pending ? state.latest : undefined)),
    async inventory(input) {
      const providers = await deps.provider.inventory(input);
      await restoreSelection();
      return { providers, selected: state.selected ?? preferred(providers) };
    },
    async select(provider) {
      // Remember the choice only once it is stored, so a failed save never shows a provider a restart would lose.
      await deps.selection?.save(provider);
      state.selected = provider;
      return { selected: provider };
    },
    run: id => state.latest?.id === id ? state.latest : undefined,
    authorized(token) {
      const run = state.latest;
      return state.pending && run && run.token === token && !run.signal.aborted ? run : undefined;
    },
    async close() { state.closing = true; if (state.pending) state.latest?.stop(); await state.pending; },
  };
}
function missing() { return new Refusal('not_found', 'This conversation is no longer available.'); }
function preferred(providers: ProviderStatus[]): ProviderId {
  return providers.find(provider => provider.installed && provider.auth === 'signed-in')?.id ?? 'local';
}
function prepareRun(deps: Dependencies, input: ChatInput) {
  const id = input.runId ?? deps.id();
  const assistant: ChatMessage = { id: input.assistantMessageId ?? deps.id(), createdAt: deps.now(),
    role: 'assistant', content: '', agentId: input.provider, runId: id, runStatus: 'running' };
  if (input.userMessageId === assistant.id) throw new Refusal('invalid_input', 'Chat message IDs must be distinct.');
  return createRun({ id, token: deps.token(), assistant, now: deps.now,
    timing: (stage, ms) => deps.timing?.({ id, provider: input.provider, stage, ms }) });
}
async function readHistory(history: ChatHistory, id = threadId, active: () => Run | undefined = () => undefined): Promise<ChatMessage[]> {
  if (id !== threadId && !await history.get(id)) throw missing();
  const messages = await history.messages(id);
  const current = active()?.id;
  return messages.map(row => row.runStatus === 'running' && row.runId !== current
    ? failedRow(row, 'Studio closed before this reply finished.') : row);
}

type Execution = { deps: Dependencies; run: Run; input: ChatInput };
async function execute(job: Execution) {
  const { deps, run, input } = job;
  const timer = setTimeout(run.expire, 5 * 60_000);
  const id = input.conversationId ?? threadId;
  let message: string | undefined;
  let saved = false;
  try {
    const { turn, title } = await savePrompt(job, id, () => { saved = true; });
    if (title) await deps.history.rename({ id, title }, 'generated');
    await converse(job, { ...turn, session: await deps.history.session(id, turn.provider) }, id);
    run.signal.throwIfAborted();
    if (!run.events.some(event => event.kind === 'text' && event.text.trim())) {
      throw new Refusal('unavailable', 'The assistant did not return a reply. Try again.');
    }
  } catch (error) {
    message = run.isStopped() ? undefined : publicError(deps, error, run.signal);
  } finally {
    clearTimeout(timer);
    run.revoke();
    if (saved) message = await saveTerminal(job, { id, failure: message });
    run.finish(message);
  }
}
async function savePrompt({ deps, run, input }: Execution, id: string, persisted: () => void): Promise<{ turn: Turn; title?: string }> {
  const { history } = deps;
  const conversation = await history.get(id) ?? (input.conversationId ? null : await history.create(id));
  if (!conversation) throw missing();
  const user: ChatMessage = { id: input.userMessageId ?? deps.id(), createdAt: deps.now(), role: 'user',
    content: input.message, agentId: input.provider };
  const recent = await history.recent(id, HISTORY_ROWS + 1);
  const saved = await history.save(id, user);
  await history.save(id, run.assistant);
  persisted();
  const turn: Turn = { id: run.id, provider: input.provider, message: saved.content, history: promptHistory(recent, user.id),
    token: run.token, reasoning: input.reasoning };
  return { turn, title: conversation.title ? undefined : saved.content.replace(/\s+/g, ' ').slice(0, 50) };
}
function promptHistory(messages: ChatMessage[], current: string) {
  const kept = messages.filter(row => row.id !== current && row.agentId !== 'local');
  const rows = kept.slice(-HISTORY_ROWS);
  const projected = rows.map(projectRow).filter(line => line.text);
  const budget = HISTORY_CHARS - OMITTED.length - 1;
  const fitted = fitLines(projected.map(line => line.text), budget);
  const clipped = kept.length > rows.length || projected.some(line => line.clipped) || fitted.clipped;
  return clipped ? OMITTED + '\n' + fitted.text : fitted.text;
}
function projectRow(row: ChatMessage) {
  const parts: string[] = [];
  let clipped = false;
  if (row.content.trim()) {
    const content = clip(row.content, LINE_CHARS);
    parts.push(content.text);
    clipped = content.clipped;
  }
  if (row.runStatus && row.runStatus !== 'succeeded') parts.push('[run ' + (row.runStatus === 'canceled' ? 'stopped' : row.runStatus) + ']');
  for (const event of row.events ?? []) {
    const line = projectEvent(event);
    if (line.text) parts.push(line.text);
    clipped ||= line.clipped;
  }
  return { text: parts.length ? row.role + ': ' + parts.join(' ') : '', clipped };
}
function projectEvent(event: ChatEvent) {
  if (event.kind === 'tool_use') {
    const input = clip(JSON.stringify(event.input), TOOL_INPUT_CHARS);
    return { text: 'tool_use ' + event.name + ' [' + event.id + '] ' + input.text, clipped: input.clipped };
  }
  if (event.kind === 'tool_result') {
    const content = clip(event.content, TOOL_RESULT_CHARS);
    return { text: 'tool_result [' + event.toolUseId + '] ' + (event.isError ? 'failed' : 'ok') + ' ' + content.text, clipped: content.clipped };
  }
  return { text: '', clipped: false };
}
function clip(text: string, limit: number) {
  return text.length > limit ? { text: text.slice(0, limit) + '…', clipped: true } : { text, clipped: false };
}
function fitLines(lines: string[], budget: number) {
  const kept: string[] = [];
  let size = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? '';
    const next = size + (kept.length ? 1 : 0) + line.length;
    if (next > budget) return kept.length ? { text: kept.reverse().join('\n'), clipped: true } : { text: line.slice(0, budget), clipped: true };
    kept.push(line);
    size = next;
  }
  return { text: kept.reverse().join('\n'), clipped: false };
}
async function converse({ deps, run }: Execution, turn: Turn, conversationId: string) {
  const request = (input: Turn) => deps.provider.run({ turn: input, signal: run.signal, emit: run.emit, spawned: run.spawned });
  const key = { conversationId, provider: turn.provider };
  const result = await request(turn).catch(async error => {
    // A failed resumed turn with any observed activity is never replayed.
    if (!turn.session || run.signal.aborted) throw error;
    await deps.history.setSession(key);
    if (run.events.length) throw error;
    return request({ ...turn, session: undefined });
  });
  if (result.session) await deps.history.setSession({ ...key, session: result.session });
}
function failedRow(row: ChatMessage, failure: string): ChatMessage {
  const text = (row.content.trim() ? '\n\n' : '') + failure;
  return { ...row, runStatus: 'failed', content: row.content + text, events: [...row.events ?? [], { kind: 'text', text }] };
}
async function saveTerminal({ deps, run }: Execution, { id, failure }: { id: string; failure?: string }) {
  const content = run.events.map(event => event.kind === 'text' ? event.text : '').join('');
  const row: ChatMessage = { ...run.assistant, content, events: run.events, runStatus: run.isStopped() ? 'canceled' : 'succeeded' };
  try {
    await deps.history.save(id, failure ? failedRow(row, failure) : row);
    return failure;
  } catch (error) {
    const errorId = deps.report(error);
    return 'Studio could not save this reply. Reference ' + errorId + '.';
  }
}
function publicError(deps: Dependencies, error: unknown, signal: AbortSignal) {
  const failure = signal.aborted ? signal.reason : error;
  if (failure instanceof Refusal) return failure.message;
  const errorId = deps.report(failure);
  return 'The assistant could not complete this reply. Try again. Reference ' + errorId + '.';
}
