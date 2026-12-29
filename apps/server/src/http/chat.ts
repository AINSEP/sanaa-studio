import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Frame } from '@sanaa/chat';
import { id, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import { chatEventChannel } from '../adapters/jini/event-channel.js';
import type { compose } from '../composition/index.js';
import type { EventChannel } from '../ports/event-channel.js';
import { clientSignal, json, readJson, sendFailure } from './io.js';

type Host = Awaited<ReturnType<typeof compose>>;
type Run = NonNullable<ReturnType<Host['chat']['run']>>;
/** One connection that carries every reply a page follows this way, and what stops each of them. */
type Shared = { res: ServerResponse; channel: EventChannel; stops: Set<() => void>; signal: AbortSignal };
const shared = new WeakMap<Host, Map<string, Shared>>();

/**
 * A browser allows one origin only a few connections, so a page with several replies running reads the later ones over
 * this one stream. Closing it stops them, as closing a reply's own stream does.
 */
export function openChatStream(host: Host, res: ServerResponse, name: string | null) {
  const key = id.safeParse(name).data;
  const streams = shared.get(host) ?? new Map<string, Shared>();
  shared.set(host, streams);
  if (!key || streams.has(key)) throw new Refusal('invalid_input', 'Send a new chat stream ID.');
  // The page can go while its access is still being checked. That close has been and gone, so nothing would forget it.
  if (res.destroyed) return;
  const stream: Shared = { res, channel: chatEventChannel(res), stops: new Set(), signal: clientSignal(res) };
  streams.set(key, stream);
  stream.channel.open();
  stream.channel.onClose(() => { streams.delete(key); for (const stop of stream.stops) stop(); });
}

export async function streamChat(host: Host, req: IncomingMessage, res: ServerResponse) {
  const stream = namedStream(host, req);
  const result = await startChat(host, { req, res, stream });
  if (!result) return;
  if (!result.ok) return sendFailure(res, result, host.errors);
  const started = z.object({ id }).parse(result.value);
  const run = host.chat.run(started.id);
  if (!run) throw new Refusal('not_found', 'The chat run is no longer available.');
  const stop = () => { void host.dispatcher.call({ id: 'chat.stop', input: started }, 'owner'); };
  if (stream) return follow(stream, { res, run, stop });
  if (res.destroyed) return stop();
  answer(res, { run, stop });
}

async function startChat(host: Host, { req, res, stream }: { req: IncomingMessage; res: ServerResponse; stream?: Shared }) {
  const client = clientSignal(res);
  const signal = stream ? AbortSignal.any([client, stream.signal]) : client;
  if (client.aborted) return;
  const input = await readJson(req);
  if (client.aborted) return;
  if (signal.aborted) throw streamClosed();
  return host.dispatcher.call({ id: 'chat.send', input }, 'owner', { signal });
}

/** A reply on its own response, which ends with it. A page that leaves first stops the reply. */
function answer(res: ServerResponse, { run, stop }: { run: Run; stop(): void }) {
  const channel = chatEventChannel(res);
  let finished = false;
  channel.open();
  const unlisten = run.attach(frame => {
    const [event, data] = wireFrame(frame);
    channel.send(JSON.stringify(data), event);
    if (!isLast(frame)) return;
    finished = true;
    channel.end();
  });
  channel.onClose(() => { unlisten(); if (!finished) stop(); });
}

const streamClosed = () => new Refusal('unavailable', 'The chat stream has closed. Send the message again.');

/** The shared stream a send asks its reply to travel on, refused before the send when it has closed. */
function namedStream(host: Host, req: IncomingMessage) {
  const name = new URL(req.url ?? '/', 'http://studio.invalid').searchParams.get('hub');
  if (name === null) return undefined;
  const stream = shared.get(host)?.get(name);
  if (!stream || stream.signal.aborted) throw streamClosed();
  return stream;
}

function follow(stream: Shared, { res, run, stop }: { res: ServerResponse; run: Run; stop(): void }) {
  if (stream.res.destroyed) { stop(); throw streamClosed(); }
  stream.stops.add(stop);
  run.attach(frame => {
    if (isLast(frame)) stream.stops.delete(stop);
    stream.channel.send(JSON.stringify({ run: run.id, chunk: frameText(frame) }));
  });
  json(res, { ok: true, value: { id: run.id } });
}

const isLast = (frame: Frame) => frame.kind === 'end' || frame.kind === 'error';
function frameText(frame: Frame) {
  const [event, data] = wireFrame(frame);
  return 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
}
function wireFrame(frame: Frame): [string, unknown] {
  switch (frame.kind) {
    case 'end': return ['end', { status: frame.status }];
    case 'error': return ['error', { code: frame.code, message: frame.message, errorId: frame.errorId }];
    case 'text': return ['text', { delta: frame.text }];
    default: return ['tool', frame];
  }
}
