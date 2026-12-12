import type { IncomingMessage, ServerResponse } from 'node:http';
import { Refusal, type Outcome } from '@sanaa/contracts';
import type { createErrors } from '../errors.js';

export function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}
type BodyBudget = { max: number; prefixBytes: number; limit(header: Buffer): number; overflow(limit: number): Error };
export async function readBytes(req: IncomingMessage, budget: number | BodyBudget): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  const body = bodyBudget(req, budget);
  for await (const value of req.iterator({ destroyOnReturn: false })) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    bytes += chunk.length;
    chunks.push(chunk);
    body.check(bytes, chunks);
  }
  return Buffer.concat(chunks, bytes);
}

function bodyBudget(req: IncomingMessage, budget: number | BodyBudget) {
  let max = typeof budget === 'number' ? budget : budget.max;
  let pending = typeof budget === 'number' ? undefined : budget;
  return {
    check(bytes: number, chunks: Buffer[]) {
      if (pending && bytes >= pending.prefixBytes) {
        max = bodyLimit(req, pending, chunks);
        pending = undefined;
      }
      if (bytes <= max) return;
      req.resume();
      throw typeof budget === 'number' ? new Refusal('invalid_input', 'The request is too large.') : budget.overflow(max);
    },
  };
}

function bodyLimit(req: IncomingMessage, budget: BodyBudget, chunks: Buffer[]) {
  try { return budget.limit(Buffer.concat(chunks, budget.prefixBytes)); }
  catch (error) { req.resume(); throw error; }
}

export async function readJson(req: IncomingMessage) {
  const bytes = await readBytes(req, 256 * 1024);
  try { return JSON.parse(bytes.toString('utf8')) as unknown; }
  catch (error) {
    if (error instanceof SyntaxError) throw new Refusal('invalid_input', 'Send a valid JSON request body.');
    throw error;
  }
}

export function sendFailure(res: ServerResponse, failure: Extract<Outcome, { ok: false }>, errors: ReturnType<typeof createErrors>) {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const status = statusCode(failure.code);
  if (status < 500 || failure.errorId) return json(res, failure, status);
  const { errorId } = errors.reporter.record({ error: failure, step: 'Handle HTTP request', operation: 'http.request' });
  json(res, { ...failure, errorId }, status);
}

function statusCode(code: string) {
  return ({ invalid_input: 400, not_found: 404, unavailable: 503, busy: 429, conflict: 409 })[code] ?? 500;
}
