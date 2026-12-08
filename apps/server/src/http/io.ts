import type { IncomingMessage, ServerResponse } from 'node:http';
import { Refusal } from '@sanaa/contracts';

export function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}
export async function readBytes(req: IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const value of req.iterator({ destroyOnReturn: false })) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    bytes += chunk.length;
    if (bytes > max) {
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
