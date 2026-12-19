import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { id, Refusal, type Outcome } from '@sanaa/contracts';
import { z } from 'zod';

/** Video and module jobs share this envelope; each tool's own schema already checked the rest. */
const jobState = z.looseObject({ id, state: z.string() });

type Reader = { id: string; get(id: string): Promise<Outcome> };
type Follow = Reader & { outcome: Outcome };

export async function jobEvents(req: IncomingMessage, res: ServerResponse, required: { id: string | undefined; get(id: string): Promise<Outcome> }) {
  const parsed = id.safeParse(required.id);
  if (!parsed.success) throw new Refusal('invalid_input', 'Provide a valid job ID.');
  const first = await required.get(parsed.data);
  if (!first.ok) throw new Refusal('not_found', 'Job not found.');
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const signal = AbortSignal.timeout(60_000);
  try { await stream(res, { id: parsed.data, get: required.get, outcome: first }, signal); }
  catch (error) { if (!signal.aborted && !req.destroyed) throw error; }
  finally { res.end(); }
}

async function stream(res: ServerResponse, follow: Follow, signal: AbortSignal) {
  let previous = '';
  let outcome = follow.outcome;
  while (!res.destroyed && !signal.aborted) {
    if (!outcome.ok) break;
    const value = jobState.parse(outcome.value);
    const next = JSON.stringify(value);
    if (next !== previous) res.write('data: ' + next + '\n\n');
    previous = next;
    if (!['queued', 'running'].includes(value.state)) break;
    await wait(500, undefined, { signal });
    if (res.destroyed) break;
    outcome = await follow.get(follow.id);
  }
}
