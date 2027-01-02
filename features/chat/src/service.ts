import { chatRunCeilingMs, chatRunMs, chosenProvider, CliFailure, Refusal, SessionLost, threadId, type ChatAgent, type ChatInput, type ChatMessage, type ClaimedAttachment, type Conversation, type ProviderId, type ProviderStatus } from '@sanaa/contracts';
import type { ReplyRedactor, ChatAttachments, ChatHistory, ChatProvider, ChatSelection, ChatSettingsStore, Turn } from './ports.js';
import { HISTORY_ROWS, promptHistory } from './prompt-history.js';
import { createRun, type RunFailure } from './run.js';
import { createChatSettings } from './settings/service.js';

type Timing = { id: string; provider: ProviderId; stage: 'mcp-ready' | 'first-text'; ms: number };
type Run = ReturnType<typeof createRun>;
type Dependencies = {
  history: ChatHistory; provider: ChatProvider; selection?: ChatSelection; id(): string; token(): string; now(): number; newIncidentId?(): string; report(error: unknown, errorId?: string): string;
  deadline?(expire: () => void, ms: number): () => void;
  timing?(input: Timing): void;
  redactReply(token: string): ReplyRedactor;
  settings?: ChatSettingsStore; attachments?: ChatAttachments;
};

export interface ChatService {
  start(input: ChatInput, signal?: AbortSignal): Promise<{ id: string }>;
  read(conversationId?: string): Promise<ChatMessage[]>;
  list(): Promise<Conversation[]>;
  create(): Promise<Conversation>;
  seed(input: { conversationId: string; content: string; sourceConversationId?: string }): Promise<void>;
  rename(input: { id: string; title: string }): Promise<Conversation>;
  delete(id: string): Promise<void>;
  inventory(input: { refresh: boolean; early?: boolean }): Promise<{ providers: ProviderStatus[]; selected: ProviderId }>;
  select(provider: ProviderId): Promise<{ selected: ProviderId }>;
  settings: Pick<ReturnType<typeof createChatSettings>, 'get' | 'set'>;
  agents(input: { refresh: boolean }): Promise<ChatAgent[] | undefined>;
  recentFolders(): Promise<string[]>;
  /** A file claimed by the reply now running. Refused for any other. */
  attachment(id: string): ClaimedAttachment;
  run(id: string): Run | undefined;
  authorized(token: string): Run | undefined;
  close(): Promise<void>;
}

export function createChat(deps: Dependencies): ChatService {
  const claimed = new Map<string, ClaimedAttachment[]>();
  const closing = createClosing();
  const replies = createReplies(closing.started);
  const runtime = createRuntimeChoice(deps, closing);
  const settings = createChatSettings({ history: deps.history, store: deps.settings, select: runtime.select,
    selected: async () => chosenProvider.safeParse(await runtime.selected()).data });
  return {
    async start(input, signal) {
      signal?.throwIfAborted();
      const conversationId = input.conversationId ?? threadId;
      replies.ensureIdle(conversationId);
      const run = prepareRun(deps, input);
      replies.begin(conversationId, run, async () => {
        signal?.addEventListener('abort', run.stop, { once: true });
        try { await execute({ deps, run, input, settings, claimed }); }
        finally { signal?.removeEventListener('abort', run.stop); }
      });
      return { id: run.id };
    },
    ...conversations(deps, { settings, replies }),
    inventory: runtime.inventory, select: runtime.select, agents: runtime.agents, settings,
    recentFolders: async () => await deps.settings?.folders() ?? [],
    attachment: id => claimedFile(claimed, id, replies.busy()),
    run: replies.run,
    authorized: replies.authorized,
    async close() { closing.start(); await replies.stopAll(); },
  };
}
const gone = 'This attachment is no longer available. Attach it again.';
const notAttached = 'The message being answered has no attached file with this id. If it is the uploadId of a staged upload, '
  + 'do not ask for the file again: pass it, without an attachment: prefix, to asset.import (media and documents) or '
  + 'fonts.install (fonts). A file attached to an earlier message is no longer available and must be attached again.';
/** A run's files are claimed from its start until its reply ends. */
function claimedFile(claimed: Map<string, ClaimedAttachment[]>, id: string, replying: boolean) {
  const file = [...claimed.values()].flat().find(entry => entry.id === id);
  // With no reply running there is nothing to tell an ended attachment from an id that never was one.
  if (!file) throw new Refusal('not_found', replying ? notAttached : gone);
  return file;
}
/** `previous` stays readable: a caller attaches after start() returns, and a fast reply and the next send may both fit in that gap. */
type Reply = { latest: Run; previous?: Run; pending?: Promise<void> };
type Replies = ReturnType<typeof createReplies>;
/** Each conversation answers on its own, one reply at a time, with no limit on how many conversations answer at once. */
function createReplies(closed: () => boolean) {
  const replies = new Map<string, Reply>();
  const live = () => [...replies.values()].filter(reply => reply.pending);
  const run = (id: string) => [...replies.values()].flatMap(reply => [reply.latest, reply.previous]).find(found => found?.id === id);
  return {
    run,
    ensureOpen() { if (closed()) throw new Refusal('busy', 'Studio is closing.'); },
    ensureIdle(conversationId: string) {
      this.ensureOpen();
      if (replies.get(conversationId)?.pending) throw new Refusal('busy', 'Finish the active reply before starting another.');
    },
    begin(conversationId: string, next: Run, work: () => Promise<void>) {
      if (run(next.id)) throw new Refusal('invalid_input', 'Chat run IDs must be distinct.');
      const reply: Reply = { latest: next, previous: replies.get(conversationId)?.latest };
      replies.set(conversationId, reply);
      reply.pending = work().finally(() => { reply.pending = undefined; });
    },
    busy: () => live().length > 0,
    active: (conversationId: string) => replies.get(conversationId)?.pending ? replies.get(conversationId)?.latest : undefined,
    authorized: (token: string) => live().map(reply => reply.latest).find(found => found.token === token && !found.signal.aborted),
    forget(conversationId: string) { replies.delete(conversationId); },
    async stopAll() {
      const running = live();
      for (const reply of running) reply.latest.stop();
      await Promise.all(running.map(reply => reply.pending));
    },
  };
}
/** Which CLIs there are, their models and the owner's selected provider. */
function createRuntimeChoice(deps: Dependencies, closing: ReturnType<typeof createClosing>) {
  let chosen: ProviderId | undefined;
  const selected = async () => {
    if (!deps.selection || chosen !== undefined) return chosen;
    const saved = await deps.selection.read().catch(() => undefined);
    // A select() that finished while the read was pending is newer than the stored value.
    chosen ??= saved;
    return chosen;
  };
  /** Calls the provider at once when there is no saved selection to read first, so its check starts as it is asked for. */
  const withSelected = async <T>(work: (first?: ProviderId) => Promise<T>) => {
    if (!deps.selection || chosen !== undefined) return work(chosen);
    const first = await selected();
    // Studio may have closed while the selection was read; no check starts then.
    if (closing.started()) throw new Refusal('unavailable', 'Studio is closing.');
    return work(first);
  };
  return {
    selected,
    async inventory(input: { refresh: boolean; early?: boolean }) {
      const providers = await closing.during(() => withSelected(first => deps.provider.inventory({ ...input, first })));
      return { providers, selected: await selected() ?? preferred(providers) };
    },
    async select(provider: ProviderId) {
      // Remember the choice only once it is stored, so a failed save never shows a provider a restart would lose.
      await deps.selection?.save(provider);
      chosen = provider;
      return { selected: provider };
    },
    agents: (input: { refresh: boolean }) => closing.during(() => withSelected(async first => deps.provider.agents?.({ ...input, first }))),
  };
}
function conversations(deps: Dependencies, { settings, replies }: {
  settings: ReturnType<typeof createChatSettings>; replies: Replies;
}): Pick<ChatService, 'list' | 'read' | 'create' | 'seed' | 'rename' | 'delete'> {
  const { history } = deps;
  return {
    list: history.list,
    read: (id = threadId) => readHistory(history, id, () => replies.active(id)),
    async create() {
      replies.ensureOpen();
      const row = await history.create(deps.id());
      await settings.start(row.id);
      return row;
    },
    async seed(input) {
      replies.ensureIdle(input.conversationId);
      await seedConversation(deps, input);
      if (input.sourceConversationId) await settings.inherit(input.conversationId, input.sourceConversationId);
    },
    async rename(input) {
      const row = await history.rename(input);
      if (!row) throw missing();
      return row;
    },
    async delete(id) { replies.ensureIdle(id); await history.delete(id); await settings.forget(id); replies.forget(id); },
  };
}
/** A provider check can outlast the time the desktop app allows for a whole shutdown, so closing ends the wait for it. */
function createClosing() {
  const stop = new AbortController();
  const refusal = () => new Refusal('unavailable', 'Studio is closing.');
  return {
    started: () => stop.signal.aborted,
    start: () => { stop.abort(); },
    async during<T>(work: () => Promise<T>): Promise<T> {
      if (stop.signal.aborted) throw refusal();
      let leave = () => {};
      const closed = new Promise<never>((_resolve, reject) => { leave = () => { reject(refusal()); }; });
      stop.signal.addEventListener('abort', leave, { once: true });
      try { return await Promise.race([work(), closed]); }
      finally { stop.signal.removeEventListener('abort', leave); }
    },
  };
}
/** The first row of a chat split from another. Only an empty conversation takes one, so no transcript is rewritten. */
async function seedConversation({ history, now }: Dependencies, { conversationId, content }: { conversationId: string; content: string }) {
  const conversation = await history.get(conversationId);
  if (!conversation) throw missing();
  if (conversation.messageCount) throw new Refusal('invalid_input', 'Only an empty conversation can be started from another one.');
  await history.save(conversationId, { id: 'fork-' + conversationId, role: 'assistant', createdAt: now(), content });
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
  const token = deps.token();
  return createRun({ id, token, assistant, tab: input.tab, now: deps.now, redactor: deps.redactReply(token),
    timing: (stage, ms) => deps.timing?.({ id, provider: input.provider, stage, ms }) });
}
async function readHistory(history: ChatHistory, id: string, active: () => Run | undefined): Promise<ChatMessage[]> {
  if (id !== threadId && !await history.get(id)) throw missing();
  const messages = await history.messages(id);
  const current = active()?.id;
  return messages.map(row => row.runStatus === 'running' && row.runId !== current
    ? failedRow(row, 'Studio closed before this reply finished.') : row);
}

type Execution = {
  deps: Dependencies; run: Run; input: ChatInput; settings: ReturnType<typeof createChatSettings>; claimed: Map<string, ClaimedAttachment[]>;
};
function scheduleDeadline(expire: () => void, ms: number) {
  const timer = setTimeout(expire, ms);
  return () => clearTimeout(timer);
}

function watchActivity(run: Run, schedule = scheduleDeadline) {
  const ceiling = setTimeout(() => run.expire('ceiling'), chatRunCeilingMs);
  let cancel = schedule(check, chatRunMs);
  function check() {
    if (run.pendingJobs.running > 0) renew();
    else run.expire();
  }
  function renew() {
    cancel();
    if (!run.signal.aborted) cancel = schedule(check, chatRunMs);
  }
  run.pendingJobs.activity = renew;
  return () => {
    run.pendingJobs.activity = () => {};
    clearTimeout(ceiling);
    cancel();
  };
}

async function execute(job: Execution) {
  const { deps, run, input } = job;
  const cancelDeadline = watchActivity(run, deps.deadline);
  const id = input.conversationId ?? threadId;
  let failure: RunFailure | undefined;
  // The worker can finish writing its run before the host receives the failure.
  let incidentId: string | undefined;
  let saved = false;
  try {
    const { turn, title } = await savePrompt(job, id, () => { saved = true; });
    if (title) await deps.history.rename({ id, title }, 'generated');
    incidentId = deps.newIncidentId?.();
    if (incidentId) turn.incidentId = incidentId;
    await attach(job, turn);
    await converse(job, await resume(deps, turn, id), id);
    run.flushText();
    run.signal.throwIfAborted();
    if (!run.events.some(event => event.kind === 'text' && event.text.trim())) {
      throw new Refusal('unavailable', 'The assistant did not return a reply. Try again.');
    }
  } catch (error) {
    failure = run.isStopped() ? undefined : publicError(deps, error, { signal: run.signal, incidentId });
  } finally {
    cancelDeadline();
    run.flushText();
    run.noteCost();
    run.revoke();
    await release(job);
    if (saved) failure = await saveTerminal(job, { id, failure });
    run.finish(failure);
  }
}
async function attach({ deps, run, input, claimed }: Execution, turn: Turn) {
  if (!input.attachments?.length) return;
  if (!deps.attachments) throw new Refusal('unavailable', 'Attachments are not available.');
  turn.attachments = await deps.attachments.claim({ attachments: input.attachments, runId: run.id });
  claimed.set(run.id, turn.attachments);
}
/** The run's files go once its reply ends, however it ends. A cleanup failure must not replace the reply's own outcome. */
async function release({ deps, run, claimed }: Execution) {
  if (!claimed.delete(run.id)) return;
  await deps.attachments?.release(run.id).catch(error => { deps.report(error); });
}
/** The session saved for this turn's provider, model and folder. The local console is not a CLI, so it ends none. */
async function resume({ history }: Dependencies, turn: Turn, conversationId: string): Promise<Turn> {
  if (turn.provider === 'local') return turn;
  const key = sessionKey(turn, conversationId);
  await history.keepSession(key);
  return { ...turn, session: await history.session(conversationId, key) };
}
function sessionKey({ provider, model, workingDirectory }: Turn, conversationId: string) {
  return { conversationId, provider, model, folder: workingDirectory };
}
/** What the message names wins; the rest comes from the conversation's settings, a model only for its own provider. */
async function choices({ settings, input }: Execution, id: string) {
  const saved = await settings.stored(id);
  const own: typeof saved = saved.provider === input.provider ? saved : {};
  return { model: input.model ?? own.model, reasoning: input.reasoning ?? own.reasoning,
    workingDirectory: input.workingDirectory ?? saved.folder };
}
function priorUsage(rows: ChatMessage[], provider: ProviderId) {
  return rows.filter(row => row.agentId === provider && row.role === 'assistant')
    .flatMap(row => row.events ?? []).filter(event => event.kind === 'usage').filter(event => event.costSessionId);
}

async function savePrompt(job: Execution, id: string, persisted: () => void): Promise<{ turn: Turn; title?: string }> {
  const { deps, run, input } = job;
  const { history } = deps;
  const conversation = await history.get(id) ?? (input.conversationId ? null : await history.create(id));
  if (!conversation) throw missing();
  const user: ChatMessage = { id: input.userMessageId ?? deps.id(), createdAt: deps.now(), role: 'user',
    content: input.message, agentId: input.provider, attachments: input.attachments };
  const recent = await history.recent(id, HISTORY_ROWS + 1);
  const saved = await history.save(id, user);
  await history.save(id, run.assistant);
  persisted();
  const turn: Turn = { id: run.id, provider: input.provider, message: saved.content, history: promptHistory(recent, user.id),
    priorUsage: priorUsage(recent, input.provider), token: run.token, page: input.page, conversationId: id, ...await choices(job, id) };
  const named = saved.content || input.attachments?.map(file => file.name).join(', ') || '';
  return { turn, title: conversation.title ? undefined : named.replace(/\s+/g, ' ').slice(0, 50) };
}
class ProviderConnectionError extends Error {}

function providerFailure(error: unknown) {
  if (!(error instanceof Error)) return error;
  if (error.name === 'TimeoutError') return new ProviderConnectionError('The provider timed out. Wait a moment and try again.');
  const cause = error.cause;
  if (cause instanceof Error && 'code' in cause && cause.code === 'ECONNREFUSED') {
    return new ProviderConnectionError('The provider refused the connection. Check that the service is running and try again.');
  }
  return error;
}

async function converse({ deps, run }: Execution, turn: Turn, conversationId: string) {
  const request = async (input: Turn) => {
    try { return await deps.provider.run({ turn: input, signal: run.signal, emit: run.emit, spawned: run.spawned }); }
    catch (error) { throw providerFailure(error); }
  };
  const key = sessionKey(turn, conversationId);
  run.signal.throwIfAborted();
  const result = await request(turn).catch(async error => {
    // A sign-in, network or model failure says nothing about the saved session, so the next message still resumes it.
    if (!turn.session || run.signal.aborted || !(error instanceof SessionLost)) throw error;
    await deps.history.setSession(key);
    // A failed resumed turn with any observed activity is never replayed.
    if (run.events.length) throw error;
    return request({ ...turn, session: undefined });
  });
  if (result.session) await deps.history.setSession({ ...key, session: result.session });
}
function failedRow(row: ChatMessage, failure: string): ChatMessage {
  const text = (row.content.trim() ? '\n\n' : '') + failure;
  return { ...row, runStatus: 'failed', content: row.content + text, events: [...row.events ?? [], { kind: 'text', text }] };
}
async function saveTerminal({ deps, run }: Execution, { id, failure }: { id: string; failure?: RunFailure }): Promise<RunFailure | undefined> {
  const content = run.events.map(event => event.kind === 'text' ? event.text : '').join('');
  const row: ChatMessage = { ...run.assistant, content, events: run.events, runStatus: run.isStopped() ? 'canceled' : 'succeeded' };
  try {
    await deps.history.save(id, failure ? failedRow(row, failure.message) : row);
    return failure;
  } catch (error) {
    const errorId = deps.report(error);
    return { code: 'incident', errorId, message: 'Studio could not save this reply. Reference ' + errorId + '.' };
  }
}
function publicError(deps: Dependencies, error: unknown, { signal, incidentId }: { signal: AbortSignal; incidentId?: string }): RunFailure {
  const failure = signal.aborted ? signal.reason : error;
  if (failure instanceof CliFailure) {
    // The person keeps the plain sentence; the CLI's redacted words go to the host's record under this reference.
    const errorId = deps.report(Object.assign(new Error(failure.detail), { name: 'CliFailure' }), incidentId);
    return { code: failure.code, errorId, message: failure.message + ' Reference ' + errorId + '.' };
  }
  if (failure instanceof Refusal) return { code: failure.code, message: failure.message };
  const errorId = deps.report(failure, incidentId);
  const message = failure instanceof ProviderConnectionError ? failure.message : 'The assistant could not complete this reply. Try again.';
  return { code: 'incident', errorId, message: message + ' Reference ' + errorId + '.' };
}
