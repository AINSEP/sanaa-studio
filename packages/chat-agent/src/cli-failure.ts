import { CliFailure, Refusal, SessionLost } from '@sanaa/contracts';
import { cliResetTime, cliSignInMessage, cliUsageLimit } from './native-events.js';
import { cliText } from './redaction.js';

/** The parts of Jini's `failure` record (on a run's `end` and `error` events) that Studio reports. */
export type CliRecord = { vendorMessage?: string; stderrTail?: string; exitCode?: number; signal?: string };
export type CliEvidence = { failure?: CliRecord; stderr?: string; limitReport?: string };
type CliSecrets = { env: NodeJS.ProcessEnv; token: string };

/** Keep raw CLI diagnostics in the redacted host record. Show a known usage limit in the chat. */
export function explainCliFailure(error: unknown, evidence: CliEvidence, secrets: CliSecrets) {
  if (!(error instanceof Refusal)) return error;
  const cause = error.cause instanceof Error ? error.cause : undefined;
  const limit = usageNotice(evidence, cause, secrets);
  if (limit) return new CliFailure(limit, cliDetail({ ...evidence, thrown: cause?.message }, secrets));
  if (error instanceof SessionLost || error.message === cliSignInMessage) return error;
  if (!evidence.failure && !cause) return error;
  const thrown = cause && cause.name + ': ' + cause.message;
  return new CliFailure(error.message, cliDetail({ ...evidence, thrown }, secrets));
}

function usageNotice({ failure, stderr, limitReport }: CliEvidence, cause: Error | undefined, { env, token }: CliSecrets) {
  const texts = [limitReport, failure?.vendorMessage, failure?.stderrTail, stderr, cause?.message]
    .filter((text): text is string => text !== undefined);
  const code = cause && 'code' in cause ? cause.code : undefined;
  if (limitReport === undefined && code !== 'RATE_LIMITED' && !texts.some(text => cliUsageLimit(text))) return undefined;
  const reset = texts.map(cliResetTime).find(Boolean);
  const time = reset && cliText(reset, env, [token]);
  const message = 'The CLI reached its usage limit.';
  return time ? message + ' Resets at ' + time + '.' : message;
}

// One line of at most 500 characters: the exit, what the CLI or the launcher said, then the newest end of stderr.
function cliDetail({ failure = {}, stderr = '', thrown = '' }: CliEvidence & { thrown?: string },
  { env, token }: CliSecrets) {
  const redact = (text: string) => cliText(text, env, [token]);
  const exit = [failure.exitCode === undefined ? '' : 'exit ' + failure.exitCode, failure.signal ?? ''].filter(Boolean).join(' ');
  const said = redact(failure.vendorMessage ?? thrown).slice(0, 200);
  const lead = [exit, said].filter(Boolean).join(' | ');
  const tail = redact(failure.stderrTail || stderr).slice(-(497 - lead.length));
  return [lead, tail].filter(Boolean).join(' | ') || 'The CLI gave no cause.';
}
