import { decodeSseStream } from '@jini-ai/core/primitives';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const frame = z.object({ run: z.string(), chunk: z.string() });
const runBody = z.object({ runId: z.string() });
const eventStream = { headers: { 'content-type': 'text/event-stream' } };
type Reader = ReadableStreamDefaultController<Uint8Array>;
type Shared = { id: string; runs: Map<string, Reader>; end: AbortController; opened: Promise<void> };
const streams = new WeakMap<StudioApi, ReturnType<typeof createStreams>>();

/** The one set of reply connections for this page, however many chats are replying. */
export function chatStreams(api: StudioApi) {
  const found = streams.get(api) ?? createStreams(api);
  streams.set(api, found);
  return found;
}

/**
 * A browser gives one origin only a few connections, and Stop and approvals need some of them. So one reply reads its own
 * response, and every reply sent while it runs shares a second connection.
 */
function createStreams(api: StudioApi) {
  let direct = false;
  const hub = createHub(api);
  const free = () => { direct = false; };
  async function alone(url: string, init?: RequestInit) {
    direct = true;
    const response = await api.request(url, init).catch(error => { free(); throw error; });
    if (!response.ok || !response.body) { free(); return response; }
    return new Response(watched(response.body, free), { status: response.status, headers: response.headers });
  }
  return { fetch: (url: string, init?: RequestInit) => direct && init?.body ? hub.send(url, init) : alone(url, init) };
}

/** The shared connection: opened by the first reply that needs it and closed after its last. */
function createHub(api: StudioApi) {
  let shared: Shared | undefined;
  /** The connection is gone, so every reply still reading it has lost its stream. */
  function drop(stream: Shared) {
    if (shared === stream) shared = undefined;
    for (const reader of stream.runs.values()) reader.error(new Error('The assistant stream ended unexpectedly.'));
    stream.runs.clear();
  }
  function open() {
    const stream: Shared = { id: crypto.randomUUID(), end: new AbortController(), runs: new Map(), opened: Promise.resolve() };
    stream.opened = api.request('/api/chat/stream?hub=' + stream.id, { signal: stream.end.signal }).then(response => {
      if (!response.ok || !response.body) throw new Error('The assistant could not reach the local server.');
      void readFrames(response.body, value => { deliver(stream, value); }).finally(() => { drop(stream); });
    });
    stream.opened.catch(() => { drop(stream); });
    return stream;
  }
  function leave(stream: Shared, run: string) {
    if (!stream.runs.delete(run) || stream.runs.size) return;
    if (shared === stream) shared = undefined;
    stream.end.abort();
  }
  function deliver(stream: Shared, { run, chunk }: z.output<typeof frame>) {
    const reader = stream.runs.get(run);
    if (!reader) return;
    reader.enqueue(new TextEncoder().encode(chunk));
    if (!chunk.startsWith('event: end') && !chunk.startsWith('event: error')) return;
    reader.close();
    leave(stream, run);
  }
  async function send(url: string, init: RequestInit) {
    const { runId } = runBody.parse(JSON.parse(String(init.body)));
    const stream = shared ??= open();
    const stop = () => { leave(stream, runId); void api.invoke('chat.stop', { id: runId }); };
    const body = replyBody(stream, runId, stop);
    failOnAbort(stream, { run: runId, signal: init.signal, stop });
    try {
      await stream.opened;
      const response = await api.request(url + '?hub=' + stream.id, init);
      if (response.ok) return new Response(body, eventStream);
      leave(stream, runId);
      return response;
    } catch (error) {
      leave(stream, runId);
      throw error;
    }
  }
  return { send };
}

/** One reply's part of the shared stream. Like closing a reply's own connection, a reply nobody reads is stopped. */
function replyBody(stream: Shared, run: string, abandoned: () => void) {
  return new ReadableStream<Uint8Array>({
    start: reader => { stream.runs.set(run, reader); },
    cancel: () => { if (stream.runs.has(run)) abandoned(); },
  });
}

/** A body that is being read cannot be cancelled from outside, so an abort fails it, as it fails a reply's own response. */
function failOnAbort(stream: Shared, { run, signal, stop }: { run: string; signal?: AbortSignal | null; stop(): void }) {
  signal?.addEventListener('abort', () => {
    const reader = stream.runs.get(run);
    if (!reader) return;
    reader.error(new DOMException('Aborted', 'AbortError'));
    stop();
  }, { once: true });
}

async function readFrames(body: ReadableStream<Uint8Array>, deliver: (value: z.output<typeof frame>) => void) {
  try {
    for await (const event of decodeSseStream({ source: chunks(body) })) {
      const parsed = frame.safeParse(JSON.parse(event.data));
      if (parsed.success) deliver(parsed.data);
    }
  } catch { /* The caller drops the stream, which fails every reply still on it. */ }
}

async function* chunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) yield next.value;
}

/** `ended` runs once the body is finished with, however it ends. */
function watched(body: ReadableStream<Uint8Array>, ended: () => void) {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await reader.read().catch(error => { ended(); throw error; });
      if (!next.done) return controller.enqueue(next.value);
      ended();
      controller.close();
    },
    cancel(reason) { ended(); return reader.cancel(reason); },
  });
}
