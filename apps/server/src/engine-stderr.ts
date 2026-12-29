import { homedir } from 'node:os';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { redactedError } from '@jini-ai/observability';
import { exportSafeName, redactSecrets } from '@jini-ai/core/redaction';
import { ProgramFailure } from './adapters/process.js';

const tailLength = 4000;
const homes = /(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)[^/\\\s"':]+/g;

/** The reporter keeps only an error's message and stack, so a failed engine's last words are added to the message. */
export function withEngineStderr(observability: ObservabilityPort, exactSecrets: () => (string | undefined)[]): ObservabilityPort {
  return { ...observability,
    reportError(input) {
      const known = [...input.context.exactSecrets ?? [], ...exactSecrets()].filter(value => value !== undefined);
      const error = redactedError({ error: explained(input.error, known) }, { exactSecrets: known });
      if (exportSafeName(error.name, { exactSecrets: known }) === undefined) error.name = 'Error';
      return observability.reportError({ ...input, error });
    } };
}

function explained(error: unknown, exactSecrets: (string | undefined)[]) {
  const failure = programFailure(error);
  if (!failure?.stderr.trim() || !(error instanceof Error)) return error;
  // Redact before cutting, so a key or path split by the cut cannot survive.
  const clean = redactSecrets({ input: failure.stderr.trim() }, { exactSecrets }).replaceAll(homedir(), '~').replace(homes, '~');
  const result = new Error(error.message + '\nEngine stderr:\n' + clean.slice(-tailLength));
  result.name = error.name;
  if (error.stack) result.stack = error.stack;
  return result;
}

function programFailure(error: unknown, depth = 0): ProgramFailure | undefined {
  if (error instanceof ProgramFailure) return error;
  if (depth > 3 || !(error instanceof Error)) return;
  return programFailure(error.cause, depth + 1);
}
