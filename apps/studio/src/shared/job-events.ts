import { decodeSseStream } from '@jini-ai/core/primitives';
import type { StudioApi } from './api.js';

const live = (value: unknown) => typeof value === 'object' && value !== null && 'state' in value && (value.state === 'queued' || value.state === 'running');

/**
 * Follow one job through Studio's job event stream, reconnecting when the server closes a stream before the job ends.
 * `tool` names a module's read-only `*.job.get` tool; video jobs need none. Resolves `true` once the job reached a final
 * state, and `false` when the server refused the stream or the signal aborted.
 */
export async function streamJob(input: { api: StudioApi; id: string; tool?: string; signal: AbortSignal; onUpdate(value: unknown): void }) {
  const path = '/api/job-events/' + encodeURIComponent(input.id) + (input.tool ? '?tool=' + encodeURIComponent(input.tool) : '');
  while (!input.signal.aborted) {
    const response = await input.api.request(path, { signal: input.signal });
    if (!response.ok || !response.body) return false;
    for await (const packet of decodeSseStream({ source: bodyChunks(response.body) })) {
      const value: unknown = JSON.parse(packet.data);
      input.onUpdate(value);
      if (!live(value)) return true;
    }
  }
  return false;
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
    await reader.cancel();
    reader.releaseLock();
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
      .then(ended => { if (ended) refresh(); }, () => { if (!abort.signal.aborted) refresh(); });
    return () => { abort.abort(); };
  };
}
