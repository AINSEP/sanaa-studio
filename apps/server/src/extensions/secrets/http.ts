import { ok, Refusal } from '@sanaa/contracts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, readJson } from '../../http/io.js';
import { secretWrite, type Secrets } from './tools.js';

export async function writeSecret(secretStore: Secrets, { req, res }: { req: IncomingMessage; res: ServerResponse }) {
  res.setHeader('cache-control', 'no-store');
  const parsed = secretWrite.safeParse(await readJson(req));
  if (!parsed.success) throw new Refusal('invalid_input', 'Send valid credential fields.');
  const input = parsed.data;
  return json(res, ok(input.action === 'add' ? await secretStore.add(input) : await secretStore.replace(input)));
}
