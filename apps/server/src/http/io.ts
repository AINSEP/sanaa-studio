import type { IncomingMessage, ServerResponse } from 'node:http';
import { Refusal, type Failure } from '@sanaa/contracts';
import type { createErrors } from '../errors.js';

export function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}
export async function readBytes(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const value of req.iterator({ destroyOnReturn: false })) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    bytes += chunk.length;
    if (bytes > limit) {
      req.resume();
      throw new Refusal('invalid_input', 'The request is too large.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

export async function readJson(req: IncomingMessage) {
  const bytes = await readBytes(req, 256 * 1024);
  try { return JSON.parse(bytes.toString('utf8')) as unknown; }
  catch (error) {
    if (error instanceof SyntaxError) throw new Refusal('invalid_input', 'Send a valid JSON request body.');
    throw error;
  }
}

export function sendFailure(res: ServerResponse, failure: Failure, errors: ReturnType<typeof createErrors>) {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const status = statusCode[failure.code];
  if (failure.code !== 'incident' || failure.errorId) return json(res, failure, status);
  const { errorId } = errors.reporter.record({ error: failure, step: 'Handle HTTP request', operation: 'http.request' });
  json(res, { ...failure, errorId }, status);
}

const statusCode: Record<Failure['code'], number> = {
  invalid_input: 400,
  not_found: 404,
  conflict: 409,
  approval_required: 403,
  unavailable: 503,
  busy: 429,
  incident: 500,
};
