import { decodeSseStream } from '@jini-ai/core/primitives';
import type { StudioApi } from './api.js';

const live = (value: unknown) => typeof value === 'object' && value !== null && 'state' in value && (value.state === 'queued' || value.state === 'running');
const reconnectStartMs = 250;
const reconnectMaxMs = 30_000;

/**
 * Follow one job through Studio's job event stream, reconnecting when the server closes a stream before the job ends.
 * `tool` names a module's read-only `*.job.get` tool; video jobs need none. Resolves `true` once the job reached a final
 * state, and `false` when the server refused the stream or the signal aborted.
 */
export async function streamJob(input: { api: StudioApi; id: string; tool?: string; signal: AbortSignal; onUpdate(value: unknown): void }) {
  const path = jobPath(input);
  let delay = 0;
  while (!input.signal.aborted) {
    const response = await input.api.request(path, { signal: input.signal });
    if (!response.ok || !response.body) return false;
    const result = await followBody(response.body, input.onUpdate);
    if (result === 'terminal') return true;
    if (input.signal.aborted) return false;
    delay = nextDelay(result === 'progress' ? 0 : delay);
    await pause(delay, input.signal);
  }
  return false;
}

function jobPath(input: { id: string; tool?: string }) {
  return '/api/job-events/' + encodeURIComponent(input.id) + (input.tool ? '?tool=' + encodeURIComponent(input.tool) : '');
}

function nextDelay(delay: number) {
  return Math.min(delay === 0 ? reconnectStartMs : delay * 2, reconnectMaxMs);
}

async function followBody(body: ReadableStream<Uint8Array>, onUpdate: (value: unknown) => void) {
  let progress = false;
  for await (const packet of decodeSseStream({ source: bodyChunks(body) })) {
    const value: unknown = JSON.parse(packet.data);
    progress = true;
    onUpdate(value);
    if (!live(value)) return 'terminal';
  }
  return progress ? 'progress' : 'empty';
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

async function* bodyChunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return;
      yield result.value;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // A failed cancel must not mask the stream's own outcome; the lock still has to be released.
    } finally {
      reader.releaseLock();
    }
  }
}

/**
 * A module view's `followJob`: streams updates to `onUpdate`, refreshes Studio once when the job ends, and returns an
 * unsubscribe function. A dropped connection also refreshes, so Studio's own reads catch up.
 */
export function jobFollower(api: StudioApi, refresh: () => void) {
  return (tool: string, id: string, onUpdate: (job: unknown) => void) => {
    const abort = new AbortController();
    void streamJob({ api, id, tool, signal: abort.signal, onUpdate: value => { if (!abort.signal.aborted) onUpdate(value); } })
      .then(ended => { if (ended && !abort.signal.aborted) refresh(); }, () => { if (!abort.signal.aborted) refresh(); });
    return () => { abort.abort(); };
  };
}
