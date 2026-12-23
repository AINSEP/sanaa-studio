import type { ChatTransport, RunHandlers, StartRunInput } from '@jini-ai/chat';
import { createFetchSseTransport, mapJsonChatSseFrame } from '@jini-ai/chat/transports/fetch-sse';
import { decodeSseStream } from '@jini-ai/core/primitives';
import { chatAttachment, chatEffort, chatEvent, chatFolder, chatInput, chatModel, chosenProvider, failure, id, outcome } from '@sanaa/contracts';
import type { useT } from '@jini-ai/ui';
import { editorClaims } from '../editor-frame/claims.js';
import type { StudioApi } from './api.js';
import { parsePageSnapshot } from './page-snapshot.js';

type Options = { api: StudioApi; refresh(): void; blocked?(): string | undefined; t: ReturnType<typeof useT> };

export function makeChatTransport(options: Options): ChatTransport & { activeRun(): string | undefined } {
  let active: { id: string; input: StartRunInput } | undefined;
  return {
    async startRun(input, handlers) {
      const reason = options.blocked?.();
      if (reason) throw new Error(reason);
      const runId = crypto.randomUUID();
      active = { id: runId, input };
      const done = () => { if (active?.id === runId) active = undefined; };
      try {
        // The AI's editor tools must reach the editors in the tab this chat is in.
        await editorClaims.claimMounted();
        const state: StreamState = {};
        const transport = createTransfer({ options, runId, state });
        const refresh = () => { done(); options.refresh(); };
        return await transport.startRun(input, settle({ options: { ...options, refresh }, input, handlers, state }));
      } catch (error) {
        done();
        throw error;
      }
    },
    activeRun() {
      if (active && !active.input.signal.aborted && !active.input.cancelSignal?.aborted) return active.id;
      return undefined;
    },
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

type StreamState = { terminal?: 'succeeded' | 'failed' | 'canceled'; failure?: Error };

function createTransfer({ options: { api, t }, runId, state }: { options: Options; runId: string; state: StreamState }) {
  return createFetchSseTransport({
    endpoint: '/api/chat', agentId: 'local', ids: () => runId, decode: decodeSseStream,
    fetch: (url, init) => request({ api, t, url }, init),
    requestBuilder: ({ message, input }) => ({
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(chatInput.parse({ message, runId, provider: providerFor(input.agentId),
        conversationId: id.safeParse(input.conversationId).data, ...runChoices(input),
        page: parsePageSnapshot(input.context?.page),
        userMessageId: id.safeParse(input.userMessageId).data, assistantMessageId: id.safeParse(input.assistantMessageId).data })),
    }),
    maxHistoryMessages: 0, maxHistoryMessageChars: 1000,
    frameMapper: ({ frame }) => mapFrame({ frame, state, t }),
    copy: {
      noUserMessage: t('Enter a message.'), missingBody: t('The assistant reply was empty.'),
      requestFailed: ({ status }) => status === 429 ? t('Finish the active reply before starting another.') : t('The assistant could not reach the local server.'),
    },
  });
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
  const response = await api.request(url, init).catch(() => { throw new Error(t('The assistant could not reach the local server.')); });
  if (response.ok) return response;
  const body = outcome.safeParse(await response.json().catch(() => undefined)).data;
  if (body && !body.ok) {
    const reference = body.errorId ? ' ' + t('Error reference:') + ' ' + body.errorId : '';
    throw new Error(t(body.message) + ' (' + body.code + ')' + reference);
  }
  return response;
}

function mapFrame({ frame, state, t }: {
  frame: Parameters<typeof mapJsonChatSseFrame>[0]['frame']; state: StreamState; t: Options['t'];
}) {
  const streamError = t('The assistant stream ended unexpectedly.');
  try {
    if (frame.event === 'tool') return { event: chatEvent.parse(JSON.parse(frame.data)) };
    if (frame.event === 'error' && frame.data) {
      const refusal = streamFailure.safeParse(JSON.parse(frame.data)).data;
      if (refusal) return { error: new ChatStreamError(t(refusal.message), refusal.code, refusal.errorId), done: true };
    }
    if (frame.event === 'end') state.terminal = endStatus(JSON.parse(frame.data).status);
    return mapJsonChatSseFrame({ frame, directiveEventName: 'studio', streamError });
  } catch {
    throw new Error(streamError);
  }
}

function endStatus(status: unknown) {
  if (status === 'failed') return 'failed';
  return status === 'canceled' ? 'canceled' : 'succeeded';
}

function settle({ options: { refresh, t }, input, handlers, state }: {
  options: Options; input: StartRunInput; handlers: RunHandlers; state: StreamState;
}): RunHandlers {
  // The published fetch adapter also calls onDone after onError and on bare EOF.
  return { ...handlers, onError: error => { state.failure ??= error; }, onDone(events) {
    refresh();
    const canceled = state.terminal ? state.terminal === 'canceled' : input.cancelSignal?.aborted;
    if (canceled) handlers.onTerminal?.({ status: 'canceled', events });
    if (streamEnded(state, input)) {
      handlers.onDone(events);
    } else {
      handlers.onError(state.failure instanceof ChatStreamError ? state.failure
        : new Error(t(state.failure?.message ?? 'The assistant stream ended unexpectedly.')));
    }
  } };
}

function streamEnded(state: StreamState, input: StartRunInput) {
  if (state.terminal) return state.terminal !== 'failed';
  return input.signal.aborted || input.cancelSignal?.aborted;
}

export function providerFor(agentId?: string) {
  // Jini's generic picker filters the literal "gemini". Keep the installed CLI visible with
  // its retired-sign-in label and map the picker identity back at the server boundary.
  return chosenProvider.parse(agentId === 'gemini-cli' ? 'gemini' : agentId ?? 'local');
}
