import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { id, job, Refusal, type Outcome } from '@sanaa/contracts';

type Reader = { id: string; get(id: string): Promise<Outcome> };

export async function jobEvents(req: IncomingMessage, res: ServerResponse, required: { id: string | undefined; get(id: string): Promise<Outcome> }) {
  const parsed = id.safeParse(required.id);
  if (!parsed.success) throw new Refusal('invalid_input', 'Provide a valid job ID.');
  const first = await required.get(parsed.data);
  if (!first.ok) throw new Refusal('not_found', 'Video job not found.');
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const signal = AbortSignal.timeout(60_000);
  try { await stream(res, { id: parsed.data, get: required.get }, signal); }
  catch (error) { if (!signal.aborted && !req.destroyed) throw error; }
  finally { res.end(); }
}

async function stream(res: ServerResponse, reader: Reader, signal: AbortSignal) {
  let previous = '';
  while (!res.destroyed && !signal.aborted) {
    const result = await reader.get(reader.id);
    if (!result.ok) break;
    const value = job.parse(result.value);
    const next = JSON.stringify(value);
    if (next !== previous) res.write('data: ' + next + '\n\n');
    previous = next;
    if (!['queued', 'running'].includes(value.state)) break;
    await wait(500, undefined, { signal });
  }
}
