import { addAbortListener } from 'node:events';
import type { ServerResponse } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { id, Refusal, type Outcome } from '@sanaa/contracts';
import { z } from 'zod';
import { jobEventChannel } from '../adapters/jini/job-event-channel.js';
import type { JobEventChannel } from '../ports/job-event-channel.js';

/** Video and module jobs share this envelope; each tool's own schema already checked the rest. */
const jobState = z.looseObject({ id, state: z.string() });

type GetJob = (id: string, signal: AbortSignal) => Promise<Outcome>;
type ReadJob = () => Promise<Outcome>;

export async function jobEvents(res: ServerResponse, required: { id: string | undefined; get: GetJob }): Promise<void> {
  const parsed = id.safeParse(required.id);
  if (!parsed.success) throw new Refusal('invalid_input', 'Provide a valid job ID.');
  if (res.destroyed) return;

  const channel = jobEventChannel(res);
  const lifetime = jobEventLifetime(res, channel);
  const { signal } = lifetime;
  const read = () => readJob(() => required.get(parsed.data, signal), signal);
  try {
    await followJob(channel, read, signal).catch(error => {
      if (!signal.aborted) throw error;
      if (signal.reason === lifetime.deadline && !res.headersSent) throw lifetime.deadline;
    });
    if (res.headersSent) await lifetime.done;
  } finally {
    lifetime.dispose();
    channel.abandon();
  }
}

function jobEventLifetime(res: ServerResponse, channel: JobEventChannel) {
  const stop = new AbortController();
  const deadline = new Refusal('unavailable', 'Job lookup timed out. Try again.');
  let finished!: () => void;
  const done = new Promise<void>(resolve => { finished = resolve; });
  const timer = setTimeout(() => {
    stop.abort(deadline);
    if (res.headersSent && !res.writableFinished) res.destroy();
    finished();
  }, 60_000);
  timer.unref();
  res.once('finish', finished);
  res.once('close', finished);
  channel.onClose(() => stop.abort());
  return {
    deadline, signal: stop.signal, done,
    dispose() {
      clearTimeout(timer);
      res.off('finish', finished);
      res.off('close', finished);
    },
  };
}

async function readJob(read: ReadJob, signal: AbortSignal): Promise<Outcome> {
  signal.throwIfAborted();
  let subscription!: Disposable;
  const interrupted = new Promise<never>((_, reject) => {
    subscription = addAbortListener(signal, () => reject(signal.reason));
  });
  try {
    const lookup = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return read();
    });
    const result = await Promise.race([lookup, interrupted]);
    signal.throwIfAborted();
    return result;
  } finally {
    subscription[Symbol.dispose]();
  }
}

async function followJob(channel: JobEventChannel, read: ReadJob, signal: AbortSignal) {
  const first = await read();
  if (!first.ok) throw new Refusal('not_found', 'Job not found.');
  channel.open();
  await stream(channel, { first, read }, signal);
  channel.end();
}

async function stream(channel: JobEventChannel, follow: { first: Outcome; read: ReadJob }, signal: AbortSignal) {
  let previous = '';
  let outcome = follow.first;
  while (outcome.ok) {
    const value = jobState.parse(outcome.value);
    const next = JSON.stringify(value);
    if (next !== previous) channel.send(next);
    previous = next;
    if (!['queued', 'running'].includes(value.state)) return;
    await wait(500, undefined, { signal });
    outcome = await follow.read();
  }
}
