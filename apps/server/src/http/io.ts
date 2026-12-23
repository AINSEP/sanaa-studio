import { studioLimits } from '@sanaa/contracts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readBoundedBody } from '@jini-ai/http-kit/node-bridge';
import { Refusal, type Failure } from '@sanaa/contracts';
import type { createErrors } from '../errors.js';

export function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}
/**
 * Aborts when the connection closes before the answer is written: the client left, or the server is shutting down. A
 * request body that has been read is not a disconnect, which is why this watches the response.
 */
export function clientSignal(res: ServerResponse): AbortSignal {
  const left = new AbortController();
  const closed = () => { if (!res.writableEnded) left.abort(); };
  if (res.destroyed) closed();
  else res.once('close', closed);
  return left.signal;
}
export async function readBytes(req: IncomingMessage, limit: number): Promise<Buffer> {
  const body = await readBoundedBody({ incoming: req }, { maxBytes: limit });
  if (body.ok) return Buffer.from(body.bytes.buffer, body.bytes.byteOffset, body.bytes.byteLength);
  if (body.reason !== 'too-large') throw req.errored ?? new Error('The request body was interrupted.');
  req.resume();
  throw new Refusal('invalid_input', 'The request is too large.');
}

export async function readJson(req: IncomingMessage) {
  return parseJson(await readBytes(req, studioLimits.jsonRequestBytes));
}

export function parseJson(bytes: Buffer) {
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
  approval_self_response: 403,
  unavailable: 503,
  busy: 429,
  incident: 500,
};
