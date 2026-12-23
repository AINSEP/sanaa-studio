import { decodeSseStream } from '@jini-ai/core/primitives';
import { Refusal, type ModuleViewHost } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const jobEvent = z.looseObject({ id: z.string(), state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']) });
type JobEvent = z.output<typeof jobEvent>;
const live = (state: string) => state === 'queued' || state === 'running';
type StreamInput = {
  api: StudioApi; id: string; tool?: string; signal: AbortSignal;
  onUpdate(value: JobEvent): unknown;
  onDisconnect?(): Promise<boolean>;
};
class BodyReadFailure extends Error {}
const reconnectStartMs = 250;
const reconnectMaxMs = 30_000;

/**
 * Follow one job through Studio's job event stream, reconnecting when the server closes a stream before the job ends.
 * `tool` names a module's read-only `*.job.get` tool; video jobs need none. Resolves `true` once the job reached a final
 * state, resolves `false` on cancellation, and rejects with a coded failure on refusal or invalid job data.
 */
export async function streamJob(input: StreamInput) {
  const path = jobPath(input);
  let delay = 0;
  while (!input.signal.aborted) {
    const result = await followConnection(path, input);
    if (input.signal.aborted) return false;
    if (result === 'terminal' || await input.onDisconnect?.()) return true;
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
  if (input.signal.aborted) return 'disconnected';
  if (response.status === 404) throw new Refusal('not_found', 'This job is no longer available. Start a new job if needed.');
  if (!response.ok || !response.body) throw new Refusal('unavailable', 'Studio could not open job updates. Refresh to check the job status.');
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
    const accepted = input.onUpdate(value) !== false;
    if (!live(value.state)) return accepted ? 'terminal' : 'progress';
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

/** Follow a module job and retain its fields if Studio can no longer read its status. */
export function jobFollower(api: StudioApi, refresh: () => void): ModuleViewHost['followJob'] {
  return (tool, job, onUpdate) => {
    const abort = new AbortController();
    const signal = abort.signal;
    const id = typeof job === 'string' ? job : job.id;
    let last = typeof job === 'string' ? undefined : job;
    const accept = (value: JobEvent) => {
      if (signal.aborted || newerJob(last, value) !== value) return false;
      last = value;
      onUpdate(value);
      return true;
    };
    const onDisconnect = () => readAfterDisconnect({ api, id, tool, accept });
    void streamJob({ api, id, tool, signal, onUpdate: accept, onDisconnect })
      .then(ended => { if (ended && !signal.aborted) refresh(); }, (error: unknown) => {
        if (signal.aborted) return;
        refresh();
        if (tool && error instanceof Refusal && (!last || live(last.state))) {
          onUpdate({ ...last, id, state: 'failed', code: error.code, message: error.message });
        }
      });
    return () => { abort.abort(); };
  };
}

async function readAfterDisconnect({ api, id, tool, accept }: {
  api: StudioApi; id: string; tool: string; accept(value: JobEvent): boolean;
}) {
  const result = await api.invoke(tool || 'video.job.get', { id }).catch(() => undefined);
  const value = result?.ok ? jobEvent.safeParse(result.value).data : undefined;
  return !!value && value.id === id && accept(value) && !live(value.state);
}

type JobVersion = { id: string; state: string; updatedAt?: unknown; progress?: unknown };

/** Some module jobs have no timestamp. Their state and progress still move forward. */
export function newerJob<T extends JobVersion>(previous: T | undefined, incoming: T | undefined): T | undefined {
  if (!incoming) return previous;
  if (!previous || previous.id !== incoming.id) return incoming;
  if (regressesState(previous, incoming)) return previous;
  const byTime = compareNumber(previous.updatedAt, incoming.updatedAt);
  if (byTime) return byTime > 0 ? previous : incoming;
  if (!live(previous.state)) return previous;
  if (!live(incoming.state)) return incoming;
  return compareProgress(previous.progress, incoming.progress) > 0 ? previous : incoming;
}

function regressesState(previous: JobVersion, incoming: JobVersion) {
  return (!live(previous.state) && live(incoming.state))
    || (previous.state === 'running' && incoming.state === 'queued');
}

function compareNumber(previous: unknown, incoming: unknown) {
  return typeof previous === 'number' && typeof incoming === 'number' ? previous - incoming : 0;
}

// Live progress can advance between snapshots with the same timestamp.
function compareProgress(previous: unknown, incoming: unknown) {
  return compareNumber(previous ?? -1, incoming ?? -1);
}

/** Keep the last reported job as the starting point when a retained view resumes its subscription. */
export function jobSubscription(follow: ModuleViewHost['followJob'], input: Parameters<ModuleViewHost['followJob']>) {
  const [tool, job, onUpdate] = input;
  let last = job;
  let stop: (() => void) | undefined;
  return (shown: boolean) => {
    if (!shown) {
      stop?.();
      stop = undefined;
    } else if (!stop && (typeof last === 'string' || live(last.state))) {
      stop = follow(tool, last, value => {
        const next = jobEvent.safeParse(value).data;
        if (next) last = next;
        onUpdate(value);
      });
    }
  };
}
