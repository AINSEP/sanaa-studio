import type { ReplyRedactor } from './ports.js';
import { chatRunCeilingMs, chatRunMs, chatTextChunks, Refusal, type ChatEvent, type ChatMessage, type Failure } from '@sanaa/contracts';

export type RunFailure = Omit<Failure, 'ok'>;
export type Frame = ChatEvent | ({ kind: 'error' } & RunFailure) | { kind: 'end'; status: 'succeeded' | 'canceled' };

export interface ActiveRun {
  id: string;
  token: string;
  assistant: ChatMessage;
  events: ChatEvent[];
  signal: AbortSignal;
  /** The Studio tab the chat is in. */
  tab?: string;
  emit(event: ChatEvent): void;
  flushText(): void;
  noteCost(): void;
  spawned(): void;
  mcpReady(): void;
  revoke(): void;
  stop(): void;
  pendingJobs: { count: number; running: number; activity(): void };
  /** Stop the reply: it went quiet, or it reached the longest a reply may run. */
  expire(reason?: 'idle' | 'ceiling'): void;
  isStopped(): boolean;
  attach(write: (frame: Frame) => void): () => void;
  finish(failure?: RunFailure): void;
}

export function createRun(required: { id: string; token: string; assistant: ChatMessage; redactor: ReplyRedactor; tab?: string; now(): number; timing(stage: 'mcp-ready' | 'first-text', ms: number): void }): ActiveRun {
  const pendingJobs = { count: 0, running: 0, activity() {} };
  const abort = new AbortController();
  const events: ChatEvent[] = [];
  const reader = replyReader(events);
  let bytes = 0;
  let stopped = false;
  let expired = false;
  const timing = replyTiming(required);

  const { emit, flushText } = redactReply({ redactor: required.redactor, append, active: event =>
    !reader.ended() && (!abort.signal.aborted || (event.kind === 'usage' && (stopped || expired))) });
  function append(event: ChatEvent) {
    bytes += JSON.stringify(event).length;
    // Far past any real reply: it only stops a CLI that never stops talking from filling memory.
    if (events.length >= 200_000 || bytes > 64_000_000) {
      abort.abort(new Refusal('unavailable', 'The reply exceeded Studio’s stream limit.'));
      return;
    }
    if (event.kind === 'text' && event.text.trim()) timing.mark('first-text');
    events.push(event);
    reader.send(event);
  }
  return {
    id: required.id, token: required.token, assistant: required.assistant, events, signal: abort.signal, tab: required.tab,
    emit(event) {
      if (!abort.signal.aborted) pendingJobs.activity();
      emit(event);
    },
    flushText,
    noteCost() {
      if ((!expired && !stopped) || required.assistant.agentId === 'local') return;
      const priced = events.some(event => event.kind === 'usage' && (event.costUsd !== undefined || event.cumulativeCostUsd !== undefined));
      if (!priced) append({ kind: 'text', text: (events.some(event => event.kind === 'text') ? '\n\n' : '') + 'The cost is unknown.' });
    },
    spawned: timing.spawned,
    mcpReady() { timing.mark('mcp-ready'); },
    stop() { if (!reader.ended() && !abort.signal.aborted) { stopped = true; abort.abort(); } },
    revoke() { abort.abort(); },
    pendingJobs,
    expire(reason = 'idle') { expired = true; abort.abort(limitReached(pendingJobs.count, reason)); },
    isStopped: () => stopped,
    attach: reader.attach,
    finish(failure?: RunFailure) {
      reader.end(failure ? { kind: 'error', ...failure } : { kind: 'end', status: stopped ? 'canceled' : 'succeeded' });
    },
  };
}

/** The one reader of a reply, and the frame that closes it. */
function replyReader(events: ChatEvent[]) {
  let listener: ((frame: Frame) => void) | undefined;
  let terminal: Frame | undefined;
  return {
    ended: () => terminal !== undefined,
    send: (frame: Frame) => listener?.(frame),
    attach(write: (frame: Frame) => void) {
      if (listener) throw new Refusal('busy', 'The reply already has a reader.');
      for (const frame of [...events, ...terminal ? [terminal] : []]) write(frame);
      if (!terminal) listener = write;
      else events.length = 0;
      return () => { if (listener === write) listener = undefined; };
    },
    end(frame: Frame) {
      if (terminal) return;
      terminal = frame;
      listener?.(frame);
      if (listener) events.length = 0;
      listener = undefined;
    },
  };
}

/** The time from the CLI starting to each first sign of life, reported once per start. */
function replyTiming({ now, timing }: { now(): number; timing(stage: 'mcp-ready' | 'first-text', ms: number): void }) {
  let started: number | undefined;
  const observed = new Set<string>();
  return {
    spawned() { started = now(); observed.clear(); },
    mark(stage: 'mcp-ready' | 'first-text') {
      if (started === undefined || observed.has(stage)) return;
      observed.add(stage);
      timing(stage, Math.max(0, now() - started));
    },
  };
}

function limitReached(count: number, reason: 'idle' | 'ceiling') {
  const jobs = count ? ' ' + count + (count === 1 ? ' job is' : ' jobs are') + ' still queued or running.' : '';
  const why = reason === 'idle' ? 'after ' + chatRunMs / 60_000 + ' minutes with no activity'
    : 'at the ' + chatRunCeilingMs / 3_600_000 + '-hour limit';
  return new Refusal('unavailable', 'The reply stopped ' + why + '. Studio kept your finished work.' + jobs + ' Send another message to continue.');
}

/** Text may split a credential across deltas. Both the reader and chat history use the same masked events. */
function redactReply({ redactor, append, active }: { redactor: ReplyRedactor; append(event: ChatEvent): void; active(event: ChatEvent): boolean }) {
  const text = (value: string) => {
    if (value) for (const chunk of chatTextChunks(value)) append({ kind: 'text', text: chunk });
  };
  return {
    emit(event: ChatEvent) {
      if (!active(event)) return;
      if (event.kind === 'text') return text(redactor.push(event.text));
      append(event);
    },
    flushText: () => text(redactor.flush()),
  };
}
