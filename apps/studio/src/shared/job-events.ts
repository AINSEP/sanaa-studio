import { decodeSseStream } from '@jini-ai/core/primitives';
import { Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const jobEvent = z.looseObject({ id: z.string(), state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']) });
type JobEvent = z.output<typeof jobEvent>;
type StreamInput = { api: StudioApi; id: string; tool?: string; signal: AbortSignal; onUpdate(value: JobEvent): void };
class BodyReadFailure extends Error {}
const reconnectStartMs = 250;
const reconnectMaxMs = 30_000;

/**
 * Follow one job through Studio's job event stream, reconnecting when the server closes a stream before the job ends.
 * `tool` names a module's read-only `*.job.get` tool; video jobs need none. Resolves `true` once the job reached a final
 * state, and `false` when the server refused the stream or the signal aborted.
 */
export async function streamJob(input: StreamInput) {
  const path = jobPath(input);
  let delay = 0;
  while (!input.signal.aborted) {
    const result = await followConnection(path, input);
    if (input.signal.aborted || result === 'refused') return false;
    if (result === 'terminal') return true;
    delay = nextDelay(result === 'progress' ? 0 : delay);
    await pause(delay, input.signal);
  }
  return false;
}

async function followConnection(path: string, input: StreamInput) {
  let response: Response;
  try {
    response = await input.api.request(path, { signal: input.signal });
  } catch {
    return 'disconnected';
  }
  if (!response.ok || !response.body) return 'refused';
  try {
    return await followBody(response.body, input);
  } catch (error) {
    if (input.signal.aborted || error instanceof BodyReadFailure) return 'disconnected';
    throw error;
  }
}

function jobPath(input: { id: string; tool?: string }) {
  return '/api/job-events/' + encodeURIComponent(input.id) + (input.tool ? '?tool=' + encodeURIComponent(input.tool) : '');
}

function nextDelay(delay: number) {
  return Math.min(delay === 0 ? reconnectStartMs : delay * 2, reconnectMaxMs);
}

async function followBody(body: ReadableStream<Uint8Array>, input: StreamInput) {
  let progress = false;
  for await (const packet of decodeSseStream({ source: bodyChunks(body, input.signal) })) {
    if (input.signal.aborted) return 'empty';
    const value = parseEvent(packet.data, input.id);
    progress = true;
    input.onUpdate(value);
    if (value.state !== 'queued' && value.state !== 'running') return 'terminal';
  }
  return progress ? 'progress' : 'empty';
}

function parseEvent(data: string, id: string): JobEvent {
  const malformed = () => new Refusal('invalid_input', 'Studio received an invalid job update. Refresh to check the job status.');
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    throw malformed();
  }
  const event = jobEvent.safeParse(json).data;
  if (!event || event.id !== id) throw malformed();
  return event;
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

async function* bodyChunks(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader();
  const cancel = () => reader.cancel().catch(() => undefined);
  const onAbort = () => { void cancel(); };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    while (!signal.aborted) {
      const result = await reader.read().catch((cause: unknown) => { throw new BodyReadFailure('The job stream disconnected.', { cause }); });
      if (result.done) return;
      yield result.value;
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    await cancel();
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
