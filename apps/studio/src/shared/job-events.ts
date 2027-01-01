import { decodeSseStream } from '@jini-ai/core/primitives';
import { outcome, Refusal, type ModuleViewHost } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const jobEvent = z.looseObject({ id: z.string(), state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']) });
type JobEvent = z.output<typeof jobEvent>;
const live = (state: string) => state === 'queued' || state === 'running';
type StreamInput = {
  api: StudioApi; id: string; tool?: string; signal: AbortSignal;
  onUpdate(value: JobEvent): unknown;
};
class BodyReadFailure extends Error {}
const reconnectStartMs = 250;
const reconnectMaxMs = 30_000;
const maxReconnects = 12;

/**
 * Follow one job through Studio's job event stream, reconnecting when the server closes a stream before the job ends.
 * `tool` names a module's read-only `*.job.get` tool; video jobs need none. Resolves `true` once the job reached a final
 * state, resolves `false` on cancellation, and rejects with a coded failure on refusal or invalid job data.
 */
export async function streamJob(input: StreamInput) {
  const path = jobPath(input);
  let delay = 0;
  let reconnects = 0;
  while (!input.signal.aborted) {
    const result = await followConnection(path, input);
    if (input.signal.aborted) return false;
    if (result === 'terminal') return true;
    reconnects = result === 'progress' ? 0 : reconnects + 1;
    if (reconnects > maxReconnects) throw new Refusal('unavailable', 'Studio lost the connection to job updates.');
    delay = nextDelay(result, delay);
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
  const body = streamBody(response);
  if (!body) return 'disconnected';
  try {
    return await followBody(body, input);
  } catch (error) {
    if (input.signal.aborted || error instanceof BodyReadFailure) return 'disconnected';
    throw error;
  }
}

/** The stream to follow, or `undefined` when a busy or failing server is worth another try. */
function streamBody(response: Response) {
  if (response.status === 404) throw new Refusal('not_found', 'This job is no longer available. Start a new job if needed.');
  if (response.status === 429 || response.status >= 500) return undefined;
  if (!response.ok || !response.body) throw new Refusal('unavailable', 'Studio could not open job updates. Refresh to check the job status.');
  return response.body;
}

function jobPath(input: { id: string; tool?: string }) {
  return '/api/job-events/' + encodeURIComponent(input.id) + (input.tool ? '?tool=' + encodeURIComponent(input.tool) : '');
}

function nextDelay(result: string, delay: number) {
  return Math.min(result === 'progress' || delay === 0 ? reconnectStartMs : delay * 2, reconnectMaxMs);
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

type JobListener = { update(value: JobEvent): boolean; finish(error?: unknown): void };
type SharedJob = { abort: AbortController; listeners: Set<JobListener>; latest?: JobEvent; needsStream: boolean };
type JobAddress = Pick<StreamInput, 'api' | 'id' | 'tool'>;
const followedJobs = new WeakMap<StudioApi, Map<string, SharedJob>>();

async function followWithStatus(input: StreamInput) {
  try {
    return await streamJob(input);
  } catch (error) {
    if (input.signal.aborted) return false;
    if (error instanceof Refusal && error.code === 'not_found') throw error;
    return resumeFromStatus(input, error);
  }
}

/** Read a job once after its stream `failed`, and follow it again unless that read ended it. */
async function resumeFromStatus(input: StreamInput, failed: unknown) {
  const current = await readStatus(input).catch(() => undefined);
  if (input.signal.aborted) return false;
  if (!current) throw failed;
  const accepted = input.onUpdate(current) !== false;
  if (!live(current.state) && accepted) return true;
  return streamJob(input);
}

async function readStatus({ api, id, tool, signal }: StreamInput) {
  const response = await api.request('/api/tools/call', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: tool || 'video.job.get', input: { id } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  const reply = outcome.safeParse(await response.json()).data;
  const value = reply?.ok && jobEvent.safeParse(reply.value).data;
  return value && value.id === id ? value : undefined;
}

function followSharedJob(address: JobAddress, shared: SharedJob) {
  shared.needsStream = false;
  const onUpdate = (value: JobEvent) => {
    if (newerJob(shared.latest, value) !== value) return false;
    let accepted = false;
    for (const listener of Array.from(shared.listeners)) {
      if (shared.listeners.has(listener) && listener.update(value)) accepted = true;
    }
    if (accepted) shared.latest = value;
    return accepted;
  };
  const finish = (error?: unknown) => {
    if (error !== undefined) shared.needsStream = true;
    for (const listener of Array.from(shared.listeners)) {
      if (shared.listeners.has(listener)) listener.finish(error);
    }
  };
  void followWithStatus({ ...address, signal: shared.abort.signal, onUpdate })
    .then(ended => { if (ended) finish(); }, finish);
}

function joinJob(address: JobAddress, listener: JobListener) {
  const jobs = followedJobs.get(address.api) ?? new Map<string, SharedJob>();
  followedJobs.set(address.api, jobs);
  const key = jobPath(address);
  const shared: SharedJob = jobs.get(key) ?? { abort: new AbortController(), listeners: new Set<JobListener>(), needsStream: true };
  jobs.set(key, shared);
  shared.listeners.add(listener);
  if (shared.latest) listener.update(shared.latest);
  if (shared.needsStream) followSharedJob(address, shared);
  return () => {
    if (!shared.listeners.delete(listener) || shared.listeners.size) return;
    jobs.delete(key);
    shared.abort.abort();
  };
}

/** Follow a module job and retain its fields if Studio can no longer read its status. */
export function jobFollower(api: StudioApi, refresh: () => void): ModuleViewHost['followJob'] {
  return (...request) => {
    const [tool, job, onUpdate, onMonitoringError] = request;
    const id = typeof job === 'string' ? job : job.id;
    let last = typeof job === 'string' ? undefined : job;
    return joinJob({ api, id, tool }, {
      update(value) {
        if (newerJob(last, value) !== value) return false;
        last = value;
        onUpdate(value);
        return true;
      },
      finish(error) {
        refresh();
        if (error !== undefined && (!last || live(last.state))) {
          const { code, message } = error instanceof Refusal ? error
            : new Refusal('unavailable', 'Studio could not check the job status.');
          onMonitoringError?.({ kind: code === 'unavailable' ? 'disconnected' : 'unavailable', code, message });
        }
      },
    });
  };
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
      }, input[3]);
    }
  };
}
