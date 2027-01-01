import { ok, outcome, refuse, type Outcome } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';

const field = z.object({ name: z.string(), label: z.string(), secret: z.boolean(), required: z.boolean() });
const provider = z.object({ providerId: z.string(), label: z.string(), saved: z.boolean(), helpUrl: z.string().optional(),
  fields: z.array(field), requiredOneOf: z.array(z.array(z.string())).optional() });
const catalog = z.object({ providers: z.array(provider) });
const confirmation = z.object({ saved: z.literal(true), providerId: z.string() });

export function openCodeKeys(api: StudioApi) {
  async function send<T>(schema: z.ZodType<T>, input?: { providerId: string; values: Record<string, string> }): Promise<Outcome<T>> {
    try {
      const response = await api.request('/api/opencode/keys', input ? {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
      } : { cache: 'no-store' });
      const reply = outcome.parse(await response.json());
      if (!reply.ok) return refuse(reply.code, 'Check the provider and enter each required value on one line.');
      if (response.ok) return ok(schema.parse(reply.value));
    } catch { /* Never forward diagnostics from a credential submission. */ }
    return refuse('unavailable', 'Studio could not confirm the provider key request.');
  }
  return {
    list: () => send(catalog),
    save: (providerId: string, values: Record<string, string>) => send(confirmation, { providerId, values }),
  };
}
