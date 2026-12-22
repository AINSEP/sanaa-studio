import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Frame } from '@sanaa/chat';
import { id, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import type { compose } from '../composition/index.js';
import { readJson, sendFailure } from './io.js';

type Host = Awaited<ReturnType<typeof compose>>;
export async function streamChat(host: Host, req: IncomingMessage, res: ServerResponse) {
  const result = await host.dispatcher.call({ id: 'chat.send', input: await readJson(req) }, 'owner');
  if (!result.ok) return sendFailure(res, result, host.errors);
  const started = z.object({ id }).parse(result.value);
  const run = host.chat.run(started.id);
  if (!run) throw new Refusal('not_found', 'The chat run is no longer available.');
  const stop = () => {
    if (!res.writableEnded) void host.dispatcher.call({ id: 'chat.stop', input: started }, 'owner');
  };
  if (res.destroyed) { stop(); return; }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  res.flushHeaders();
  const unlisten = run.attach(frame => writeFrame(res, frame));
  if (!res.writableEnded) res.once('close', () => { unlisten(); stop(); });
}

function writeFrame(res: ServerResponse, frame: Frame) {
  if (res.destroyed) return;
  const [event, data] = wireFrame(frame);
  res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
  if (event === 'end' || event === 'error') res.end();
}
function wireFrame(frame: Frame): [string, unknown] {
  switch (frame.kind) {
    case 'end': return ['end', { status: frame.status }];
    case 'error': return ['error', { code: frame.code, message: frame.message, errorId: frame.errorId }];
    case 'text': return ['text', { delta: frame.text }];
    default: return ['tool', frame];
  }
}
