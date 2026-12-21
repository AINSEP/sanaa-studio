import { Refusal, SessionLost } from '@sanaa/contracts';
import { z } from 'zod';
import { incidentDetail } from './redaction.js';

/** The worker reply contract caps `message` at 250 characters, so a refusal is cut once here, before IPC validation. */
export const maxReplyMessage = 250;
const defaultMessage = 'The local assistant did not complete the request.';
const formatMessage = 'Check the command format. Use /describe TOOL or /invoke followed by a JSON object with id and input.';

type Failure = { code: Refusal['code'] | 'incident'; message: string; detail?: string; sessionLost?: true };

/**
 * Typed refusals keep their code and message; anything else is an incident with a redacted detail.
 * Command parse errors (JSON syntax or schema) are input refusals that point at the command format.
 */
export function classifyFailure(error: unknown, { env, message = defaultMessage }: {
  env?: NodeJS.ProcessEnv; message?: string;
} = {}): Failure {
  if (error instanceof Refusal) return { code: error.code, message: error.message.slice(0, maxReplyMessage),
    ...(error instanceof SessionLost ? { sessionLost: true } : {}) };
  if (error instanceof z.ZodError || error instanceof SyntaxError) return { code: 'invalid_input', message: formatMessage };
  return { code: 'incident', message, detail: incidentDetail(error, env) };
}
