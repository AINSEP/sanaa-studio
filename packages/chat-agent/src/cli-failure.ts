import { CliFailure, Refusal, SessionLost } from '@sanaa/contracts';
import { cliSignInMessage } from './native-events.js';
import { cliText } from './redaction.js';

/** The parts of Jini's `failure` record (on a run's `end` and `error` events) that Studio reports. */
export type CliRecord = { vendorMessage?: string; stderrTail?: string; exitCode?: number; signal?: string };
export type CliEvidence = { failure?: CliRecord; stderr?: string };

/**
 * Attaches the CLI's own redacted account to the refusal of a failed run. Other errors, a lost session, a sign-in
 * refusal, and a refusal with no sign that a CLI failed are returned unchanged.
 */
export function explainCliFailure(error: unknown, evidence: CliEvidence, secrets: { env: NodeJS.ProcessEnv; token: string }) {
  if (!(error instanceof Refusal) || error instanceof SessionLost || error.message === cliSignInMessage) return error;
  const thrown = error.cause instanceof Error ? error.cause.name + ': ' + error.cause.message : undefined;
  if (!evidence.failure && !thrown) return error;
  return new CliFailure(error.message, cliDetail({ ...evidence, thrown }, secrets));
}

// One line of at most 500 characters: the exit, what the CLI or the launcher said, then the newest end of stderr.
function cliDetail({ failure = {}, stderr = '', thrown = '' }: CliEvidence & { thrown?: string },
  { env, token }: { env: NodeJS.ProcessEnv; token: string }) {
  const redact = (text: string) => cliText(text, env, [token]);
  const exit = [failure.exitCode === undefined ? '' : 'exit ' + failure.exitCode, failure.signal ?? ''].filter(Boolean).join(' ');
  const said = redact(failure.vendorMessage ?? thrown).slice(0, 200);
  const lead = [exit, said].filter(Boolean).join(' | ');
  const tail = redact(failure.stderrTail || stderr).slice(-(497 - lead.length));
  return [lead, tail].filter(Boolean).join(' | ') || 'The CLI gave no cause.';
}
