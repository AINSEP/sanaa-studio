import { ok, Refusal } from '@sanaa/contracts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, readJson } from '../../http/io.js';
import type { secretEntry } from './entry.js';
import { secretWrite, type Secrets } from './tools.js';

export async function secretRoute({ store, entry }: { store: Secrets; entry: ReturnType<typeof secretEntry> },
  { req, res }: { req: IncomingMessage; res: ServerResponse }) {
  if (req.method === 'GET') return json(res, ok(entry.list()));
  const parsed = secretWrite.safeParse(await readJson(req));
  if (!parsed.success) throw new Refusal('invalid_input', 'Send valid credential fields.');
  const input = parsed.data;
  switch (input.action) {
    case 'add': return json(res, ok(await store.add(input)));
    case 'replace': return json(res, ok(await store.replace(input)));
    case 'supply': return json(res, ok(entry.supply(input.entryId, input.value)), 202);
    case 'cancel': return json(res, ok(entry.supply(input.entryId)), 202);
  }
}
