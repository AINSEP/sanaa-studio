import { z } from 'zod';

export const id = z.uuid();
export const label = z.string().trim().min(1).max(160);
export const empty = z.strictObject({});
export const json = z.json();
export const pageSize = z.number().int().min(1).max(100).default(50);
export const pagination = { limit: pageSize, after: id.optional() };
export const refusalCode = z.enum(['invalid_input', 'not_found', 'conflict', 'approval_required', 'unavailable', 'busy', 'incident']);
export const failure = z.strictObject({ ok: z.literal(false), code: refusalCode, message: z.string(), errorId: z.string().optional() });
export const outcome = z.union([z.strictObject({ ok: z.literal(true), value: z.unknown() }), failure]);
export type Outcome<T = unknown> = { ok: true; value: T } | z.infer<typeof failure>;
export const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
export const refuse = (code: z.infer<typeof refusalCode>, message: string): Outcome<never> => ({ ok: false, code, message });

export class Refusal extends Error {
  constructor(readonly code: Exclude<z.infer<typeof refusalCode>, 'incident'>, message: string) { super(message); }
}
export function requireFound<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new Refusal('not_found', message);
  return value;
}

export const toolId = z.string().regex(/^[a-z][a-z_]*(?:\.[a-z][a-z_]*)*$/);
export const toolCall = z.strictObject({ id: toolId, input: z.unknown(), approval: id.optional() });
export type Risk = 'read' | 'write' | 'irreversible' | 'secret' | 'spend';
export type Invocation = { caller: 'owner' | 'agent' };
export type Tool = {
  id: string;
  description: string;
  input: z.ZodType;
  example: z.output<typeof toolExample>;
  keywords: string[];
  usageNotes?: string;
  ownerOnly?: true;
  risk: Risk;
  approval?: 'always';
  execute(input: unknown, context: Invocation): Promise<unknown>;
};
export type Contributor = { tools: readonly Tool[]; derived: Readonly<Record<string, Risk>> };
const toolExample = z.record(z.string(), json);

export function defineTool<S extends z.ZodType>(required: {
  id: string; description: string; input: S; example: z.input<S>; risk: Risk; approval?: 'always';
  keywords?: string[]; usageNotes?: string; ownerOnly?: true; run(input: z.output<S>, context: Invocation): unknown;
}): Tool {
  return {
    ...required,
    example: toolExample.parse(required.example),
    keywords: required.keywords ?? required.id.split('.'),
    execute: async (input, context) => required.run(required.input.parse(input), context),
  };
}
export const exampleId = '00000000-0000-4000-8000-000000000001';
