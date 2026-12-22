import { CliFailure, Refusal, SessionLost } from '@sanaa/contracts';
import { incidentDetail } from './redaction.js';

/** The worker reply contract caps `message` at 250 characters, so a refusal is cut once here, before IPC validation. */
export const maxReplyMessage = 250;
const defaultMessage = 'The local assistant did not complete the request.';

type Failure = { code: Refusal['code'] | 'incident'; message: string; detail?: string; sessionLost?: true };

/**
 * Typed refusals keep their code and message; anything else is an incident with a redacted detail.
 * A parse error here is Studio's own (a reply or protocol mismatch); typed commands are refused where they are read.
 */
export function classifyFailure(error: unknown, { env, message = defaultMessage }: {
  env?: NodeJS.ProcessEnv; message?: string;
} = {}): Failure {
  if (error instanceof Refusal) return { code: error.code, message: error.message.slice(0, maxReplyMessage),
    ...(error instanceof SessionLost ? { sessionLost: true } : {}),
    ...(error instanceof CliFailure ? { detail: error.detail } : {}) };
  return { code: 'incident', message, detail: incidentDetail(error, env) };
}
