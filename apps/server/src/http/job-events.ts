import { addAbortListener } from 'node:events';
import type { ServerResponse } from 'node:http';
import timers from 'node:timers/promises';
import { id, Refusal, type Failure, type Outcome } from '@sanaa/contracts';
import { z } from 'zod';
import { jobEventChannel } from '../adapters/jini/job-event-channel.js';
import type { JobEventChannel } from '../ports/job-event-channel.js';

/** Video and module jobs share this envelope; each tool's own schema already checked the rest. */
const jobState = z.looseObject({ id, state: z.string() });

type GetJob = (id: string, signal: AbortSignal) => Promise<Outcome>;
type ReadJob = () => Promise<Outcome>;

/** Returns the failure of the first lookup, before the stream opens, so the caller can answer with it as it is. */
export async function jobEvents(res: ServerResponse, required: { id: string | undefined; get: GetJob }): Promise<Failure | undefined> {
  const parsed = id.safeParse(required.id);
  if (!parsed.success) throw new Refusal('invalid_input', 'Provide a valid job ID.');
  if (res.destroyed) return;

  const channel = jobEventChannel(res);
  const stop = new AbortController();
  const signal = AbortSignal.any([channel.preOpenSignal, stop.signal]);
  const response = jobEventResponse(res, stop);
  const read = () => readJob(() => required.get(parsed.data, signal), signal);
  try {
    const failed = await followJob(channel, read, { signal, stop }).catch(error => {
      if (!signal.aborted) throw error;
      if (channel.preOpenSignal.aborted) throw new Refusal('unavailable', 'Job lookup timed out. Try again.');
      return undefined;
    });
    if (res.headersSent) await response.done;
    return failed;
  } finally {
    response.dispose();
    channel.abandon();
  }
}

function jobEventResponse(res: ServerResponse, stop: AbortController) {
  let finished!: () => void;
  const done = new Promise<void>(resolve => { finished = resolve; });
  res.once('finish', finished);
  const onClose = () => { stop.abort(); finished(); };
  res.once('close', onClose);
  return {
    done,
    dispose() {
      res.off('finish', finished);
      res.off('close', onClose);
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

async function followJob(channel: JobEventChannel, read: ReadJob, { signal, stop }: { signal: AbortSignal; stop: AbortController }) {
  const first = await read();
  if (!first.ok) return first;
  channel.onClose(() => stop.abort());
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
    await timers.setTimeout(500, undefined, { signal });
    outcome = await follow.read();
  }
}
