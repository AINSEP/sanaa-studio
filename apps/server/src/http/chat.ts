import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Frame } from '@sanaa/chat';
import { id, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import type { compose } from '../composition/index.js';
import { json, readJson, sendFailure } from './io.js';

type Host = Awaited<ReturnType<typeof compose>>;
type Run = NonNullable<ReturnType<Host['chat']['run']>>;
/** One connection that carries every reply a page follows this way, and what stops each of them. */
type Shared = { res: ServerResponse; stops: Set<() => void> };
const shared = new WeakMap<Host, Map<string, Shared>>();
const eventStream = { 'content-type': 'text/event-stream', 'cache-control': 'no-store' };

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
  const stream: Shared = { res, stops: new Set() };
  streams.set(key, stream);
  res.writeHead(200, eventStream);
  res.flushHeaders();
  res.once('close', () => { streams.delete(key); for (const stop of stream.stops) stop(); });
}

export async function streamChat(host: Host, req: IncomingMessage, res: ServerResponse) {
  const stream = namedStream(host, req);
  const result = await host.dispatcher.call({ id: 'chat.send', input: await readJson(req) }, 'owner');
  if (!result.ok) return sendFailure(res, result, host.errors);
  const started = z.object({ id }).parse(result.value);
  const run = host.chat.run(started.id);
  if (!run) throw new Refusal('not_found', 'The chat run is no longer available.');
  const stop = () => { void host.dispatcher.call({ id: 'chat.stop', input: started }, 'owner'); };
  if (stream) return follow(stream, { res, run, stop });
  const stopUnfinished = () => { if (!res.writableEnded) stop(); };
  if (res.destroyed) { stopUnfinished(); return; }
  res.writeHead(200, eventStream);
  res.flushHeaders();
  const unlisten = run.attach(frame => writeFrame(res, frame));
  if (!res.writableEnded) res.once('close', () => { unlisten(); stopUnfinished(); });
}

const streamClosed = () => new Refusal('unavailable', 'The chat stream has closed. Send the message again.');

/** The shared stream a send asks its reply to travel on, refused before the send when it has closed. */
function namedStream(host: Host, req: IncomingMessage) {
  const name = new URL(req.url ?? '/', 'http://studio.invalid').searchParams.get('hub');
  if (name === null) return undefined;
  const stream = shared.get(host)?.get(name);
  if (!stream) throw streamClosed();
  return stream;
}

function follow(stream: Shared, { res, run, stop }: { res: ServerResponse; run: Run; stop(): void }) {
  if (stream.res.destroyed) { stop(); throw streamClosed(); }
  stream.stops.add(stop);
  run.attach(frame => {
    if (frame.kind === 'end' || frame.kind === 'error') stream.stops.delete(stop);
    if (!stream.res.destroyed) stream.res.write('data: ' + JSON.stringify({ run: run.id, chunk: frameText(frame) }) + '\n\n');
  });
  json(res, { ok: true, value: { id: run.id } });
}

function writeFrame(res: ServerResponse, frame: Frame) {
  if (res.destroyed) return;
  res.write(frameText(frame));
  if (frame.kind === 'end' || frame.kind === 'error') res.end();
}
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
