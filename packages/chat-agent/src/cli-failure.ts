import { CliFailure, Refusal, SessionLost } from '@sanaa/contracts';
import { cliSignInMessage, cliUsageLimit } from './native-events.js';
import { cliText, resetTimeText } from './redaction.js';

/** The parts of Jini's `failure` record (on a run's `end` and `error` events) that Studio reports. */
export type CliRecord = { vendorMessage?: string; stderrTail?: string; exitCode?: number; signal?: string };
export type CliReport = { message: string; code?: unknown };
export type CliEvidence = { failure?: CliRecord; stderr?: string; report?: CliReport };
type CliSecrets = { env: NodeJS.ProcessEnv; token: string };

/** Keep raw CLI diagnostics in the redacted host record. Show a known usage limit in the chat. */
export function explainCliFailure(error: unknown, evidence: CliEvidence, secrets: CliSecrets) {
  if (!(error instanceof Refusal) || error.message === cliSignInMessage) return error;
  const cause = error.cause instanceof Error ? error.cause : undefined;
  const limit = usageNotice(evidence, cause, secrets);
  if (limit) return new CliFailure(limit, cliDetail({ ...evidence, thrown: cause?.message }, secrets));
  if (error instanceof SessionLost) return error;
  if (!evidence.failure && !cause) return error;
  const thrown = cause && cause.name + ': ' + cause.message;
  return new CliFailure(error.message, cliDetail({ ...evidence, thrown }, secrets));
}

// Read only the CLI's reset date/time, so the notice never quotes its surrounding diagnostics.
const clock = String.raw`(?:\d{1,2}:\d{2}(?::\d{2})?(?:[ \t]?[ap]m)?|\d{1,2}[ \t]?[ap]m)`;
const month = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
const calendar = String.raw`${month} \d{1,2}(?:st|nd|rd|th)?(?:, \d{4})?(?:,? (?:at )?${clock})?`;
const iso = String.raw`\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?`;
const zone = String.raw`(?:UTC|GMT|[ECMP][SD]T|(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)/[a-z_+-]{1,30}(?:/[a-z_+-]{1,30})?)`;
const reset = new RegExp(String.raw`\b(?:resets?(?: at| on)?|try again at)\s+((?:${iso}|${calendar}|${clock})(?: \(${zone}\)| (?:UTC|GMT|[ECMP][SD]T)\b)?)(?![\w:])`, 'i');

function limitText(report: CliReport | undefined, cause: Error | undefined) {
  const code = cause && 'code' in cause ? cause.code : undefined;
  if (cause && cliUsageLimit(cause.message, code)) return cause.message;
  return report && cliUsageLimit(report.message, report.code) ? report.message : undefined;
}

function usageNotice({ report }: CliEvidence, cause: Error | undefined, { env, token }: CliSecrets) {
  const messageText = limitText(report, cause);
  if (messageText === undefined) return undefined;
  const reportedTime = reset.exec(messageText)?.[1];
  const time = reportedTime && resetTimeText(reportedTime, env, [token]);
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
