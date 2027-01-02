import type { ChatTransport, RunHandlers, StartRunInput } from '@jini-ai/chat';
import { createFetchSseTransport, mapJsonChatSseFrame, type FetchSseOutcome } from '@jini-ai/chat/transports/fetch-sse';
import { decodeSseStream } from '@jini-ai/core/primitives';
import { chatAttachment, chatEffort, chatEvent, chatFolder, chatInput, chatModel, chosenProvider, failure, id, outcome } from '@sanaa/contracts';
import type { useT } from '@jini-ai/ui';
import { editorClaims } from '../editor-frame/claims.js';
import type { StudioApi } from './api.js';
import { chatStreams } from './chat-streams.js';
import { parsePageSnapshot } from './page-snapshot.js';
import { studioTabId } from './studio-tab.js';

type Options = { api: StudioApi; refresh(): void; blocked?(): string | undefined; t: ReturnType<typeof useT> };

type Transport = ChatTransport & { activeRun(): string | undefined; activeRuns(): string[] };

export function makeChatTransport(options: Options): Transport {
  /** Every reply this transport started and has not seen end, oldest first. */
  const active = new Map<string, StartRunInput>();
  const stillActive = () => [...active].filter(([, input]) => !input.signal.aborted && !input.cancelSignal?.aborted).map(([id]) => id);
  return {
    async startRun(input, handlers) {
      const reason = options.blocked?.();
      if (reason) throw new Error(reason);
      const runId = crypto.randomUUID();
      active.set(runId, input);
      const done = () => { active.delete(runId); };
      try {
        // The AI's editor tools must reach the editors in the tab this chat is in.
        await editorClaims.claimMounted();
        const refresh = () => { done(); options.refresh(); };
        return await startTransfer({ options: { ...options, refresh }, runId, input, handlers });
      } catch (error) {
        done();
        throw error;
      }
    },
    activeRun: () => stillActive().at(-1),
    activeRuns: stillActive,
    async reattachRun(_id, handlers) {
      handlers.onError(new Error(options.t('This reply is no longer connected.')));
    },
    async fetchRunStatus() { return null; },
    async stopRun(runId) {
      // Closing the HTTP reader also cancels on the host if Stop races admission or the request fails.
      await options.api.invoke('chat.stop', { id: runId });
    },
  };
}

const streamFailure = failure.omit({ ok: true });

class ChatStreamError extends Error {
  constructor(message: string, readonly code: string, readonly errorId?: string) {
    super(message + ' (' + code + ')');
  }
}

type Delivery = { input: StartRunInput; handlers: RunHandlers };
type Ending = Delivery & { events: Parameters<RunHandlers['onDone']>[0] };

/** Jini names one outcome after the stream stops, so the pane hears a single ending, after the refresh. */
function startTransfer({ options, runId, input, handlers }: Delivery & { options: Options; runId: string }) {
  let events: Ending['events'] = [];
  const transfer = createTransfer({ options, runId, settled(outcome) {
    options.refresh();
    deliver({ input, handlers, events }, { outcome, t: options.t });
  } });
  return transfer.startRun(input, { ...handlers, onError: () => undefined, onDone: all => { events = all; } });
}

function createTransfer({ options: { api, t }, runId, settled }: {
  options: Options; runId: string; settled(outcome: FetchSseOutcome): void;
}) {
  return createFetchSseTransport({
    endpoint: '/api/chat', agentId: 'local', ids: () => runId, decode: decodeSseStream,
    fetch: (url, init) => request({ api, t, url }, init),
    requestBuilder: ({ message, input }) => ({
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(chatInput.parse({ message, runId, provider: providerFor(input.agentId), tab: studioTabId,
        conversationId: id.safeParse(input.conversationId).data, ...runChoices(input),
        page: parsePageSnapshot(input.context?.page),
        userMessageId: id.safeParse(input.userMessageId).data, assistantMessageId: id.safeParse(input.assistantMessageId).data })),
    }),
    maxHistoryMessages: 0, maxHistoryMessageChars: 1000,
    frameMapper: ({ frame }) => mapFrame({ frame, t }),
    copy: {
      noUserMessage: t('Enter a message.'), missingBody: t('The assistant reply was empty.'),
      requestFailed: ({ status }) => status === 429 ? t('Finish the active reply before starting another.') : t('The assistant could not reach the local server.'),
    },
  }, { onSettled: ({ outcome }) => settled(outcome) });
}

/** What this run names; anything absent comes from the conversation's saved settings on the server. */
function runChoices({ context, history }: StartRunInput) {
  const files = history.findLast(message => message.role === 'user')?.attachments;
  return {
    reasoning: chatEffort.safeParse(context?.reasoning).data, model: chatModel.safeParse(context?.model).data,
    workingDirectory: chatFolder.safeParse(context?.workingDirectory).data,
    attachments: files?.length ? files.map(file => chatAttachment.parse(file)) : undefined,
  };
}

async function request({ api, t, url }: Pick<Options, 'api' | 't'> & { url: string }, init?: RequestInit) {
  const response = await chatStreams(api).fetch(url, init).catch(() => { throw new Error(t('The assistant could not reach the local server.')); });
  if (response.ok) return response;
  const body = outcome.safeParse(await response.json().catch(() => undefined)).data;
  if (body && !body.ok) {
    const reference = body.errorId ? ' ' + t('Error reference:') + ' ' + body.errorId : '';
    throw new Error(t(body.message) + ' (' + body.code + ')' + reference);
  }
  return response;
}

function mapFrame({ frame, t }: { frame: Parameters<typeof mapJsonChatSseFrame>[0]['frame']; t: Options['t'] }) {
  const streamError = t('The assistant stream ended unexpectedly.');
  try {
    if (frame.event === 'tool') return { event: chatEvent.parse(JSON.parse(frame.data)) };
    if (frame.event === 'error' && frame.data) {
      const refusal = streamFailure.safeParse(JSON.parse(frame.data)).data;
      if (refusal) return { error: new ChatStreamError(t(refusal.message), refusal.code, refusal.errorId), done: true };
    }
    return mapJsonChatSseFrame({ frame, directiveEventName: 'studio', streamError });
  } catch {
    throw new Error(streamError);
  }
}

function deliver(ending: Ending, { outcome, t }: { outcome: FetchSseOutcome; t: Options['t'] }) {
  if (outcome.kind === 'completed') return ending.handlers.onDone(ending.events);
  if (outcome.kind === 'canceled') return deliverCanceled(ending);
  const failed = outcome.kind === 'failed' ? outcome.error : undefined;
  ending.handlers.onError(failed instanceof ChatStreamError ? failed
    : new Error(t(failed?.message ?? 'The assistant stream ended unexpectedly.')));
}

/** A pane that only stops reading did not stop the run, so it hears no terminal status. */
function deliverCanceled({ input, handlers, events }: Ending) {
  if (!input.signal.aborted || input.cancelSignal?.aborted) handlers.onTerminal?.({ status: 'canceled', events });
  handlers.onDone(events);
}

export function providerFor(agentId?: string) {
  return chosenProvider.parse(agentId ?? 'local');
}
