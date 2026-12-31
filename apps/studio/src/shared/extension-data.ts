import { ok, refuse, type Failure, type Outcome } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from './api.js';

export const removed = z.object({ removed: z.boolean() });
export const guidance = z.object({ text: z.string(), files: z.array(z.string()), note: z.string().optional() });

export async function checked<T>(reply: Promise<Outcome>, schema: z.ZodType<T>): Promise<Outcome<T>> {
  try {
    const result = await reply;
    if (!result.ok) return result;
    const parsed = schema.safeParse(result.value);
    if (parsed.success) return ok(parsed.data);
  } catch { /* Keep transport diagnostics out of section state. */ }
  return refuse('unavailable', 'Studio could not confirm this action. Refresh the section.');
}

type State<T> = { rows: T[]; loading: boolean; error?: Failure };

export function section<T>(api: StudioApi, name: string, row: z.ZodType<T>) {
  const call = <R>(action: string, input: unknown, schema: z.ZodType<R>, approval?: string) =>
    checked(api.invoke(name + '.' + action, input, approval), schema);
  let state: State<T> = { rows: [], loading: false };
  let sequence = 0;
  const list = {
    state: () => state,
    async refresh() {
      const current = ++sequence;
      state = { rows: state.rows, loading: true };
      const reply = await call('list', {}, z.array(row));
      if (current === sequence) state = reply.ok ? { rows: reply.value, loading: false } : { rows: state.rows, loading: false, error: reply };
      return reply;
    },
  };
  return { list, call };
}
