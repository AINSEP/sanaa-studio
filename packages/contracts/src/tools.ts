import { z } from 'zod';
import type { ApprovalSubject } from './approval-subject.js';

export const id = z.uuid();
export const label = z.string().trim().min(1).max(160);
export const empty = z.strictObject({});
export const json = z.json();
export const pageSize = z.number().int().min(1).max(100).default(50);
export const pagination = { limit: pageSize, after: id.optional() };
export const approvalReloadMessage = 'Reload Studio to review approvals.';

export const refusalCode = z.enum(['invalid_input', 'not_found', 'conflict', 'approval_required', 'approval_self_response', 'unavailable', 'busy', 'incident']);
export const failure = z.strictObject({ ok: z.literal(false), code: refusalCode, message: z.string(), errorId: z.string().optional() });
export const outcome = z.union([z.strictObject({ ok: z.literal(true), value: z.unknown() }), failure]);
export type Failure = z.infer<typeof failure>;
export type Outcome<T = unknown> = { ok: true; value: T } | Failure;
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
/**
 * Who is calling, and a signal that aborts when the caller goes away or the module that owns the tool is removed.
 * Long work should stop on abort; the dispatcher still reports the call's own result. `tab` is the Studio tab of the chat
 * whose reply calls.
 */
export type Invocation = { chatSignal?: AbortSignal; tab?: string; caller: 'owner' | 'agent'; signal?: AbortSignal };
/**
 * `always` asks the owner for every call. `agent` asks only when an agent calls, so the owner's own click in Studio
 * runs directly while an agent's request waits for review.
 */
export type ApprovalPolicy = 'always' | 'agent';
export type Tool = {
  id: string;
  description: string;
  input: z.ZodType;
  example: z.output<typeof toolExample>;
  keywords: string[];
  usageNotes?: string;
  risk: Risk;
  /** Skip activity for all writes or for inputs the predicate excludes. */
  audit?: false | ((input: unknown) => boolean);
  /** Let the job-events route follow this read-only tool. */
  jobEvents?: true;
  /** Exact credential values in a secret result, including tokens without a recognizable format. */
  secretValues?(value: unknown): readonly string[];
  /** Interrupts work that may already be running in the write lane. */
  serialize?: false;
  approval?: ApprovalPolicy;
  /** A short English catalog key Studio shows on the approval card instead of the tool ID. */
  approvalLabel?: string;
  /** An input-specific review decision, evaluated before tool execution. */
  review?(input: unknown, context: Invocation): boolean | Promise<boolean>;
  /** Names what one call will change, for the owner's approval card. */
  approvalSubject?(input: unknown): Promise<ApprovalSubject>;
  /** Current target state for a reviewed tool whose input does not carry its revision. */
  approvalVersion?(input: unknown): Promise<string>;
  execute(input: unknown, context: Invocation): Promise<unknown>;
};
export type Contributor = { tools: readonly Tool[]; derived: Readonly<Record<string, Risk>> };
const toolExample = z.record(z.string(), json);

export function defineTool<S extends z.ZodType>(required: {
  id: string; description: string; input: S; example: z.input<S>; risk: Risk; jobEvents?: true; serialize?: false; approval?: ApprovalPolicy; approvalLabel?: string;
  audit?: false | ((input: z.output<S>) => boolean);
  secretValues?: Tool['secretValues'];
  review?(input: z.output<S>, context: Invocation): boolean | Promise<boolean>;
  approvalSubject?(input: z.output<S>): ApprovalSubject | Promise<ApprovalSubject>;
  approvalVersion?(input: z.output<S>): string | Promise<string>;
  keywords?: string[]; usageNotes?: string; run(input: z.output<S>, context: Invocation): unknown;
}): Tool {
  const { audit, review, approvalSubject, approvalVersion, ...definition } = required;
  checkDefinition(required);
  return {
    ...definition,
    audit: typeof audit === 'function' ? input => audit(required.input.parse(input)) : audit,
    review: review && ((input, context) => review(required.input.parse(input), context)),
    approvalSubject: approvalSubject && (async input => approvalSubject(required.input.parse(input))),
    approvalVersion: approvalVersion && (async input => approvalVersion(required.input.parse(input))),
    example: toolExample.parse(required.example),
    keywords: required.keywords ?? required.id.split('.'),
    execute: async (input, context) => required.run(required.input.parse(input), context),
  };
}

/** A tool nobody can call, or an example the tool itself would refuse, fails where it is defined. */
function checkDefinition({ id, input, example }: { id: string; input: z.ZodType; example: unknown }) {
  if (!toolId.safeParse(id).success) throw new Error('Tool id is not callable: ' + id);
  const checked = input.safeParse(example);
  if (!checked.success) throw new Error('Tool ' + id + ' has an example its input refuses: ' + z.prettifyError(checked.error));
}
export const exampleId = '00000000-0000-4000-8000-000000000001';
